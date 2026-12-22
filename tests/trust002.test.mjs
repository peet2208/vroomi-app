// TRUST-002: synthetic account deletion routes and browser storage checks; no real network or user data.
import { readFileSync } from 'node:fs';
import { backendOnly, evaluateWorker } from './worker-source-fixture.mjs';
import { webcrypto } from 'node:crypto';
async function runTrust002Tests(worker, html, serviceWorker, platform) {
  const {crypto,URL,URLSearchParams,TextEncoder,Headers,Response,btoa}=platform;
  const results=[];
  const test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e)})}};
  const DEFAULT='https://vroomi.app', OLD='https://vroomi-app.peet2208.workers.dev', STAGE='https://staging.example.test';
  const SECRET='synthetic-independent-session-key-000001';
  const users=new Map([['A',{email:'a@example.test',name:'Driver A',picture:'',payload:'{"logs":[{"id":1}]}',updated_at:1}],['B',{email:'b@example.test',name:'Driver B',picture:'',payload:'{"logs":[]}',updated_at:2}]]);
  const sessions=new Map(),guards=new Map(),feedback=new Map([[1,{owner:'A'}],[2,{owner:'B'}],[3,{owner:null}]]);
  let failDelete=false, revokeBeforeBatch=false;
  let dbCalls=0, writes=0, tokenCalls=0, lastExchange=null, failDB=false, revokeRace=false;
  function statement(sql,args) {
    const live=(key,origin,now)=>{const s=sessions.get(key);return s&&s.origin===origin&&s.expires_at>now?s:null};
    return {
      async first(){
        dbCalls++;if(failDB)throw Error('synthetic DB unavailable');
        if(sql.startsWith('SELECT generation, deleted_at FROM account_deletion_guard'))return guards.get(args[0])||null;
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
          const [session_key,google_sub,origin,created_at,expires_at,digest,issuedAt]=args;
          if(guards.has(digest)&&guards.get(digest).deleted_at>=issuedAt)return{success:true,meta:{changes:0}};
          if(!users.has(google_sub))throw Error('foreign key');
          if(sessions.has(session_key))throw Error('duplicate');
          sessions.set(session_key,{google_sub,origin,created_at,expires_at});return{success:true,meta:{changes:1}};
        }
        if(sql.startsWith('DELETE FROM auth_sessions')){
          const [key,origin]=args,s=sessions.get(key);let changes=0;
          if(s&&s.origin===origin){sessions.delete(key);changes=1;}return{success:true,meta:{changes}};
        }
        if(sql.startsWith('INSERT INTO user_sync')){
          const [sub,email,name,picture,now,digest,issuedAt]=args;if(guards.has(digest)&&guards.get(digest).deleted_at>=issuedAt)return{success:true,meta:{changes:0}};const u=users.get(sub)||{payload:'{}',updated_at:now};
          users.set(sub,{...u,email,name,picture});return{success:true,meta:{changes:1}};
        }
        if(sql.startsWith('INSERT INTO account_deletion_guard')){
          const [digest,generation,deleted_at,key,sub,origin,now]=args;
          const session=live(key,origin,now);if(!session||session.google_sub!==sub)return{success:true,meta:{changes:0}};
          guards.set(digest,{generation,deleted_at});return{success:true,meta:{changes:1}};
        }
        if(sql.startsWith('DELETE FROM user_sync')){
          if(failDelete)throw Error('synthetic failure');
          const [sub,key,expected,origin,now]=args,session=live(key,origin,now);
          if(!session||session.google_sub!==expected||expected!==sub||!users.has(sub))return{success:true,meta:{changes:0}};
          users.delete(sub);for(const [k,v] of sessions)if(v.google_sub===sub)sessions.delete(k);
          for(const [k,v] of feedback)if(v.owner===sub)feedback.delete(k);
          return{success:true,meta:{changes:1}};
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
    DB:{prepare(sql){return{bind(...args){return statement(sql,args)}}},async batch(list){if(revokeBeforeBatch){for(const [k,v] of sessions)if(v.google_sub==='A')sessions.delete(k);revokeBeforeBatch=false;}const maps=[users,sessions,guards,feedback],before=maps.map(m=>new Map(m));try{const result=[];for(const s of list)result.push(await s.run());return result;}catch(e){maps.forEach((m,i)=>{m.clear();for(const [k,v] of before[i])m.set(k,v)});throw e;}}}};
  const fetch=async(url,opts)=>{
    tokenCalls++;
    if(url.includes('/token')){lastExchange=opts.body;return{ok:true,json:async()=>({access_token:'synthetic-access-token'})}}
    if(url.includes('/userinfo'))return{ok:true,json:async()=>({sub:'A',email:'a@example.test',name:'Driver A',picture:''})};
    throw Error('unexpected network');
  };
  const api=evaluateWorker(worker,{crypto,URL,URLSearchParams,TextEncoder,Headers,Response,btoa,fetch},';return {router,getSigningSecret,isCloudConfigured,parseCookies,sessionDigest,createSessionToken,verifySession,pkceChallenge,deletionSubjectDigest}');
  const request=(path,opts={})=>{
    const origin=opts.origin||DEFAULT,method=opts.method||'GET',headers=new Headers();
    if(opts.cookie)headers.set('Cookie',opts.cookie);
    if(opts.owner)headers.set('X-Vroomi-Owner',opts.owner);
    if(!opts.legacyClient)headers.set('X-Vroomi-Client','trust003-v2');
    if(!opts.oldEpochClient)headers.set('X-Vroomi-Account-Epoch','1');
    if(opts.generation)headers.set('X-Vroomi-Generation',opts.generation);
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
  const deleteCall=(token,opts={})=>call('/api/account/delete',{method:'POST',cookie:cookie(token),owner:'A',body:{confirm:'DELETE_VROOMI_ACCOUNT'},...opts});
  let a,b,a2,guard;
  await test('initial accounts and sessions exist',async()=>{a=await mk();a2=await mk('A',OLD);b=await mk('B');return sessions.size===3&&users.size===2});
  await test('delete GET is rejected',async()=>{const r=await deleteCall(a,{method:'GET'});return r.status===405&&users.size===2});
  await test('unauthenticated deletion rejected',async()=>{const r=await deleteCall('v2.invalid');return r.status===401&&users.size===2});
  await test('missing owner is rejected',async()=>{const r=await deleteCall(a,{owner:null});return r.status===428&&users.size===2});
  await test('wrong owner cannot delete other account',async()=>{const r=await deleteCall(a,{owner:'B'});return r.status===409&&users.size===2});
  await test('wrong confirmation and array body rejected',async()=>{const r=await deleteCall(a,{body:{confirm:'yes'}}),q=await deleteCall(a,{body:[]});return r.status===400&&q.status===400&&users.size===2&&guards.size===0});
  await test('cross-origin or missing Origin cannot delete',async()=>{const r=await deleteCall(a,{headerOrigin:STAGE}),q=await deleteCall(a,{omitOrigin:true});return r.status===403&&q.status===403&&users.size===2});
  await test('expired session cannot delete',async()=>{const token=await mk(),key=await api.sessionDigest(token,env);sessions.get(key).expires_at=Date.now()-1;return (await deleteCall(token)).status===401&&users.size===2});
  await test('failed atomic batch preserves user and guard',async()=>{failDelete=true;try{const r=await deleteCall(a);return r.status===503&&users.has('A')&&guards.size===0&&feedback.has(1)}finally{failDelete=false}});
  let pre;
  await test('OAuth started before deletion is saved for replay test',async()=>{const r=await call('/auth/google');const state=getCookie(r,'__Host-vroomi_oauth_state');pre={state,nonce:state.split('.')[0]};return r.status===302&&state.split('.').length===4});
  await test('confirmed deletion removes A, all A sessions and linked feedback only',async()=>{const original=JSON.stringify(users.get('B')),r=await deleteCall(a),d=await r.json();guard=guards.get(await api.deletionSubjectDigest('A'));return r.status===200&&d.deleted&&d.owner==='A'&&!users.has('A')&&JSON.stringify(users.get('B'))===original&&[...sessions.values()].every(x=>x.google_sub!=='A')&&feedback.has(2)&&feedback.has(3)&&!feedback.has(1)&&guard&&guard.generation.length===43&&!r.headers.get('Set-Cookie')&&r.headers.get('Cache-Control')==='no-store'});
  await test('replay and other-device token cannot sync deleted data',async()=>{const r=await deleteCall(a),q=await call('/api/sync',{method:'POST',cookie:cookie(a2),owner:'A',origin:OLD,body:{logs:[{id:999}]}});return r.status===401&&q.status===401&&!users.has('A')});
  await test('B continues reading and syncing independently',async()=>{const r=await call('/api/sync',{cookie:cookie(b),owner:'B'}),q=await call('/api/sync',{method:'POST',cookie:cookie(b),owner:'B',body:{logs:[{id:2}]}});return r.status===200&&q.status===200&&JSON.parse(users.get('B').payload).logs[0].id===2});
  await test('OAuth initiated before deletion cannot recreate account',async()=>{const r=await call('/auth/callback?code=fake&state='+pre.nonce,{cookie:'__Host-vroomi_oauth_state='+pre.state,site:'cross-site'});return r.status===302&&r.headers.get('Location').includes('oauth_failed')&&!users.has('A')});
  await test('tampered signed OAuth timestamp fails before Google exchange',async()=>{const state=pre.state.split('.');state[2]=String(Date.now());state[3]=state[3].slice(0,-1)+(state[3].endsWith('A')?'B':'A');const n=tokenCalls,r=await call('/auth/callback?code=fake&state='+pre.nonce,{cookie:'__Host-vroomi_oauth_state='+state.join('.'),site:'cross-site'});return r.headers.get('Location').includes('invalid_state')&&tokenCalls===n&&!users.has('A')});
  let fresh;
  await test('fresh Google sign-in creates empty account with new generation',async()=>{while(Date.now()<=guard.deleted_at)await new Promise(resolve=>setTimeout(resolve,2));const start=await call('/auth/google'),state=getCookie(start,'__Host-vroomi_oauth_state'),r=await call('/auth/callback?code=fake&state='+state.split('.')[0],{cookie:'__Host-vroomi_oauth_state='+state,site:'cross-site'});fresh=getCookie(r,'__Host-vroomi_session');const d=await(await call('/api/me',{cookie:cookie(fresh)})).json();return r.headers.get('Location').includes('synced=1')&&d.user.generation===guard.generation&&users.get('A').payload==='{}'});
  await test('old intermediate client gets upgrade rather than reimporting',async()=>{const r=await call('/api/me',{cookie:cookie(fresh),oldEpochClient:true});return r.status===428});
  await test('missing or stale generation cannot read or upload recreated account',async()=>{const r=await call('/api/sync',{cookie:cookie(fresh),owner:'A'}),q=await call('/api/sync',{method:'POST',cookie:cookie(fresh),owner:'A',generation:'wrong',body:{logs:[{id:999}]}});return r.status===409&&q.status===409&&users.get('A').payload==='{}'});
  await test('new generation can write new records',async()=>{const r=await call('/api/sync',{method:'POST',cookie:cookie(fresh),owner:'A',generation:guard.generation,body:{logs:[{id:1000}]}});return r.status===200&&JSON.parse(users.get('A').payload).logs[0].id===1000});
  await test('stale generation cannot delete recreated account',async()=>{const r=await deleteCall(fresh,{generation:'wrong'});return r.status===409&&users.has('A')});
  await test('revoked between verification and batch prevents deletion and guard change',async()=>{const prev=guard.generation;revokeBeforeBatch=true;const r=await deleteCall(fresh,{generation:prev});return r.status===401&&users.has('A')&&guards.get(await api.deletionSubjectDigest('A')).generation===prev});
  if (backendOnly) return results;
  const extract=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw Error('missing helper');return s.slice(i,j)};
  const helpers=extract(html,'// BEGIN TRUST003 STORAGE HELPERS','// END TRUST003 STORAGE HELPERS')+extract(html,'// BEGIN TRUST002 DELETE HELPERS','// END TRUST002 DELETE HELPERS');
  const ui=new Function(helpers+';return {accountScope,workspaceKey,selectWorkspace,ownerMatches,deletionConfirmed,accountDeletionKeys,TRUST_PERSONAL_KEYS}')();
  await test('typed confirmation exact, blank or similar text denied',()=>ui.deletionConfirmed('ลบบัญชี')&&!ui.deletionConfirmed('')&&!ui.deletionConfirmed('ลบบัญชี '));
  await test('fresh generation has distinct storage, old scope rejected',()=>{const a={loggedIn:true,user:{sub:'A',generation:guard.generation}},scope=ui.accountScope('A',guard.generation);return ui.selectWorkspace(a,'account:A',true)===scope&&scope!=='account:A'&&!ui.ownerMatches(a,'account:A')&&ui.workspaceKey(scope,'vroomi_logs_v1')!==ui.workspaceKey('account:A','vroomi_logs_v1')});
  await test('selective cleanup covers every personal key and never targets another workspace or shared caches',()=>{const keys=ui.accountDeletionKeys('account:A',ui.TRUST_PERSONAL_KEYS);return keys.length===ui.TRUST_PERSONAL_KEYS.size+10&&keys.includes('vroomi_ny2570_seen_v1')&&
    ['vroomi_life_v1:', 'vroomi_life_presets_v1:', 'vroomi_life_guide_v1:', 'vroomi_life_voice_v1:', 'vroomi_life_cat_learn_v1:']
      .every(prefix=>keys.includes(prefix+'account:A')&&!keys.includes(prefix+'account:B')&&!keys.includes(prefix+'guest')&&!keys.includes(prefix+'legacy'))&&
    [...ui.TRUST_PERSONAL_KEYS].every(k=>keys.includes(ui.workspaceKey('account:A',k))&&!keys.includes(ui.workspaceKey('account:B',k))&&!keys.includes(ui.workspaceKey('guest',k))&&!keys.includes(k))&&!keys.includes('vroomi_oil_cache_v2')});
  await test('cleanup rejects non-account scopes',()=>{try{ui.accountDeletionKeys('guest',ui.TRUST_PERSONAL_KEYS);return false}catch{return true}});
  await test('new account skips unowned import, explicit backup and cancel controls exist',()=>html.includes('if(cloudUser && cloudUser.generation)return false;')&&html.includes('id="trust-delete-export"')&&html.includes('id="trust-delete-cancel"')&&html.includes('id="trust-delete-submit" type="button" disabled'));
  await test('delete route bypasses service worker caching',()=>{const handlers={};let called=0;const self={location:{origin:DEFAULT},addEventListener:(k,fn)=>handlers[k]=fn};new Function('self','URL',serviceWorker)(self,URL);for(const method of ['GET','POST'])handlers.fetch({request:{url:DEFAULT+'/api/account/delete',method,headers:{has:()=>false},mode:'navigate'},respondWith:()=>called++,waitUntil:()=>called++});return called===0});
  return results;
}
const results=await runTrust002Tests(readFileSync(new URL('../src/worker.js',import.meta.url),'utf8'),readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{crypto:webcrypto,URL,URLSearchParams,TextEncoder,Headers,Response,btoa});
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
