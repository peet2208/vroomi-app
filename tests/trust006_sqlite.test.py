# TRUST-006: real SQLite tests of exact consent SQL, synthetic data only.
import sqlite3
import re
from pathlib import Path
root=Path(__file__).resolve().parents[1]
worker=(root/'src/worker.js').read_text(encoding='utf-8')
schema=(root/'schema.sql').read_text(encoding='utf-8')
migration=(root/'sql/trust006_consent.sql').read_text(encoding='utf-8')
def query(prefix):
    return re.search(r'"'+re.escape(prefix)+r'[^"\n]*"',worker).group(0)[1:-1]
insert=query('INSERT INTO marketing_consent_events')
read=query('SELECT e.id,e.granted')
c=sqlite3.connect(':memory:')
c.execute('PRAGMA foreign_keys=ON')
c.executescript(schema.split('-- TRUST-006:')[0])
origin='https://vroomi.app'
for sub in ['A','B']:
    c.execute('INSERT INTO user_sync VALUES(?,?,?,?,?,?)',(sub,sub+'@test',sub,'','{"logs":[1]}',1))
    c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',(sub.lower(),sub,origin,1,100))
c.commit()
before=c.execute('SELECT * FROM user_sync').fetchall()
c.executescript(migration);c.executescript(migration)
n=0
def ok(name,condition):
    global n
    assert condition,name
    n+=1
    print('PASS',name)
def put(sub,grant,expected,key=None,now=50):
    return c.execute(insert,(sub,grant,'marketing-email-v1','fixture consent wording',now,key or sub.lower(),sub,origin,now,sub,expected)).rowcount
def get(sub,before=2**53-1,key=None,now=50):
    return c.execute(read,(before,key or sub.lower(),sub,origin,now)).fetchall()
def last(sub):
    return get(sub)[0][0] or 0
ok('idempotent migration preserves existing accounts',c.execute('SELECT * FROM user_sync').fetchall()==before and c.execute('SELECT count(*) FROM marketing_consent_events').fetchone()[0]==0)
ok('default OFF is represented by no event, live session marker',get('A')==[(None,None,None,None,None,None)])
ok('wrong owner or expired session cannot append or read',put('B',1,0,'a')==0 and get('B',key='a')==[] and put('A',1,0,now=100)==0 and get('A',now=100)==[])
ok('opt-in writes exact immutable evidence',put('A',1,0)==1 and get('A')[0][1:]==(1,'marketing-email-v1','fixture consent wording','privacy_center',50))
first=last('A')
ok('withdrawal appends, preserves original opt-in',put('A',0,first)==1 and [r[1] for r in get('A')]==[0,1])
withdrawal=last('A')
ok('stale opt-in compare-and-append rejected',put('A',1,first)==0 and last('A')==withdrawal and get('A')[0][1]==0)
ok('B remains OFF and can independently grant',last('B')==0 and put('B',1,0)==1 and get('A')[0][1]==0)
for i in range(30):
    assert put('A',i%2,last('A'))==1
page=get('A')
older=get('A',before=page[24][0])
ok('history cursor pagination has no duplicate owner records',len(page)==26 and len(older)==7 and len({r[0] for r in page[:25]+older})==32 and len(get('B'))==1)
c.execute("DELETE FROM auth_sessions WHERE session_key='a'")
ok('revocation prevents new event and history read',get('A')==[] and put('A',1,page[0][0])==0)
c.execute("DELETE FROM user_sync WHERE google_sub='A'")
ok('account deletion cascades only A consent evidence',c.execute('SELECT DISTINCT google_sub FROM marketing_consent_events').fetchall()==[('B',)] and get('B')[0][1]==1)
c.execute("INSERT INTO user_sync VALUES('A','a@test','A','','{}',60)")
c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',('new','A',origin,60,150))
ok('recreated account has no consent and old event ID cannot restore it',get('A',key='new',now=61)[0][0] is None and put('A',1,withdrawal,key='new',now=61)==0)
ok('fresh schema includes consent FK and constraints',any(r[2]=='user_sync' and r[3]=='google_sub' and r[6]=='CASCADE' for r in c.execute('PRAGMA foreign_key_list(marketing_consent_events)')))
fresh=sqlite3.connect(':memory:')
fresh.executescript(schema)
ok('fresh schema creates empty consent table',fresh.execute('SELECT count(*) FROM marketing_consent_events').fetchone()[0]==0)
print(f'{n}/{n} TRUST-006 SQLite checks passed')
