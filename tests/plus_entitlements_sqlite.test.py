# Release B D1 plus_entitlements actual SQLite migration & predicate tests; synthetic records, in memory.
import sqlite3
from pathlib import Path

root = Path(__file__).resolve().parents[1]
schema = (root / 'schema.sql').read_text(encoding='utf-8')
migration = (root / 'migrations/0005_plus_entitlements.sql').read_text(encoding='utf-8')

n = 0
def ok(name, flag):
    global n
    assert flag, name
    n += 1
    print('PASS', name)

# 1. Additive migration on an existing database without plus_entitlements preserves all prior tables & rows
c = sqlite3.connect(':memory:')
c.execute('PRAGMA foreign_keys=ON')
pre_release_b = schema.split('-- Release B:')[0]
c.executescript(pre_release_b)
c.execute("INSERT INTO user_sync VALUES('sub-1','d@test','Driver','','{\"logs\":[{\"id\":1}]}',1000)")
c.execute("INSERT INTO auth_sessions VALUES('sess-1','sub-1','https://vroomi-app-staging.peet2208.workers.dev',1000,9999999999999)")
c.commit()

c.executescript(migration)
c.executescript(migration)  # idempotent rerun
cols = [r[1] for r in c.execute('PRAGMA table_info(plus_entitlements)').fetchall()]
required = [
    'google_sub', 'plan_status', 'trial_started_at', 'trial_expires_at',
    'plus_expires_at', 'ai_daily_count', 'ai_daily_date', 'ai_total_count',
    'activated_by', 'note', 'updated_at'
]
ok('migration creates plus_entitlements with all required columns and is idempotent',
   all(col in cols for col in required))
ok('migration preserves existing user_sync and auth_sessions untouched',
   c.execute("SELECT payload FROM user_sync WHERE google_sub='sub-1'").fetchone()[0] == '{"logs":[{"id":1}]}')

# 2. Strictly 1 free 7-day trial per google_sub (second upsert cannot advance expiry)
start_sql = """
INSERT INTO plus_entitlements (
  google_sub, plan_status, trial_started_at, trial_expires_at,
  ai_daily_count, ai_daily_date, ai_total_count, updated_at
)
SELECT ?, 'trial', ?, ?, 0, ?, 0, ?
WHERE EXISTS (
  SELECT 1 FROM auth_sessions
  WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?
)
ON CONFLICT(google_sub) DO UPDATE SET
  plan_status = 'trial',
  trial_started_at = excluded.trial_started_at,
  trial_expires_at = excluded.trial_expires_at,
  updated_at = excluded.updated_at
WHERE plus_entitlements.trial_started_at IS NULL
  AND NOT (
    plus_entitlements.plan_status = 'plus'
    AND plus_entitlements.plus_expires_at IS NOT NULL
    AND julianday(plus_entitlements.plus_expires_at) > julianday(excluded.updated_at)
  )
"""
origin = 'https://vroomi-app-staging.peet2208.workers.dev'
r1 = c.execute(start_sql, ('sub-1', '2026-12-20T07:00:00.000Z', '2026-12-27T07:00:00.000Z', '2026-12-20', '2026-12-20T07:00:00.000Z', 'sess-1', 'sub-1', origin, 2000)).rowcount
r2 = c.execute(start_sql, ('sub-1', '2026-12-28T07:00:00.000Z', '2027-01-04T07:00:00.000Z', '2026-12-28', '2026-12-28T07:00:00.000Z', 'sess-1', 'sub-1', origin, 2000)).rowcount
row = c.execute("SELECT plan_status, trial_started_at, trial_expires_at FROM plus_entitlements WHERE google_sub='sub-1'").fetchone()
ok('strictly 1 trial per google_sub enforced atomically',
   r1 == 1 and r2 == 0 and row == ('trial', '2026-12-20T07:00:00.000Z', '2026-12-27T07:00:00.000Z'))

# 3. Atomic 5/day Bangkok quota & global cap predicate
charge_sql = """
UPDATE plus_entitlements
SET
  ai_daily_count = CASE WHEN ai_daily_date = ? THEN ai_daily_count + ? ELSE ? END,
  ai_daily_date = ?,
  ai_total_count = ai_total_count + ?,
  updated_at = ?
WHERE google_sub = ?
  AND EXISTS (
    SELECT 1 FROM auth_sessions
    WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?
  )
  AND trial_expires_at IS NOT NULL
  AND julianday(trial_expires_at) > julianday(?)
  AND (CASE WHEN ai_daily_date = ? THEN ai_daily_count ELSE 0 END) + ? <= ?
  AND COALESCE((SELECT SUM(ai_daily_count) FROM plus_entitlements WHERE ai_daily_date = ?), 0) + ? <= ?
"""
c1 = c.execute(charge_sql, ('2026-12-20', 3, 3, '2026-12-20', 3, '2026-12-20T08:00:00.000Z', 'sub-1', 'sess-1', 'sub-1', origin, 2000, '2026-12-20T08:00:00.000Z', '2026-12-20', 3, 5, '2026-12-20', 3, 100)).rowcount
c2 = c.execute(charge_sql, ('2026-12-20', 3, 3, '2026-12-20', 3, '2026-12-20T08:05:00.000Z', 'sub-1', 'sess-1', 'sub-1', origin, 2000, '2026-12-20T08:05:00.000Z', '2026-12-20', 3, 5, '2026-12-20', 3, 100)).rowcount
c3 = c.execute(charge_sql, ('2026-12-21', 4, 4, '2026-12-21', 4, '2026-12-21T01:00:00.000Z', 'sub-1', 'sess-1', 'sub-1', origin, 2000, '2026-12-21T01:00:00.000Z', '2026-12-21', 4, 5, '2026-12-21', 4, 100)).rowcount
daily, total, date_col = c.execute("SELECT ai_daily_count, ai_total_count, ai_daily_date FROM plus_entitlements WHERE google_sub='sub-1'").fetchone()
ok('atomic 5/day quota blocks overflow batch and resets on next Bangkok day while keeping cumulative total',
   c1 == 1 and c2 == 0 and c3 == 1 and daily == 4 and total == 7 and date_col == '2026-12-21')

# 4. Expired trial rejects charge at exact boundary
c_exp = c.execute(charge_sql, ('2026-12-27', 1, 1, '2026-12-27', 1, '2026-12-27T07:00:00.000Z', 'sub-1', 'sess-1', 'sub-1', origin, 2000, '2026-12-27T07:00:00.000Z', '2026-12-27', 1, 5, '2026-12-27', 1, 100)).rowcount
ok('charge predicate fails closed at exact trial_expires_at boundary', c_exp == 0)

# 5. CEO 1-year Supporter Plus activation & renewal preserves trial history and extends 365 days
activate_sql = """
INSERT INTO plus_entitlements (
  google_sub, plan_status, plus_expires_at, ai_daily_count, ai_daily_date,
  ai_total_count, activated_by, note, updated_at
) VALUES (
  ?, 'plus', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+365 days'), 0, NULL,
  0, 'ceo-line-oa', 'Supporter 249 THB/yr', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
)
ON CONFLICT(google_sub) DO UPDATE SET
  plan_status = 'plus',
  plus_expires_at = CASE
    WHEN plus_entitlements.plus_expires_at IS NOT NULL
         AND julianday(plus_entitlements.plus_expires_at) > julianday('now')
    THEN strftime('%Y-%m-%dT%H:%M:%fZ', plus_entitlements.plus_expires_at, '+365 days')
    ELSE strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+365 days')
  END,
  activated_by = excluded.activated_by,
  note = excluded.note,
  updated_at = excluded.updated_at;
"""
c.execute(activate_sql, ('sub-1',))
first_plus = c.execute("SELECT plan_status, trial_started_at, plus_expires_at, ai_total_count, activated_by FROM plus_entitlements WHERE google_sub='sub-1'").fetchone()
c.execute(activate_sql, ('sub-1',))
second_plus = c.execute("SELECT plus_expires_at FROM plus_entitlements WHERE google_sub='sub-1'").fetchone()[0]
diff_days = c.execute("SELECT round(julianday(?) - julianday(?))", (second_plus, first_plus[2])).fetchone()[0]
ok('CEO activation grants plus, preserves trial_started_at & ai_total_count, and renewal adds +365 days',
   first_plus[0] == 'plus' and first_plus[1] == '2026-12-20T07:00:00.000Z' and first_plus[3] == 7 and first_plus[4] == 'ceo-line-oa' and diff_days == 365.0)

# 6. Fresh schema.sql matches standalone migration cleanly
c2db = sqlite3.connect(':memory:')
c2db.executescript(schema)
fresh_cols = [r[1] for r in c2db.execute('PRAGMA table_info(plus_entitlements)').fetchall()]
ok('schema.sql plus_entitlements columns match migrations/0005_plus_entitlements.sql', fresh_cols == cols)

print(f'{n}/{n} passed')
