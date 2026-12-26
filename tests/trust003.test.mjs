// TRUST-003 isolated synthetic tests. No network, OAuth, production or real data.
import { readFileSync } from 'node:fs';
import { backendOnly, evaluateWorker } from './worker-source-fixture.mjs';
async function runTrust003Tests(worker, html, serviceWorker) {
  const results = [];
  async function test(name, fn) {
    try { if (await fn() !== true) throw Error('assertion failed'); results.push({name, pass:true}); }
    catch(e) { results.push({name, pass:false, error:String(e)}); }
  }
  const extract = (s,a,b) => { const i=s.indexOf(a),j=s.indexOf(b,i); if(i<0||j<0)throw Error('missing source section '+a); return s.slice(i,j); };
  await test('worker syntax',()=>{evaluateWorker(worker, {}, 'return router;');return true});
  const host='https://test.example';
  const router=evaluateWorker(worker, {host},
    'verifySession=async r=>r.session?{...r.session,sessionKey:"mock-session",origin:host}:null;revokeSession=async()=>{};accountDeletionGeneration=async()=>null;return router;');
  const db=new Map([['A',{payload:'{"logs":[{"id":1,"payout":85}]}',updated_at:1}],['B',{payload:'{"logs":[{"id":2,"payout":21}]}',updated_at:2}]]);
  let reads=0,writes=0,bodyReads=0;
  const env={GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_SECRET:'synthetic-secret-for-tests-only-123456',AUTH_ALLOWED_ORIGINS:host,DB:{prepare(sql){return{bind(...args){return{async first(){reads++;return db.get(args[0]);},async run(){writes++;db.set(args[2],{payload:args[0],updated_at:args[1]});return {success:true,meta:{changes:1}};}}}}}}};
  const request=(path,method,session,header,body={logs:[{id:3,updatedAt:Date.now(),payout:123}]})=>{
    const headers=new Headers({'Content-Type':'application/json',Origin:host});
    if (header) headers.set('X-Vroomi-Owner',header);
    const request=new Request(host+path,{method,headers,body:method==='POST'?JSON.stringify(body):undefined});
    return {url:request.url,method,headers,session,get body(){bodyReads++;return request.body;}};
  };
  const call=async(...args)=>{
    const response=await router.fetch(request(...args),env,{});
    return {status:response.status,body:await response.json(),headers:Object.fromEntries([...response.headers].map(([key,value])=>[key==='set-cookie'?'Set-Cookie':key,value]))};
  };
  const a={sub:'A',email:'a@example.test'},b={sub:'B',email:'b@example.test'};
  await test('unauthenticated GET returns 401 before DB access',async()=>{const n=reads;return (await call('/api/sync','GET',null,'A')).status===401&&reads===n});
  await test('old client GET without owner rejected before DB access',async()=>{const n=reads;return (await call('/api/sync','GET',a,null)).status===428&&reads===n});
  await test('stale A GET on B session rejected before DB access',async()=>{const n=reads;return (await call('/api/sync','GET',b,'A')).status===409&&reads===n});
  await test('matching GET reads only requested owner',async()=>{const r=await call('/api/sync','GET',a,'A');return r.status===200&&r.body.owner==='A'&&r.body.payload.logs[0].payout===85});
  await test('stale A POST on B rejected before body or DB',async()=>{const n=writes,p=bodyReads;return (await call('/api/sync','POST',b,'A')).status===409&&writes===n&&bodyReads===p});
  await test('old client POST rejected before body or DB',async()=>{const n=writes,p=bodyReads;return (await call('/api/sync','POST',a,null)).status===428&&writes===n&&bodyReads===p});
  await test('matching POST updates A only',async()=>{const before=db.get('B').payload,r=await call('/api/sync','POST',a,'A');return r.status===200&&r.body.owner==='A'&&JSON.parse(db.get('A').payload).logs.some(log=>log.payout===123)&&db.get('B').payload===before});
  await test('stale logout cannot clear B session',async()=>{const r=await call('/auth/logout','POST',b,'A');return r.status===409&&!r.headers['Set-Cookie']});
  await test('matching logout clears session',async()=>{const r=await call('/auth/logout','POST',a,'A');return r.status===200&&r.headers['Set-Cookie'].includes('Max-Age=0')});
  await test('me returns stable subject',async()=>{const r=await call('/api/me','GET',b,null);return r.body.loggedIn&&r.body.user.sub==='B'});
  await test('unreadable cloud payload fails closed and is not replaced',async()=>{const old=db.get('A');db.set('A',{payload:'{broken',updated_at:1});const n=writes,r=await call('/api/sync','GET',a,'A');db.set('A',old);return r.status===503&&writes===n});
  await test('array payload cannot overwrite cloud data',async()=>{const n=writes,r=await call('/api/sync','POST',a,'A',[]);return r.status===400&&writes===n});
  if (backendOnly) return results;
  const helpers=extract(html,'// BEGIN TRUST003 STORAGE HELPERS','// END TRUST003 STORAGE HELPERS');
  const A={loggedIn:true,user:{sub:'A',email:'a@example.test'}},B={loggedIn:true,user:{sub:'B'}},G={loggedIn:false};
  const h=new Function(helpers+';return {accountScope,workspaceKey,selectWorkspace,ownerMatches}')();
  const sync=extract(html,'      function currentCloudOwner()','      function renderCloudSyncUI()');
  const init=extract(html,'      async function initCloudSync()','      const btnCloseSync2');
  await test('Sprint frontend inline application syntax', () => {
    // Helper declarations can precede the app bootstrap in the same script.
    const app = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .find(([, source]) => source.includes('(async () => {'));
    if (!app) throw Error('missing inline application');
    new Function(app[1]);
    return true;
  });
  await test('first guest preserves legacy',()=>h.selectWorkspace(G,null,false)==='legacy');
  await test('A signs in to its own scope',()=>h.selectWorkspace(A,'legacy',false)==='account:A');
  await test('B never selects A scope on successful identity',()=>h.selectWorkspace(B,'account:A',true)==='account:B');
  await test('logout selects separate guest',()=>h.selectWorkspace(G,'account:A',true)==='guest');
  await test('offline keeps last local scope only',()=>h.selectWorkspace(null,'account:A',true)==='account:A');
  await test('incompatible identity never opens legacy',()=>h.selectWorkspace({loggedIn:true,user:{}},'legacy',false)==='guest');
  await test('same account returns to same scope',()=>h.selectWorkspace(A,'guest',true)==='account:A');
  await test('all seven personal keys isolate A, B, guest and legacy',()=>['vroomi_cfg_v1','vroomi_logs_v1','vroomi_daily_fixed_v1','vroomi_meta_v1','vroomi_carcare_v1','vroomi_sos_v1','vroomi_dark_mode_v1'].every(k=>new Set(['account:A','account:B','guest','legacy'].map(s=>h.workspaceKey(s,k))).size===4));
  await test('legacy key unchanged',()=>h.workspaceKey('legacy','vroomi_logs_v1')==='vroomi_logs_v1');
  await test('public oil cache remains shared',()=>h.workspaceKey('account:A','vroomi_oil_cache_v2')==='vroomi_oil_cache_v2');
  await test('synthetic storage A/B isolation and legacy preservation',()=>{const m=new Map();for(const [s,v] of [['legacy',11],['account:A',85],['account:B',21],['guest',7]])m.set(h.workspaceKey(s,'vroomi_logs_v1'),v);return m.size===4&&m.get(h.workspaceKey('account:A','vroomi_logs_v1'))===85&&m.get(h.workspaceKey('account:B','vroomi_logs_v1'))===21&&m.get('vroomi_logs_v1')===11});
  const storageCode=extract(html,'      function safeGet(key)','      async function loadIdentity()')+extract(html,'      function readJSON(key, fallback)','      function todayISO()');
  const storage=new Function('o',helpers+`const scope=o.scope,workspaceActive=()=>o.active;
    const localStorage={getItem:k=>o.map.get(k)??null,setItem:(k,v)=>{if(o.fail)throw Error('quota');o.map.set(k,v);}};
    const workspaceOK=true,document={getElementById:()=>({querySelector(){o.alerts=(o.alerts||0)+1;return {}}})};
    `+storageCode+';return {readJSON,writeJSON,failed:()=>storageWriteFailed};');
  await test('actual storage functions write only to selected account',()=>{const m=new Map([['vroomi_logs_v1','[85]']]);const a=storage({scope:'account:A',active:true,map:m}),b=storage({scope:'account:B',active:true,map:m});return a.writeJSON('vroomi_logs_v1',[12])&&b.writeJSON('vroomi_logs_v1',[21])&&a.readJSON('vroomi_logs_v1',[])[0]===12&&b.readJSON('vroomi_logs_v1',[])[0]===21&&m.get('vroomi_logs_v1')==='[85]'});
  await test('actual storage function rejects stale local write',()=>{const o={scope:'account:A',active:false,map:new Map()};const a=storage(o);return a.writeJSON('vroomi_logs_v1',[12])===false&&a.failed()&&o.map.size===0&&o.alerts===1});
  await test('actual storage quota failure is visible and blocks success',()=>{const o={scope:'account:A',active:true,map:new Map(),fail:true};const a=storage(o);return a.writeJSON('vroomi_logs_v1',[12])===false&&a.failed()&&o.alerts===1});
  const make=new Function('o',helpers+
    `const scope=o.scope||'account:A',bootIdentity=o.info===undefined?{loggedIn:true,configured:true,user:{sub:'A'}}:o.info;
    let cloudUser=o.user===undefined?{sub:'A'}:o.user, cloudConfigured=false,syncReady=!!o.ready,syncEpoch=0,syncController=null,syncTimer=null,isMergingCloud=false,storageWriteFailed=!!o.failed;
    let syncRevision=o.ready?9:null,syncInProgress=null,syncRequested=false,syncStatus='',syncSettings={owner:'A',edits:{}};
    const workspaceActive=()=>o.active!==false, invalidateWorkspace=()=>{o.invalidated=true;syncReady=false;syncEpoch++;};
    const accountHadDataAtBoot=false,importSource=null,pendingSync=false,markPending=()=>{},storageReadFailed=false;
    let accountHadData=false; const pendingLegacyImport=()=>!!o.pending, maybeOfferLegacyImport=()=>{o.offered=true}, requestClientUpgrade=()=>{o.upgrade=true;syncReady=false};
    const appMeta={}, META_KEY='meta', SYNC_SETTINGS='tracker', _origWriteJSON=key=>{if(key===META_KEY)o.saved=(o.saved||0)+1;return true;};
    const fetch=(url,opts)=>{o.calls.push({url,opts});return o.fetch(url,opts)};
    class AbortController {constructor(){this.signal={aborted:false}}abort(){this.signal.aborted=true}}
    const window={location:{search:''},history:{replaceState(){}}};
    const getFullSyncPayload=()=>({logs:[{id:1}]}),mergeCanonical=d=>{o.merged=d.payload;syncRevision=d.updatedAt};
    const renderVehiclePill=()=>{},updateTodayCalc=()=>{},renderHistory=()=>{},renderCarCare=()=>{},renderSosInputs=()=>{},renderCloudSyncUI=()=>{},showToast=()=>{};
    `+sync+init+`;return {pushCloudSync,initCloudSync,currentCloudOwner,ready:()=>syncReady};`);
  const fixture=(opts={})=>({calls:[],fetch:async()=>({status:200,ok:true,json:async()=>({ok:true,owner:'A',accountId:'A',updatedAt:10,payload:{logs:[{id:1}]}})}),...opts});
  await test('client refuses upload before initial remote read',async()=>{const o=fixture();await make(o).pushCloudSync();return o.calls.length===0});
  await test('client refuses upload if local storage failed',async()=>{const o=fixture({ready:true,failed:true});await make(o).pushCloudSync();return o.calls.length===0});
  await test('client refuses mismatched scope/user',async()=>{const o=fixture({ready:true,user:{sub:'B'}});await make(o).pushCloudSync();return o.calls.length===0});
  await test('client refuses stale tab',async()=>{const o=fixture({ready:true,active:false});await make(o).pushCloudSync();return o.calls.length===0});
  await test('client sends owner and revision, and accepts a matching reply',async()=>{const o=fixture({ready:true});await make(o).pushCloudSync();return o.calls.length===1&&o.calls[0].opts.headers['X-Vroomi-Owner']==='A'&&JSON.parse(o.calls[0].opts.body).baseUpdatedAt===9&&o.saved===1});
  await test('client ignores stale asynchronous POST result',async()=>{const o=fixture({ready:true,fetch:async()=>{o.active=false;return{status:200,ok:true,json:async()=>({owner:'A'})}}});await make(o).pushCloudSync();return !o.saved});
  await test('client invalidates on server mismatch',async()=>{const o=fixture({ready:true,fetch:async()=>({status:409,ok:false,json:async()=>({ok:false,error:'account_changed'})})});await make(o).pushCloudSync();return o.invalidated===true&&!o.saved});
  await test('client invalidates on mismatched POST reply',async()=>{const o=fixture({ready:true,fetch:async()=>({status:200,ok:true,json:async()=>({owner:'B'})})});await make(o).pushCloudSync();return o.invalidated===true&&!o.saved});
  await test('failed initial GET never permits upload',async()=>{const o=fixture({fetch:async()=>({status:503,ok:false})});const m=make(o);await m.initCloudSync();await m.pushCloudSync();return !m.ready()&&o.calls.length===1&&!o.merged});
  await test('matching initial GET enables same-owner sync',async()=>{const o=fixture();const m=make(o);await m.initCloudSync();return m.ready()&&o.calls[0].opts.headers['X-Vroomi-Owner']==='A'&&o.merged.logs[0].id===1});
  await test('mismatched initial GET never merges or uploads',async()=>{const o=fixture({fetch:async()=>({status:200,ok:true,json:async()=>({owner:'B',payload:{logs:[{id:2}]}})})});const m=make(o);await m.initCloudSync();await m.pushCloudSync();return !m.ready()&&!o.merged&&o.calls.length===1});
  await test('stale async GET never merges',async()=>{const o=fixture({fetch:async()=>{o.active=false;return{status:200,ok:true,json:async()=>({owner:'A',payload:{logs:[{id:2}]}})}}});const m=make(o);await m.initCloudSync();return !m.ready()&&!o.merged});
  await test('offline boot does not call sync',async()=>{const o=fixture({info:null,user:null});const m=make(o);await m.initCloudSync();await m.pushCloudSync();return !m.ready()&&o.calls.length===0});
  await test('old API provides explicit update signal',async()=>{const r=await call('/api/sync','GET',a,null);return r.status===428&&r.body.updateRequired===true&&r.headers['x-vroomi-update-required']==='trust003-v2'});
  await test('client 428 stops sync and signals update',async()=>{const o=fixture({ready:true,fetch:async()=>({status:428,ok:false})});const m=make(o);await m.pushCloudSync();return o.upgrade===true&&!m.ready()&&!o.saved});
  await test('pending import cannot upload partial state',async()=>{const o=fixture({ready:true,pending:true});await make(o).pushCloudSync();return o.calls.length===0});
  const importCode=extract(html,'// BEGIN TRUST003 IMPORT HELPERS','// END TRUST003 IMPORT HELPERS');
  const imp=new Function(importCode+';return {legacyClaimAllows,buildLegacyImport}')();
  const rec=(id,payout)=>({id,payout,isoDate:'2026-12-10',updatedAt:id});
  const current={logs:[rec(100,50)],dailyFixed:{'2026-12-10':200},deletedIds:{},config:{price:38},carCare:{oilBaseKm:10},sosData:{famName:'A'},darkMode:false};
  const source={logs:[rec(200,70)],dailyFixed:{'2026-12-09':300},config:{price:40},carCare:{oilBaseKm:20},sosData:{famName:'B'},darkMode:true};
  await test('import preserves existing account and source records',()=>{const snap=JSON.stringify(source),p=imp.buildLegacyImport(current,source,true);return p.added===1&&p.payload.logs.length===2&&p.payload.dailyFixed['2026-12-10']===200&&p.payload.dailyFixed['2026-12-09']===300&&p.payload.config.price===38&&JSON.stringify(source)===snap});
  await test('new account imports legacy preferences',()=>{const p=imp.buildLegacyImport({...current,logs:[]},source,false);return p.payload.config.price===40&&p.payload.carCare.oilBaseKm===20&&p.payload.sosData.famName==='B'&&p.payload.darkMode===true});
  await test('same record import is idempotent',()=>{const p=imp.buildLegacyImport(current,source,true);const q=imp.buildLegacyImport(p.payload,source,true);return q.added===0&&q.payload.logs.length===2});
  await test('conflicting record and daily snapshot retain account value',()=>{const p=imp.buildLegacyImport(current,{...source,logs:[rec(100,99)],dailyFixed:{'2026-12-10':999}},true);return p.added===0&&p.conflicts===2&&p.payload.logs[0].payout===50&&p.payload.dailyFixed['2026-12-10']===200});
  await test('deleted records are not resurrected',()=>{const p=imp.buildLegacyImport({...current,deletedIds:{200:200}},{...source,logs:[rec(200,70),rec(300,80)],deletedIds:{300:300}},true);return p.added===0&&p.payload.logs.length===1});
  await test('claim prevents another account or repeat completed import',()=>imp.legacyClaimAllows(null,'account:A')&&imp.legacyClaimAllows({owner:'account:A',state:'pending'},'account:A')&&!imp.legacyClaimAllows({owner:'account:A',state:'pending'},'account:B')&&!imp.legacyClaimAllows({owner:'account:A',state:'complete'},'account:A'));
  await test('import preserves all 2001 records that fit, with a byte guard before the claim',()=>{
    const large={...source,logs:Array.from({length:2001},(_,i)=>rec(i+1000,1))};
    const p=imp.buildLegacyImport(current,large,true);
    const guard=html.indexOf('byteLength > 1_850_000');
    return p.added===2001&&p.payload.logs.length===2002&&large.logs.length===2001&&guard>=0&&guard<html.indexOf("state:'pending'");
  });
  const sourceCode=extract(html,'      function claimKey(source)','      function eligibleSource(source)');
  const readSource=new Function('o',helpers+`const scope=o.scope,legacySources=['legacy','guest'],safeGet=k=>o.map.get(k)??null;
    const CFG_KEY='vroomi_cfg_v1',LOG_KEY='vroomi_logs_v1',DAILY_FIXED_KEY='vroomi_daily_fixed_v1',CARE_KEY='vroomi_carcare_v1',SOS_KEY='vroomi_sos_v1',META_KEY='vroomi_meta_v1',DARK_KEY='vroomi_dark_mode_v1';
    `+sourceCode+';return {readLegacySource,pendingLegacyImport}');
  await test('confirmed snapshot ignores later Guest writes',()=>{const m=new Map([['vroomi_trust_import_claim_v2:guest',JSON.stringify({owner:'account:A',state:'complete'})],['vroomi_trust_import_snapshot_v2:account:A:guest',JSON.stringify({logs:[rec(100,50)]})],[h.workspaceKey('guest','vroomi_logs_v1'),JSON.stringify([rec(200,99)])]]);return readSource({scope:'account:A',map:m}).readLegacySource('guest').logs[0].payout===50});
  await test('other account cannot read claimed legacy source through importer',()=>{const m=new Map([['vroomi_trust_import_claim_v2:legacy',JSON.stringify({owner:'account:A',state:'complete'})],['vroomi_logs_v1',JSON.stringify([rec(100,50)])]]);try{readSource({scope:'account:B',map:m}).readLegacySource('legacy');return false}catch(e){return e.message==='account_changed'}});
  await test('pending claim is detected for owner only',()=>{const m=new Map([['vroomi_trust_import_claim_v2:legacy',JSON.stringify({owner:'account:A',state:'pending'})]]);return readSource({scope:'account:A',map:m}).pendingLegacyImport()&&!readSource({scope:'account:B',map:m}).pendingLegacyImport()});
  await test('service worker syntax and cache version',()=>{new Function(serviceWorker);return serviceWorker.includes("RELEASE = 'v3.2.9'")&&serviceWorker.includes("PREVIOUS_RELEASE = 'v3.2.8'")&&serviceWorker.includes('VROOMI_CLIENT: trust003-v2')});
  await test('SW LAZY_LIFE_PATHS uses network-first with cache fallback',async()=>{
    const fnCode=extract(serviceWorker,'async function getPublicResource','const UPGRADE_HEADER');
    const mk=(netFn)=>{
      const store=new Map([['/vroomi-life-app.js','old-cached-js']]);
      const cache={match:async req=>store.get(req),put:async(req,res)=>{store.set(req,res)}};
      const caches={open:async()=>cache,match:async()=>null};
      const event={waitUntil:p=>{p.catch(()=>{})}};
      const run=new Function('caches','withTimeout','offline','STATIC_CACHE','PREVIOUS_STATIC_CACHE','LEGACY_CACHE','MODULE_PATH','OIL_PATH','LAZY_LIFE_PATHS',fnCode+';return getPublicResource')(caches,netFn,()=>({status:503}),'vroomi-assets-v3.2.9','vroomi-assets-v3.2.8','vroomi-static-v2.4.0','/ev-charge-calc.js','/api/oil-prices',new Set(['/vroomi-life-app.js','/vroomi-life-app.css']));
      return {run,store,event};
    };
    const online=mk(async()=>({ok:true,redirected:false,status:200,body:'fresh-js',clone(){return 'fresh-js'}}));
    const resOnline=await online.run('/vroomi-life-app.js','/vroomi-life-app.js',online.event);
    const offlineCtx=mk(async()=>{throw new Error('offline')});
    const resOffline=await offlineCtx.run('/vroomi-life-app.js','/vroomi-life-app.js',offlineCtx.event);
    return resOnline.body==='fresh-js'&&online.store.get('/vroomi-life-app.js')==='fresh-js'&&resOffline==='old-cached-js';
  });
  const swUpgrade=extract(serviceWorker,'async function upgradeLegacyClient','self.addEventListener(\'fetch\'');
  const mockUpgrade=new Function('self','fetch','URL',`const UPGRADE_HEADER='X-Vroomi-Update-Required',upgradedClients=new Set();`+swUpgrade+';return upgradeLegacyClient');
  class FakeURL {
    constructor(u,base){this.raw=u.startsWith('/')?(base||'https://test.example')+u:u;this.origin='https://test.example';this.pathname=this.raw.split(this.origin)[1].split('?')[0];this.params=new Map();this.searchParams={has:k=>this.params.has(k),set:(k,v)=>this.params.set(k,v)};}
    toString(){return this.raw+(this.params.size?'?'+[...this.params].map(([k,v])=>k+'='+v).join('&'):'')}
  }
  const upgradeFixture=(shell=true)=>{const o={navigations:[],messages:[],fetches:0};const self={location:{origin:'https://test.example'},clients:{get:async()=>({url:'https://test.example/',postMessage:v=>o.messages.push(v),navigate:async v=>o.navigations.push(v)})}};o.fn=mockUpgrade(self,async()=>{o.fetches++;return{ok:true,text:async()=>shell?'VROOMI_CLIENT: trust003-v2':'old shell'}},FakeURL);return o};
  const upgradeResponse=(status=428,header='trust003-v2')=>({status,headers:{get:()=>header}});
  await test('AUD-06 SW prompts rejected client once without navigating past its draft',async()=>{const o=upgradeFixture();await o.fn('tab1',upgradeResponse());await o.fn('tab1',upgradeResponse());return o.navigations.length===0&&o.messages.length===1&&o.messages[0].type==='VROOMI_UPDATE_REQUIRED'&&o.fetches===1});
  await test('SW never reloads if new shell is unavailable',async()=>{const o=upgradeFixture(false);await o.fn('tab1',upgradeResponse());return o.navigations.length===0&&o.messages.length===0&&o.fetches===1});
  await test('SW does not upgrade unrelated rejection',async()=>{const o=upgradeFixture();await o.fn('tab1',upgradeResponse(409));await o.fn('tab1',upgradeResponse(428,'other'));return o.navigations.length===0&&o.fetches===0});
  return results;
}
const results = await runTrust003Tests(readFileSync(new URL('../src/worker.js', import.meta.url),'utf8'),readFileSync(new URL('../public/index.html', import.meta.url),'utf8'),readFileSync(new URL('../public/sw.js', import.meta.url),'utf8'));
for (const r of results) console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(`${results.filter(r=>r.pass).length}/${results.length} passed`);
if(results.some(r=>!r.pass))process.exitCode=1;
