# TRUST-005 actual SQLite: exact candidate SQL expressions, synthetic records only.
import re
import sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
worker=(root/'src/worker.js').read_text(encoding='utf-8')
schema=(root/'schema.sql').read_text(encoding='utf-8')
migration=(root/'sql/trust005_retention.sql').read_text(encoding='utf-8')
section=worker.split('// BEGIN TRUST005 RETENTION',1)[1].split('// END TRUST005 RETENTION',1)[0]
ss=re.search(r"const sessionSelect='([^']+)'",section).group(1)
fs=re.search(r"const feedbackSelect='([^']+)'",section).group(1)
assert "'DELETE FROM auth_sessions WHERE session_key IN ('+sessionSelect+') AND expires_at<=?'" in section
assert "'DELETE FROM feedback WHERE id IN ('+feedbackSelect+')'" in section
sd='DELETE FROM auth_sessions WHERE session_key IN ('+ss+') AND expires_at<=?'
fd='DELETE FROM feedback WHERE id IN ('+fs+')'
now=1800000000000
cutoff=now-365*86400000
c=sqlite3.connect(':memory:')
c.execute('PRAGMA foreign_keys=ON')
c.executescript(schema.split('-- TRUST-005:')[0])
c.execute("INSERT INTO user_sync VALUES('A','a@test','A','','{\"logs\":[1,2,3]}',1)")
c.execute("INSERT INTO marketing_consent_events(google_sub,granted,wording_version,wording,source,created_at) VALUES('A',0,'v1','fixture','privacy_center',1)")
c.execute("INSERT INTO account_deletion_guard VALUES('digest','generation',1)")
for key,exp in [('expired',now-1),('boundary',now),('active',now+1)]:
    c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',(key,'A','https://vroomi.app',1,exp))
for i in range(1,7):
    created=cutoff+1 if i==5 else cutoff-1
    c.execute('INSERT INTO feedback(id,category,message,created_at) VALUES(?,?,?,?)',(i,'bug','synthetic',created))
c.commit()
protected={t:c.execute('SELECT * FROM '+t).fetchall() for t in ['user_sync','marketing_consent_events','account_deletion_guard']}
c.executescript(migration);c.executescript(migration)
n=0
def ok(name,value):
    global n
    assert value,name
    n+=1
    print('PASS',name)
def snapshot():
    return tuple(c.execute('SELECT * FROM '+t+' ORDER BY 1').fetchall() for t in ['auth_sessions','feedback','feedback_retention_review'])
def counts():
    return (c.execute('SELECT COUNT(*) FROM ('+ss+')',(now,100)).fetchone()[0],c.execute('SELECT COUNT(*) FROM ('+fs+')',(cutoff,now,100)).fetchone()[0])
def cleanup():
    with c:
        return (c.execute(sd,(now,100,now)).rowcount,c.execute(fd,(cutoff,now,100)).rowcount)
ok('additive idempotent migration and protected data unchanged',all(c.execute('SELECT * FROM '+t).fetchall()==v for t,v in protected.items()) and c.execute('SELECT count(*) FROM feedback').fetchone()[0]==6)
c.execute('INSERT INTO feedback_retention_review(feedback_id,closed_at,reviewed_at,hold) VALUES(1,?,?,0)',(cutoff,now))
c.execute('INSERT INTO feedback_retention_review(feedback_id,closed_at,reviewed_at) VALUES(2,?,?)',(cutoff-1,now))
for i,closed,review in [(4,cutoff+1,now),(5,cutoff,now),(6,cutoff,now+1)]:
    c.execute('INSERT INTO feedback_retention_review VALUES(?,?,?,0)',(i,closed,review))
c.commit()
before=snapshot()
ok('dry-run counts only, default hold protects reviewed case',counts()==(2,1) and snapshot()==before and c.execute('SELECT hold FROM feedback_retention_review WHERE feedback_id=2').fetchone()[0]==1)
try:
    with c:
        c.execute(sd,(now,100,now))
        raise RuntimeError('synthetic interruption')
except RuntimeError:
    pass
ok('transaction failure rolls back deletion',snapshot()==before)
ok('exact expiry and feedback cutoff eligible, active session preserved',cleanup()==(2,1) and c.execute('SELECT session_key FROM auth_sessions').fetchall()==[('active',)])
ok('held, unreviewed, young, invalid and future-reviewed feedback preserved',c.execute('SELECT id FROM feedback ORDER BY id').fetchall()==[(2,),(3,),(4,),(5,),(6,)])
ok('review metadata cascades with deleted feedback',c.execute('SELECT count(*) FROM feedback_retention_review WHERE feedback_id=1').fetchone()[0]==0)
ok('repeat cleanup idempotent',cleanup()==(0,0))
for i in range(1000,1205):
    c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',(str(i),'A','https://vroomi.app',1,now-1))
    c.execute('INSERT INTO feedback(id,category,message,created_at) VALUES(?,?,?,?)',(i,'bug','synthetic',cutoff-1))
    c.execute('INSERT INTO feedback_retention_review VALUES(?,?,?,0)',(i,cutoff,now))
c.commit()
ok('100 per category per invocation and backlog continues',[cleanup(),cleanup(),cleanup()]==[(100,100),(100,100),(5,5)])
ok('all driver data, consent and deletion guard byte-identical',all(c.execute('SELECT * FROM '+t).fetchall()==v for t,v in protected.items()))
fresh=sqlite3.connect(':memory:')
fresh.executescript(schema)
ok('fresh schema creates empty review table',fresh.execute('SELECT count(*) FROM feedback_retention_review').fetchone()[0]==0)
print(f'{n}/{n} TRUST-005 SQLite checks passed')
