# TRUST-004 actual SQLite smoke checks; in-memory only.
import sqlite3
from pathlib import Path
root = Path(__file__).resolve().parents[1]
worker = (root/'src/worker.js').read_text(encoding='utf-8')
c=sqlite3.connect(':memory:')
c.execute('PRAGMA foreign_keys=ON')
c.executescript("""CREATE TABLE user_sync(google_sub TEXT PRIMARY KEY,email TEXT,name TEXT,picture TEXT,payload TEXT,updated_at INTEGER);
CREATE TABLE feedback(id INTEGER PRIMARY KEY);
INSERT INTO user_sync VALUES ('A','a@test','A','','{"logs":[1]}',1),('B','b@test','B','','{"logs":[2]}',2);
INSERT INTO feedback VALUES(1);""")
n=0
def ok(name,flag):
    global n
    assert flag,name
    n+=1
    print('PASS',name)
initial=c.execute('SELECT * FROM user_sync').fetchall()
sql=(root/'sql/trust004_sessions.sql').read_text(encoding='utf-8')
c.executescript(sql)
c.executescript(sql)
ok('additive and idempotent, original users and feedback preserved',c.execute('SELECT * FROM user_sync').fetchall()==initial and c.execute('SELECT count(*) FROM feedback').fetchone()[0]==1)
c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',('keyA','A','https://vroomi.app',1,100))
c.execute('INSERT INTO auth_sessions VALUES(?,?,?,?,?)',('keyB','B','https://vroomi.app',1,100))
q='SELECT s.google_sub AS sub, u.email, u.name, u.picture FROM auth_sessions s JOIN user_sync u ON u.google_sub = s.google_sub WHERE s.session_key = ? AND s.origin = ? AND s.expires_at > ?'
assert q in worker
ok('session lookup exact owner and origin',c.execute(q,('keyA','https://vroomi.app',50)).fetchone()[0]=='A' and c.execute(q,('keyA','https://other.test',50)).fetchone() is None)
ok('session expiry enforced',c.execute(q,('keyA','https://vroomi.app',100)).fetchone() is None)
q2='SELECT u.payload, u.updated_at FROM user_sync u JOIN auth_sessions s ON s.google_sub = u.google_sub WHERE u.google_sub = ? AND s.session_key = ? AND s.origin = ? AND s.expires_at > ?'
assert q2 in worker
ok('sync GET bound to correct session',c.execute(q2,('A','keyA','https://vroomi.app',50)).fetchone()[0]=='{"logs":[1]}' and c.execute(q2,('B','keyA','https://vroomi.app',50)).fetchone() is None)
q3='UPDATE user_sync SET payload = ?, updated_at = ? WHERE google_sub = ? AND updated_at = ? AND EXISTS (SELECT 1 FROM auth_sessions WHERE session_key = ? AND google_sub = ? AND origin = ? AND expires_at > ?)'
assert q3 in worker
ok('sync write owner predicate',c.execute(q3,('{"logs":[3]}',50,'A',1,'keyA','A','https://vroomi.app',50)).rowcount==1 and c.execute(q3,('{}',50,'B',2,'keyA','B','https://vroomi.app',50)).rowcount==0)
c.execute('DELETE FROM auth_sessions WHERE session_key = ? AND origin = ?',('keyA','https://vroomi.app'))
ok('revoked token cannot read or modify user',c.execute(q2,('A','keyA','https://vroomi.app',50)).fetchone() is None and c.execute(q3,('{}',51,'A',50,'keyA','A','https://vroomi.app',51)).rowcount==0 and c.execute('SELECT payload FROM user_sync WHERE google_sub=?',('A',)).fetchone()[0]=='{"logs":[3]}')
c.execute('DELETE FROM user_sync WHERE google_sub=?',('B',))
ok('foreign key removes sessions with deleted owner',c.execute('SELECT count(*) FROM auth_sessions').fetchone()[0]==0)
print(f'{n}/{n} SQLite checks passed')
