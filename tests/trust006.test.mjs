// TRUST-006: isolated route, consent history and actual Privacy Center JS tests.
import {readFileSync} from 'node:fs';
import { backendOnly, evaluateWorker } from './worker-source-fixture.mjs';
async function runTrust006Tests(worker,html,policy,schema,platform){
  const {URL,Response}=platform,results=[];
  const test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
  const host='https://vroomi.app',A={sub:'A',sessionKey:'a',origin:host},B={sub:'B',sessionKey:'b',origin:host};
  let events=[],next=0,reads=0,writes=0,down=false,revoked=false,generation=null;
  const db={prepare(sql){return{bind(...args){return{
    async all(){reads++;if(down)throw Error('offline');if(!sql.includes('FROM auth_sessions s LEFT JOIN marketing_consent_events')||!sql.includes('LIMIT 26'))throw Error('unsafe select');
      const [before,key,sub,origin,now]=args;if(revoked||key!==sub.toLowerCase()||origin!==host||!now)return{success:true,results:[]};
      const rows=events.filter(e=>e.google_sub===sub&&e.id<before).sort((a,b)=>b.id-a.id).slice(0,26);
      return{success:true,results:rows.length?rows.map(({google_sub,...r})=>r):[{id:null}]};
    },
    async run(){writes++;if(down)throw Error('offline');if(!sql.includes('INSERT INTO marketing_consent_events')||!sql.includes('MAX(id)')||!sql.includes('EXISTS (SELECT 1 FROM auth_sessions'))throw Error('unsafe insert');
      const [sub,granted,wording_version,wording,created_at,key,owner,origin,expiry,owner2,expected]=args;
      const last=events.filter(e=>e.google_sub===sub).at(-1)?.id||0;
      if(revoked||key!==sub.toLowerCase()||owner!==sub||owner2!==sub||origin!==host||!expiry||last!==expected)return{success:true,meta:{changes:0}};
      const id=++next;events.push({id,google_sub:sub,granted,wording_version,wording,source:'privacy_center',created_at});
      return{success:true,meta:{changes:1,last_row_id:id}};
    }
  }}}}};
  const env={DB:db,GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture-google',SESSION_SECRET:'synthetic-independent-secret-0000000000'};
  const api=evaluateWorker(worker,{URL,Response,generation:()=>generation},';verifySession=async r=>r.session;accountDeletionGeneration=async()=>generation();return {router,marketingState,MARKETING_VERSION,MARKETING_WORDING};');
  const call=(body,opts={})=>{const method=opts.method||'POST',headers={'origin':opts.noOrigin?null:opts.origin||host,'content-type':opts.type||'application/json','sec-fetch-site':opts.site||'same-origin','x-vroomi-owner':opts.owner===undefined?'A':opts.owner,'x-vroomi-generation':opts.generation||null};return api.router.fetch({url:(opts.host||host)+'/api/account/privacy',method,session:opts.session===undefined?A:opts.session,headers:{get:k=>headers[k.toLowerCase()]??null},text:async()=>opts.raw??JSON.stringify(body)},env,{})};
  const read=async(opts)=>{const r=await call({action:'read'},opts);return r.json()};
  const set=(granted,expectedEventId,opts={},body={})=>call({action:'set',granted,expectedEventId,version:api.MARKETING_VERSION,...body},opts);
  await test('fresh account default OFF, no event written',async()=>{const d=await read();return d.consent.granted===false&&d.consent.lastEventId===0&&d.events.length===0&&writes===0});
  await test('no session or wrong/missing owner denied',async()=>{const n=reads;return (await call({action:'read'},{session:null})).status===401&&(await call({action:'read'},{owner:'B'})).status===409&&(await call({action:'read'},{owner:null})).status===428&&reads===n});
  await test('GET, cross-origin, absent Origin, cross-site denied',async()=>{const n=writes;return (await set(true,0,{method:'GET'})).status===405&&(await set(true,0,{origin:'https://evil.test'})).status===403&&(await set(true,0,{noOrigin:true})).status===403&&(await set(true,0,{site:'cross-site'})).status===403&&writes===n});
  await test('wrong generation denied',async()=>{generation='new';try{return (await set(true,0)).status===409&&(await call({action:'read'},{generation:'old'})).status===409&&(await read({generation:'new'})).consent.granted===false}finally{generation=null}});
  await test('explicit Boolean and current wording required to grant',async()=>{const n=writes;return (await set('true',0)).status===400&&(await set(true,0,{}, {version:'old'})).status===400&&(await set(true,-1)).status===400&&writes===n});
  await test('malformed JSON, array, wrong MIME, oversized and unknown action rejected',async()=>{const n=writes;return (await call({}, {raw:'{'})).status===400&&(await call([])).status===400&&(await call({}, {type:'text/plain'})).status===415&&(await call({}, {raw:'x'.repeat(2049)})).status===413&&(await call({action:'delete'})).status===400&&writes===n});
  await test('grant is stored with authoritative identity, server timestamp, wording and source',async()=>{const started=Date.now(),r=await set(true,0,{}, {google_sub:'B',created_at:1,wording:'injected',source:'injected'}),d=await r.json(),e=events[0];return r.status===200&&d.consent.granted&&e.google_sub==='A'&&e.created_at>=started&&e.wording===api.MARKETING_WORDING&&e.wording_version===api.MARKETING_VERSION&&e.source==='privacy_center'});
  await test('B is unaffected by A consent',async()=>{const d=await read({session:B,owner:'B'});return !d.consent.granted&&d.events.length===0});
  await test('withdrawal appends without overwriting earlier grant',async()=>{const r=await set(false,events[0].id),d=await read();return r.status===200&&!d.consent.granted&&d.events.length===2&&d.events[0].granted===0&&d.events[1].granted===1});
  await test('stale grant/replay cannot overwrite later withdrawal',async()=>{const n=events.length,r=await set(true,events[0].id);return r.status===409&&events.length===n&&!(await read()).consent.granted});
  await test('regrant requires explicit fresh action',async()=>{const d=await read(),r=await set(true,d.consent.lastEventId);return r.status===200&&(await read()).consent.granted&&events.length===3});
  await test('old wording is not effective permission',()=>api.marketingState({id:7,granted:1,wording_version:'old',created_at:1}).granted===false);
  await test('revoked during SQL denies read and append',async()=>{const n=events.length;revoked=true;try{return (await call({action:'read'})).status===401&&(await set(false,events.at(-1).id)).status===409&&events.length===n}finally{revoked=false}});
  await test('database error is visible, no false success',async()=>{down=true;try{return (await call({action:'read'})).status===503&&(await set(false,events.at(-1).id)).status===503}finally{down=false}});
  await test('history pages are bounded, distinct and owner-only',async()=>{for(let i=0;i<30;i++)if((await set(i%2===0,events.at(-1).id)).status!==200)return false;const d=await read(),r=await call({action:'history',before:d.nextBefore}),p=await r.json();return d.events.length===25&&p.events.length===8&&new Set([...d.events,...p.events].map(e=>e.id)).size===33&&!p.nextBefore&&!('consent'in p)});
  await test('invalid history cursor rejected',async()=> (await call({action:'history',before:'1'})).status===400);
  await test('privacy API no-store and wording emitted by the server',async()=>{const r=await call({action:'read'});return r.headers.get('Cache-Control').includes('no-store')&&(await r.json()).consent.wording===api.MARKETING_WORDING});
  await test('append-only schema with cascade on deletion',()=>schema.includes('marketing_consent_events')&&schema.includes('google_sub TEXT NOT NULL REFERENCES user_sync(google_sub) ON DELETE CASCADE')&&schema.includes('CHECK(granted IN (0,1))')&&!worker.includes('UPDATE marketing_consent_events'));
  if (backendOnly) return results;
  await test('consent wording matches the client and policy',()=>html.includes(api.MARKETING_WORDING)&&policy.includes(api.MARKETING_WORDING));
  // Execute the real client module against a small DOM/fetch fixture.
  const code=html.slice(html.indexOf('// BEGIN TRUST006 PRIVACY CENTER'),html.indexOf('// END TRUST006 PRIVACY CENTER'));
  class El {constructor(){this.events={};this.children=[];this.checked=false;this.disabled=true;this.textContent='';this.clicks=0;this.classList={add(){},remove(){},toggle(){}}}addEventListener(k,f){this.events[k]=f}replaceChildren(){this.children=[]}append(x){this.children.push(x)}click(){this.clicks++;return this.events.click?.()}}
  function ui(guest=false){
    const els=new Map(),calls=[],downloads=[],get=k=>{if(!els.has(k))els.set(k,new El());return els.get(k)};
    const o={owner:guest?null:'A',fail:false,hold:null,state:{granted:false,lastEventId:0,updatedAt:null,version:api.MARKETING_VERSION,wording:api.MARKETING_WORDING}};
    const doc={getElementById:get,createElement:()=>new El(),addEventListener(){},hidden:false},win={addEventListener(){}};
    const fetch=async(url,opt)=>{const body=opt.body?JSON.parse(opt.body):null;calls.push({url,body,opt});if(o.hold)await o.hold;if(o.fail)throw Error('network');if(url==='/api/sync')return{ok:true,json:async()=>({owner:'A',payload:{logs:[1]}})};if(body.action==='set')o.state={...o.state,granted:body.granted,lastEventId:o.state.lastEventId+1,updatedAt:Date.now()};return{ok:true,json:async()=>({ok:true,owner:'A',consent:o.state,events:[]})}};
  const make=new Function('document','window','fetch','o','downloadFile','scope','el',`const currentCloudOwner=()=>o.owner,cloudUser={email:'a@example.test'},cloudOwnerHeaders=owner=>({'X-Vroomi-Owner':owner}),workspaceActive=()=>true,deleteBusy=false,importBusy=false,getFullSyncPayload=()=>({schemaVersion:3,logs:[1],liveTrips:[],fuelLogs:[]}),showToast=()=>{};`+code+';return {openPrivacyCenter,closePrivacyCenter,refreshPrivacy}');
    const m=make(doc,win,fetch,o,(...args)=>downloads.push(args),guest?'guest':'account:A',{modalSync:get('sync')});
    return {get,calls,downloads,o,m};
  }
  const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
  await test('guest cannot grant, but local download works',async()=>{const x=ui(true);x.m.openPrivacyCenter();await flush();x.get('privacy-local-export').click();return x.get('privacy-marketing').disabled&&!x.get('privacy-marketing').checked&&x.calls.length===0&&x.downloads.length===1&&x.get('privacy-delete').disabled});
  await test('signed-in UI loads OFF without implicit opt-in; toggles and withdraws via server',async()=>{const x=ui();x.m.openPrivacyCenter();await flush();const c=x.get('privacy-marketing');if(c.checked||c.disabled||x.calls.length!==1)return false;c.checked=true;await c.events.change();if(!c.checked)return false;c.checked=false;await c.events.change();return !c.checked&&x.calls.filter(z=>z.body?.action==='set').map(z=>z.body.granted).join(',')==='true,false'});
  await test('failed consent write leaves unconfirmed state disabled, not optimistic ON',async()=>{const x=ui();x.m.openPrivacyCenter();await flush();x.o.fail=true;const c=x.get('privacy-marketing');c.checked=true;await c.events.change();return !c.checked&&c.disabled&&x.get('privacy-status').textContent.includes('ยืนยันผลไม่ได้')});
  await test('closing during pending read prevents stale render',async()=>{const x=ui();let release;x.o.hold=new Promise(r=>release=r);x.m.openPrivacyCenter();x.m.closePrivacyCenter();release();await flush();return x.get('privacy-marketing').disabled&&x.get('privacy-history').children.length===0});
  await test('Cloud export and delete reuse verified owner and existing confirmation flow',async()=>{const x=ui();x.m.openPrivacyCenter();await flush();await x.get('privacy-cloud-export').click();x.get('privacy-delete').click();return x.downloads.length===1&&x.calls.at(-1).opt.headers['X-Vroomi-Owner']==='A'&&x.get('trust-delete-open').clicks===1});
  await test('rights link opens existing support form without exposing records',async()=>{const x=ui(true);x.m.openPrivacyCenter();x.get('privacy-rights').click();return x.get('btn-open-feedback').clicks===1&&x.calls.length===0});
  return results;
}
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const results=await runTrust006Tests(read('../src/worker.js'),read('../public/index.html'),backendOnly ? '' : read('../public/privacy.html'),read('../schema.sql'),{URL,Response});
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
