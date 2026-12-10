// TRUST-004: run with Node 20+; real WebCrypto, synthetic Google/D1, no network.
import { readFileSync } from 'node:fs';
import { evaluateWorker } from './worker-source-fixture.mjs';
import { webcrypto } from 'node:crypto';
async function runTrust004Tests(worker, platform) {
  const {crypto,URL,URLSearchParams,TextEncoder,Headers,Response,btoa}=platform;
  const results=[];
  const test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e)})}};
  const DEFAULT='https://vroomi.app', OLD='https://vroomi-app.peet2208.workers.dev', STAGE='https://staging.example.test';
  const SECRET='synthetic-independent-session-key-000001';
  const users=new Map([['A',{email:'a@example.test',name:'Driver A',picture:'',payload:'{"logs":[{"id":1}]}',updated_at:1}],['B',{email:'b@example.test',name:'Driver B',picture:'',payload:'{"logs":[]}',updated_at:2}]]);
  const sessions=new Map();
  let dbCalls=0, writes=0, tokenCalls=0, lastExchange=null, failDB=false, revokeRace=false;
  function statement(sql,args) {
    const live=(key,origin,now)=>{const s=sessions.get(key);return s&&s.origin===origin&&s.expires_at>now?s:null};
    return {
      async first(){
        dbCalls++;if(failDB)throw Error('synthetic DB unavailable');
        if(sql.startsWith('SELECT generation, deleted_at FROM account_deletion_guard'))return null;
        if(sql.startsWith('SELECT s.google_sub')){
          const s=live(...args),u=s&&users.get(s.google_sub);
          return u?{sub:s.google_sub,email:u.email,name:u.name,picture:u.picture}:null;
        }
        if(sql.startsWith('SELECT u.payload')){
          const [sub,key,origin,now]=args,s=live(key,origin,now),u=users.get(sub);
          return s&&s.google_sub===sub&&u?{payload:u.payload,updated_at:u.updated_at}:null;
        }
        throw Error('unexpected SELECT '+sql);
      },
      async run(){
        dbCalls++;if(failDB)throw Error('synthetic DB unavailable');
        if(sql.startsWith('INSERT INTO auth_sessions')){
          const [session_key,google_sub,origin,created_at,expires_at]=args;
          if(sessions.has(session_key))throw Error('duplicate');
          sessions.set(session_key,{google_sub,origin,created_at,expires_at});return{success:true,meta:{changes:1}};
        }
        if(sql.startsWith('DELETE FROM auth_sessions')){
          const [key,origin]=args,s=sessions.get(key);let changes=0;
          if(s&&s.origin===origin){sessions.delete(key);changes=1;}return{success:true,meta:{changes}};
        }
        if(sql.startsWith('INSERT INTO user_sync')){
          const [sub,email,name,picture,now]=args;const u=users.get(sub)||{payload:'{}',updated_at:now};
          users.set(sub,{...u,email,name,picture});return{success:true,meta:{changes:1}};
        }
        if(sql.startsWith('UPDATE user_sync')){
          const [payload,now,sub,revision,key,expected,origin,expires]=args;
          if(revokeRace){sessions.delete(key);revokeRace=false;}
          const s=live(key,origin,expires),u=users.get(sub);
          if(!s||s.google_sub!==sub||sub!==expected||!u||u.updated_at!==revision)return{success:true,meta:{changes:0}};
          writes++;users.set(sub,{...u,payload,updated_at:now});return{success:true,meta:{changes:1}};
        }
        throw Error('unexpected write '+sql);
      }
    };
  }
  const env={GOOGLE_CLIENT_ID:'synthetic-id',GOOGLE_CLIENT_SECRET:'synthetic-google-secret',SESSION_SECRET:SECRET,AUTH_ALLOWED_ORIGINS:STAGE,
    DB:{prepare(sql){return{bind(...args){return statement(sql,args)}}},async batch(list){const result=[];for(const s of list)result.push(await s.run());return result;}}};
  const fetch=async(url,opts)=>{
    tokenCalls++;
    if(url.includes('/token')){lastExchange=opts.body;return{ok:true,json:async()=>({access_token:'synthetic-access-token'})}}
    if(url.includes('/userinfo'))return{ok:true,json:async()=>({sub:'A',email:'a@example.test',name:'Driver A',picture:''})};
    throw Error('unexpected network');
  };
  const api=evaluateWorker(worker,{crypto,URL,URLSearchParams,TextEncoder,Headers,Response,btoa,fetch},';return {router,getSigningSecret,isCloudConfigured,parseCookies,sessionDigest,createSessionToken,verifySession,pkceChallenge}');
  const request=(path,opts={})=>{
    const origin=opts.origin||DEFAULT,method=opts.method||'GET',headers=new Headers();
    if(opts.cookie)headers.set('Cookie',opts.cookie);
    if(opts.owner)headers.set('X-Vroomi-Owner',opts.owner);
    if(!opts.legacyClient)headers.set('X-Vroomi-Client','trust003-v2');
    if(opts.site)headers.set('Sec-Fetch-Site',opts.site);
    if(method==='POST'&&!opts.omitOrigin)headers.set('Origin',opts.headerOrigin||origin);
    if(method==='GET'&&opts.headerOrigin)headers.set('Origin',opts.headerOrigin);
    if(method==='POST')headers.set('Content-Type','application/json');
    return new Request(origin+path,{method,headers,body:method==='POST'?JSON.stringify(opts.body||{}):undefined});
  };
  const call=(path,opts={},config=env)=>api.router.fetch(request(path,opts),config,{});
  const cookie=token=>'__Host-vroomi_session='+token;
  const getCookie=(res,name)=>{const raw=res.headers.get('Set-Cookie')||'';const m=raw.match(new RegExp('(?:^|,\\s*)'+name+'=([^;]*)'));return m&&m[1];};
  const mk=async(sub='A',origin=DEFAULT,old)=>api.createSessionToken(sub,request('/auth/callback',{origin,cookie:old?cookie(old):undefined}),env);
  await test('independent secret required, no fallback',()=>!api.getSigningSecret({...env,SESSION_SECRET:undefined})&&!api.getSigningSecret({...env,SESSION_SECRET:'short'})&&!api.getSigningSecret({...env,GOOGLE_CLIENT_SECRET:SECRET})&&api.isCloudConfigured(env));
  await test('missing SESSION_SECRET returns 503 without DB access',async()=>{const n=dbCalls,r=await call('/api/me',{}, {...env,SESSION_SECRET:undefined});return r.status===503&&dbCalls===n});
  let a,b;
  await test('opaque token and stored HMAC digest, no profile in cookie',async()=>{a=await mk();const key=await api.sessionDigest(a,env);return /^v2\.[A-Za-z0-9_-]{43}$/.test(a)&&!a.includes('example')&&key!==a&&sessions.has(key)&&!JSON.stringify([...sessions]).includes(a)});
  await test('two logins generate distinct tokens',async()=>{b=await mk('B');return a!==b&&sessions.size===2});
  await test('valid session resolves only owner',async()=>{const r=await call('/api/me',{cookie:cookie(a)}),d=await r.json();return r.status===200&&d.loggedIn&&d.user.sub==='A'&&!('sessionKey'in d.user)});
  await test('tampered token fails authentication',async()=>{const t=a.slice(0,-1)+(a.endsWith('A')?'B':'A'),r=await call('/api/me',{cookie:cookie(t)});return !(await r.json()).loggedIn});
  await test('malformed and duplicate cookies rejected',async()=>{const x=await call('/api/me',{cookie:'__Host-vroomi_session=%ZZ'}),y=await call('/api/me',{cookie:cookie(a)+'; '+cookie(b)});return x.status===200&&y.status===200&&!(await x.json()).loggedIn&&!(await y.json()).loggedIn});
  await test('old signed cookie requires reauthentication',async()=>{const r=await call('/api/me',{cookie:'vroomi_session=legacy.signed'}),d=await r.json();return r.status===200&&!d.loggedIn&&d.reauthRequired});
  await test('legacy identity request receives explicit SW upgrade signal',async()=>{const r=await call('/api/me',{cookie:'vroomi_session=legacy.signed',legacyClient:true});return r.status===428&&r.headers.get('X-Vroomi-Update-Required')==='trust003-v2'&&(await r.json()).updateRequired===true});
  await test('old sync without owner gets upgrade even after old session expires',async()=>{const r=await call('/api/sync',{cookie:'vroomi_session=legacy.signed',legacyClient:true});return r.status===428&&(await r.json()).updateRequired===true});
  await test('session is origin-bound even between supported hosts',async()=>{const r=await call('/api/me',{origin:OLD,cookie:cookie(a)});return !(await r.json()).loggedIn});
  await test('old production host and explicitly allowed staging can log in',async()=>{const x=await call('/auth/google',{origin:OLD}),y=await call('/auth/google',{origin:STAGE});return x.status===302&&y.status===302&&new URL(x.headers.get('Location')).searchParams.get('redirect_uri')===OLD+'/auth/callback'&&new URL(y.headers.get('Location')).searchParams.get('redirect_uri')===STAGE+'/auth/callback'});
  await test('unknown host and insecure HTTP denied',async()=>{const x=await call('/auth/google',{origin:'https://untrusted.example.test'}),y=await call('/api/me',{origin:'http://vroomi.app'});return x.status===403&&y.status===403});
  await test('cross-origin POST blocked before DB',async()=>{const n=dbCalls,r=await call('/api/sync',{method:'POST',cookie:cookie(a),owner:'A',headerOrigin:'https://untrusted.example.test'});return r.status===403&&dbCalls===n});
  await test('missing Origin and cross-site logout blocked',async()=>{const n=dbCalls,x=await call('/auth/logout',{method:'POST',cookie:cookie(a),owner:'A',omitOrigin:true}),y=await call('/auth/logout',{method:'POST',cookie:cookie(a),owner:'A',site:'cross-site'});return x.status===403&&y.status===403&&dbCalls===n});
  await test('cross-origin GET and unsupported methods denied',async()=>{const x=await call('/api/me',{cookie:cookie(a),headerOrigin:'https://evil.example.test'}),y=await call('/api/me',{method:'POST'});return x.status===403&&y.status===405});
  await test('OAuth uses host-only secure state, PKCE S256 and no-store',async()=>{const r=await call('/auth/google'),u=new URL(r.headers.get('Location')),state=getCookie(r,'__Host-vroomi_oauth_state'),parts=state.split('.'),raw=r.headers.get('Set-Cookie');return r.status===302&&u.searchParams.get('state')===parts[0]&&u.searchParams.get('code_challenge_method')==='S256'&&u.searchParams.get('code_challenge')===await api.pkceChallenge(parts[1])&&raw.includes('HttpOnly')&&raw.includes('Secure')&&raw.includes('SameSite=Lax')&&!raw.includes('Domain=')&&r.headers.get('Cache-Control')==='no-store'});
  await test('OAuth wrong state never calls Google or writes DB',async()=>{const n=tokenCalls,m=dbCalls,r=await call('/auth/callback?code=fake&state=bad',{cookie:'__Host-vroomi_oauth_state='+('x'.repeat(43))+'.'+('y'.repeat(43)),site:'cross-site'});return r.status===302&&r.headers.get('Location').includes('invalid_state')&&tokenCalls===n&&dbCalls===m});
  let callbackToken;
  await test('OAuth callback uses verifier and preserves existing records',async()=>{const start=await call('/auth/google'),state=getCookie(start,'__Host-vroomi_oauth_state'),[nonce,verifier]=state.split('.'),before=users.get('A').payload;
    const r=await call('/auth/callback?code=fake&state='+nonce,{cookie:'__Host-vroomi_oauth_state='+state+'; '+cookie(a),site:'cross-site'});
    callbackToken=getCookie(r,'__Host-vroomi_session');
    const raw=r.headers.get('Set-Cookie');return r.status===302&&r.headers.get('Location').includes('synced=1')&&lastExchange.get('code_verifier')===verifier&&callbackToken&&callbackToken!==a&&users.get('A').payload===before&&raw.includes('vroomi_session=; Max-Age=0')&&raw.includes('HttpOnly')&&raw.includes('Secure')&&raw.includes('SameSite=Lax')&&!raw.includes('Domain=')});
  await test('relogin revokes previous same-origin token only',async()=>{const x=await call('/api/me',{cookie:cookie(a)}),y=await call('/api/me',{cookie:cookie(b)});return !(await x.json()).loggedIn&&(await y.json()).loggedIn});
  await test('matching owner can sync; mismatched owner cannot',async()=>{const x=await call('/api/sync',{cookie:cookie(callbackToken),owner:'A'}),n=writes,y=await call('/api/sync',{method:'POST',cookie:cookie(callbackToken),owner:'B',body:{logs:[]}});return x.status===200&&(await x.json()).owner==='A'&&y.status===409&&writes===n});
  await test('same-origin sync writes only matching live owner',async()=>{const before=users.get('B').payload,r=await call('/api/sync',{method:'POST',cookie:cookie(callbackToken),owner:'A',body:{logs:[{id:2}]}});return r.status===200&&JSON.parse(users.get('A').payload).logs.some(log=>log.id===2)&&users.get('B').payload===before});
  await test('logout revokes server row and replay fails',async()=>{const key=await api.sessionDigest(callbackToken,env),r=await call('/auth/logout',{method:'POST',cookie:cookie(callbackToken),owner:'A'}),replay=await call('/api/sync',{method:'POST',cookie:cookie(callbackToken),owner:'A',body:{logs:[]}});return r.status===200&&!sessions.has(key)&&r.headers.get('Set-Cookie').includes('Max-Age=0')&&replay.status===401&&JSON.parse(users.get('A').payload).logs.some(log=>log.id===2)});
  await test('expired session rejected server-side',async()=>{const t=await mk(),key=await api.sessionDigest(t,env);sessions.get(key).expires_at=Date.now()-1;return (await call('/api/sync',{cookie:cookie(t),owner:'A'})).status===401});
  await test('secret change invalidates earlier token',async()=>{const t=await mk(),r=await call('/api/me',{cookie:cookie(t)},{...env,SESSION_SECRET:'different-synthetic-session-secret-12345'});return !(await r.json()).loggedIn});
  await test('session revoked between authentication and write cannot modify D1',async()=>{const t=await mk(),before=users.get('A').payload,n=writes;revokeRace=true;const r=await call('/api/sync',{method:'POST',cookie:cookie(t),owner:'A',body:{logs:[{id:300}]}});return r.status===401&&writes===n&&users.get('A').payload===before});
  await test('D1 outage returns 503 rather than falsely logging out',async()=>{const t=await mk();failDB=true;try{const r=await call('/api/me',{cookie:cookie(t)}),q=await call('/auth/logout',{method:'POST',cookie:cookie(t),owner:'A'});return r.status===503&&q.status===503&&!q.headers.get('Set-Cookie')}finally{failDB=false}});
  await test('expired session does not affect independent account B',async()=>{const r=await call('/api/me',{cookie:cookie(b)});return (await r.json()).user.sub==='B'});
  return results;
}
const results=await runTrust004Tests(readFileSync(new URL('../src/worker.js',import.meta.url),'utf8'),{crypto:webcrypto,URL,URLSearchParams,TextEncoder,Headers,Response,btoa});
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
