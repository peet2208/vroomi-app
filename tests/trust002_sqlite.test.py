# TRUST-002 actual SQLite checks; synthetic records, in memory, no Cloudflare.
import re
import sqlite3
from pathlib import Path
root = Path(__file__).resolve().parents[1]
worker = (root/'src/worker.js').read_text(encoding='utf-8')
schema = (root/'schema.sql').read_text(encoding='utf-8')
migration = (root/'sql/trust002_deletion.sql').read_text(encoding='utf-8')
n = 0
def ok(name, flag):
    global n
    assert flag, name
    n += 1
    print('PASS', name)
def sql(prefix):
    pattern = r"(['\"])" + re.escape(prefix) + r"[^\n]*?\1(?=\s*\)|\s*$)"
    match = re.search(pattern, worker, re.M)
    assert match, prefix
    return match.group(0)[1:-1]
q_guard = sql('INSERT INTO account_deletion_guard (subject_digest')
q_delete = sql('DELETE FROM user_sync WHERE')
q_signup = sql('INSERT INTO user_sync (google_sub')
q_session = sql('INSERT INTO auth_sessions (session_key')
q_sync = sql('UPDATE user_sync SET payload')
q_get = sql('SELECT u.payload, u.updated_at')
q_feedback = 'INSERT INTO feedback (category, message, contact, meta, user_email, created_at, owner_sub) ' + re.search(r'VALUES \(\?, \?, \?, \?, COALESCE[^\n]*?(?=`)', worker).group(0)
def db():
    c = sqlite3.connect(':memory:')
    c.execute('PRAGMA foreign_keys=ON')
    return c
c = db()
# Test upgrade of an old populated DB, then same deletion path on fresh schema.
old = schema.replace(',\n  owner_sub TEXT REFERENCES user_sync(google_sub) ON DELETE CASCADE', '').replace('CREATE INDEX IF NOT EXISTS idx_feedback_owner ON feedback(owner_sub);', '')
old = old.split('-- TRUST-002:')[0]
c.executescript(old)
c.execute("INSERT INTO user_sync VALUES('A','a@test','A','','{\"logs\":[1]}',1)")
c.execute("INSERT INTO feedback(category,message,user_email,created_at) VALUES('bug','old unlinked','a@test',1)")
c.commit()
c.executescript(migration)
ok('migration preserves existing unlinked feedback and account', c.execute('SELECT owner_sub,message FROM feedback').fetchone() == (None,'old unlinked') and c.execute('SELECT payload FROM user_sync').fetchone()[0] == '{"logs":[1]}')
c.close()
c = db()
c.executescript(schema)
ok('fresh schema includes guard and feedback owner FK', c.execute("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='account_deletion_guard'").fetchone()[0] == 1 and any(r[3]=='owner_sub' and r[6]=='CASCADE' for r in c.execute('PRAGMA foreign_key_list(feedback)')))
origin='https://vroomi.app'; other='https://vroomi-app.peet2208.workers.dev'
for sub in ['A','B']:
    c.execute('INSERT INTO user_sync VALUES(?,?,?,?,?,?)',(sub,sub+'@test',sub,'','{"logs":[1]}',1))
for key,sub,host in [('a1','A',origin),('a2','A',other),('b1','B',origin)]:
    c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',(key,sub,host,1,100))
def feedback(key,sub,host,now=50):
    live=(key,sub,host,now)
    c.execute(q_feedback,('bug','synthetic','', '{}',*live,now,*live))
feedback('a1','A',origin); feedback('b1','B',origin); feedback('','',origin); feedback('a1','B',origin)
ok('verified feedback link and email only for matching live session', c.execute('SELECT owner_sub,user_email FROM feedback ORDER BY id').fetchall()==[('A','A@test'),('B','B@test'),(None,''),(None,'')])
c.commit()
wrong=('a1','B',origin,50)
with c:
    g=c.execute(q_guard,('digestB','generationB',50,*wrong)).rowcount
    d=c.execute(q_delete,('B',*wrong)).rowcount
ok('mismatched owner cannot insert guard or delete B', g==0 and d==0 and c.execute('SELECT count(*) FROM user_sync').fetchone()[0]==2)
live=('a1','A',origin,50)
try:
    with c:
        assert c.execute(q_guard,('digestA','g1',50,*live)).rowcount==1
        raise RuntimeError('synthetic failure before second statement')
except RuntimeError:
    pass
ok('transaction rollback removes provisional guard, preserves A', c.execute('SELECT count(*) FROM account_deletion_guard').fetchone()[0]==0 and c.execute("SELECT count(*) FROM user_sync WHERE google_sub='A'").fetchone()[0]==1)
with c:
    g=c.execute(q_guard,('digestA','g1',50,*live)).rowcount
    d=c.execute(q_delete,('A',*live)).rowcount
ok('confirmed transactional deletion removes A account only', g==d==1 and c.execute('SELECT google_sub FROM user_sync').fetchall()==[('B',)])
ok('all A sessions removed across origins, B session remains', c.execute('SELECT session_key FROM auth_sessions').fetchall()==[('b1',)])
ok('only linked A feedback removed, guest and other owner preserved', c.execute('SELECT owner_sub FROM feedback ORDER BY id').fetchall()==[('B',),(None,),(None,)])
ok('stale sessions cannot read/write data or replay delete', c.execute(q_get,('A','a2',other,51)).fetchone() is None and c.execute(q_sync,('{}',51,'A',0,'a1','A',origin,51)).rowcount==0 and c.execute(q_delete,('A',*live)).rowcount==0)
ok('old OAuth initiation cannot recreate deleted account', c.execute(q_signup,('A','a@test','A','',51,'digestA',49)).rowcount==0 and c.execute("SELECT count(*) FROM user_sync WHERE google_sub='A'").fetchone()[0]==0)
ok('fresh OAuth initiation creates empty account and preserves guard', c.execute(q_signup,('A','a@test','A','',52,'digestA',52)).rowcount==1 and c.execute("SELECT payload FROM user_sync WHERE google_sub='A'").fetchone()[0]=='{}' and c.execute('SELECT generation FROM account_deletion_guard').fetchone()[0]=='g1')
ok('old OAuth cannot mint new session even after recreation', c.execute(q_session,('stale','A',origin,53,200,'digestA',49)).rowcount==0 and c.execute(q_session,('new','A',origin,53,200,'digestA',52)).rowcount==1)
feedback('a2','A',other,54)
ok('revoked device cannot attach identifiable feedback to recreated account', c.execute('SELECT owner_sub,user_email FROM feedback ORDER BY id DESC LIMIT 1').fetchone()==(None,''))
with c:
    g=c.execute(q_guard,('digestA','g2',55,'new','A',origin,55)).rowcount
    d=c.execute(q_delete,('A','new','A',origin,55)).rowcount
ok('repeat deletion advances generation while B remains', g==d==1 and c.execute('SELECT generation FROM account_deletion_guard').fetchone()[0]=='g2' and c.execute('SELECT google_sub FROM user_sync').fetchall()==[('B',)])
print(f'{n}/{n} TRUST-002 SQLite checks passed')
