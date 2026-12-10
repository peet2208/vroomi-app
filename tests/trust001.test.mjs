// TRUST-001 — isolated feedback and admin route tests, no real network or customer data.
import {readFileSync} from 'node:fs';
import { evaluateWorker } from './worker-source-fixture.mjs';
async function runTrust001Tests(worker,html,serviceWorker,platform){
  const {URL,Response}=platform,results=[];
  const test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true});}catch(e){results.push({name,pass:false,error:String(e)})}};
  const origin='https://vroomi.app',other='https://other.example.test';
  const ADMIN={sub:'admin-sub',email:'admin@example.test',sessionKey:'key-admin',origin};
  const DRIVER={sub:'driver-sub',email:'driver@example.test',sessionKey:'key-driver',origin};
  const marker={message:'ข้อความลับ <img src=x onerror=alert(1)> NAME_TEST โทร 0999999999 email secret@example.test',contact:'CONTACT_PRIVATE',meta:{version:'VERSION_PRIVATE',vehicleType:'car',screen:'SCREEN_PRIVATE',inApp:true}};
  let dbFail=false,badId=false,badResult=false,telegramFail=false,revoked=false,nextId=0,adminReads=0,feedbackWrites=0,rows=[],alerts=[];
  const db={prepare(sql){return{bind(...args){return statement(sql,args)},...statement(sql,[])}}};
  function statement(sql,args){
    return{
      async run(){
        if(dbFail)throw Error('db offline');
        if(sql.startsWith('CREATE TABLE'))return {success:true};
        if(!sql.includes('INSERT INTO feedback'))throw Error('unexpected SQL');
        if(badResult)return{success:false,meta:{last_row_id:1}};
        const [category,message,contact,meta,key,sub,host,now,created_at,key2,sub2,host2,now2]=args;
        if(!sql.includes('owner_sub')||key!==key2||sub!==sub2||host!==host2||now!==now2)throw Error('unsafe owner link');
        const user_email=!revoked&&key===DRIVER.sessionKey&&sub===DRIVER.sub&&host===origin&&now>0?DRIVER.email:'';
        if(badId)return{success:true,meta:{last_row_id:0}};
        const id=++nextId;feedbackWrites++;rows.push({id,category,message,contact,meta,user_email,created_at});return{success:true,meta:{last_row_id:id}};
      },
      async first(){
        adminReads++;if(dbFail)throw Error('db offline');
        if(!sql.includes('WHERE id = ? AND EXISTS (SELECT 1 FROM auth_sessions'))throw Error('unsafe SQL');
        const [id,key,sub,host,now]=args;
        return !revoked&&key==='key-admin'&&sub===ADMIN.sub&&host===origin&&now>0?rows.find(r=>r.id===id)||null:null;
      },
      async all(){
        adminReads++;if(dbFail)throw Error('db offline');
        if(!sql.includes('WHERE id < ? AND EXISTS (SELECT 1 FROM auth_sessions')||!sql.includes('LIMIT 26'))throw Error('unsafe SQL');
        const [before,key,sub,host,now]=args;
        const found=!revoked&&key==='key-admin'&&sub===ADMIN.sub&&host===origin&&now>0?rows.filter(r=>r.id<before).sort((a,b)=>b.id-a.id).slice(0,26).map(({id,category,created_at})=>({id,category,created_at})):[];
        return{success:true,results:found};
      }
    };
  }
  const env={DB:db,GOOGLE_CLIENT_ID:'synthetic-client',GOOGLE_CLIENT_SECRET:'synthetic-google',SESSION_SECRET:'synthetic-session-independent-secret-12345',ADMIN_GOOGLE_SUBS:'admin-sub',TELEGRAM_BOT_TOKEN:'fake-token',TELEGRAM_CHAT_ID:'fake-chat'};
  const sender=async(url,options)=>{alerts.push({url,body:JSON.parse(options.body)});if(telegramFail)throw Error('telegram offline');return {ok:true}};
  const api=evaluateWorker(worker,{URL,Response,sender},';verifySession=async r=>r.session;fetchWithTimeout=sender;randomSecret=()=>"synthetic-nonce";return {router,notifyTelegramFeedback,feedbackAdminSubjects};');
  function req(path,opts={}){
    const method=opts.method||'POST',host=opts.host||origin;
    const headers={'content-type':opts.contentType||'application/json','x-vroomi-admin':opts.adminHeader===false?null:'feedback-v1','user-agent':'UA_PRIVATE','x-vroomi-owner':opts.owner||null,origin:opts.omitOrigin?null:opts.headerOrigin||host,'sec-fetch-site':opts.site||'same-origin'};
    return{url:host+path,method,session:opts.session||null,headers:{get:k=>headers[k.toLowerCase()]??null},text:async()=>opts.raw===undefined?JSON.stringify(opts.body||{}):opts.raw};
  }
  const call=(path,opts={},config=env,ctx={})=>api.router.fetch(req(path,opts),config,ctx);
  const post=(body,opts={},config=env,ctx={})=>call('/api/feedback',{body,...opts},config,ctx);
  const admin=(body,opts={},config=env)=>call('/api/admin/feedback',{body,session:ADMIN,...opts},config);
  const pii=['NAME_TEST','0999999999','secret@example.test','CONTACT_PRIVATE','VERSION_PRIVATE','SCREEN_PRIVATE','UA_PRIVATE','driver@example.test','<img','driver-sub'];
  await test('guest sends normal feedback without login',async()=>{const r=await post({...marker,category:'bug'}),d=await r.json();return r.status===200&&d.ok&&d.id===1&&rows[0].user_email===''&&rows[0].message===marker.message&&rows[0].contact===marker.contact});
  await test('signed-in feedback keeps full details only in D1',async()=>{const r=await post({...marker,category:'feature'},{session:DRIVER,owner:DRIVER.sub}),d=await r.json(),row=rows.find(x=>x.id===d.id);return r.status===200&&row.user_email===DRIVER.email&&JSON.parse(row.meta).ua==='UA_PRIVATE'&&row.message===marker.message});
  await test('Telegram strict field whitelist, exact three lines, no PII',()=>alerts.length===2&&alerts.every(a=>Object.keys(a.body).sort().join(',')==='chat_id,text'&&a.body.text.split('\n').length===3&&/^📣 Vroomi Feedback #\d+\nประเภท: .+\nเวลา: .+$/.test(a.body.text)&&!pii.some(p=>JSON.stringify(a.body).includes(p))));
  await test('unknown and prototype categories never become Telegram text',async()=>{for(const category of ['constructor','__proto__','toString','secret@example.test']){const r=await post({...marker,category});if(r.status!==200||rows.at(-1).category!=='other'||!alerts.at(-1).body.text.includes('ติชมทั่วไป')||pii.some(p=>alerts.at(-1).body.text.includes(p)))return false}return true});
  await test('mismatched account does not attach another email',async()=>{const r=await post({...marker,category:'other'},{session:DRIVER,owner:'different'});return r.status===200&&rows.at(-1).user_email===''});
  await test('old driver client without owner still sends feedback',async()=>{const r=await post({...marker,category:'bug'},{session:DRIVER});return r.status===200&&rows.at(-1).user_email===''});
  await test('invalid case id or timestamp cannot trigger Telegram',async()=>{const n=alerts.length;await api.notifyTelegramFeedback(env,'contact-private','bug',Date.now());await api.notifyTelegramFeedback(env,0,'bug',Date.now());await api.notifyTelegramFeedback(env,1,'bug',Infinity);return alerts.length===n});
  await test('direct notifier unknown category uses fixed label',async()=>{await api.notifyTelegramFeedback(env,7,'secret@example.test',Date.now());return alerts.at(-1).body.text.includes('ติชมทั่วไป')&&!alerts.at(-1).body.text.includes('secret@example.test')});
  await test('D1 missing never substitutes Telegram',async()=>{const n=alerts.length,r=await post(marker,{}, {...env,DB:null});return r.status===503&&alerts.length===n});
  await test('D1 exception never alerts or claims success',async()=>{const n=alerts.length;dbFail=true;try{const r=await post(marker);return r.status===503&&!(await r.json()).ok&&alerts.length===n}finally{dbFail=false}});
  await test('D1 failed result never sends alert',async()=>{const n=alerts.length;badResult=true;try{return (await post(marker)).status===503&&alerts.length===n}finally{badResult=false}});
  await test('D1 invalid case id never sends alert',async()=>{const n=alerts.length;badId=true;try{return (await post(marker)).status===503&&alerts.length===n}finally{badId=false}});
  await test('Telegram failure does not lose durable feedback',async()=>{telegramFail=true;const n=feedbackWrites;try{const r=await post(marker);return r.status===200&&(await r.json()).ok&&feedbackWrites===n+1}finally{telegramFail=false}});
  await test('D1-only mode still accepts feedback',async()=>{const n=alerts.length,r=await post(marker,{}, {...env,TELEGRAM_BOT_TOKEN:undefined});return r.status===200&&alerts.length===n});
  await test('waitUntil schedules alert without waiting to return case',async()=>{const pending=[],r=await post(marker,{},env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return r.status===200&&pending.length===1});
  await test('message validation and honeypot preserved',async()=>{const n=feedbackWrites,x=await post({message:'a'}),y=await post({message:'x'.repeat(1501)}),z=await post({...marker,website:'bot'});return x.status===400&&y.status===400&&z.status===200&&(await z.json()).id===0&&feedbackWrites===n});
  await test('invalid JSON, array, method and cross-origin rejected',async()=>{const n=feedbackWrites,x=await post({}, {raw:'{'}),y=await post([]),z=await post(marker,{method:'GET'}),q=await post(marker,{headerOrigin:other});return x.status===400&&y.status===400&&z.status===405&&q.status===403&&feedbackWrites===n});
  await test('admin allowlist absent fails closed',async()=>{const n=adminReads,r=await admin({action:'list'},{},{...env,ADMIN_GOOGLE_SUBS:''});return r.status===503&&adminReads===n});
  await test('guest and regular driver denied before any feedback query',async()=>{const n=adminReads,x=await admin({action:'list'},{session:null}),y=await admin({action:'detail',id:1},{session:DRIVER});return x.status===401&&y.status===403&&adminReads===n});
  await test('spoofed email cannot grant admin privileges',async()=>{const n=adminReads,r=await admin({action:'list'},{session:{...DRIVER,email:ADMIN.email},owner:ADMIN.sub});return r.status===403&&adminReads===n});
  await test('exact subject allowlist, no substring or wildcard grant',()=>{const x=api.feedbackAdminSubjects({ADMIN_GOOGLE_SUBS:' admin-sub , another-sub , * '});return x.has('admin-sub')&&x.has('another-sub')&&!x.has('admin')&&!x.has('driver-sub')});
  await test('admin API refuses GET, absent origin/header, cross-site, unapproved host and wrong content type',async()=>{const n=adminReads;for(const [opts,code] of [[{method:'GET'},405],[{omitOrigin:true},403],[{adminHeader:false},403],[{site:'cross-site'},403],[{headerOrigin:other},403],[{host:other},403],[{contentType:'text/plain'},403]])if((await admin({action:'list'},opts)).status!==code)return false;return adminReads===n});
  await test('admin list only exposes case metadata and no cache',async()=>{const r=await admin({action:'list'}),d=await r.json();return r.status===200&&d.items.length>0&&d.items.every(x=>Object.keys(x).sort().join(',')==='category,created_at,id')&&!pii.some(p=>JSON.stringify(d).includes(p))&&r.headers.get('Cache-Control').includes('no-store')&&r.headers.get('X-Content-Type-Options')==='nosniff'});
  await test('authorized admin detail returns full D1 fields',async()=>{const r=await admin({action:'detail',id:2}),d=await r.json();return r.status===200&&d.item.message===marker.message&&d.item.contact===marker.contact&&d.item.user_email===DRIVER.email&&JSON.parse(d.item.meta).ua==='UA_PRIVATE'&&r.headers.get('Cache-Control').includes('no-store')});
  await test('case/cursor injection and malformed action rejected without querying',async()=>{const n=adminReads;for(const b of [{action:'detail',id:'1 OR 1=1'},{action:'detail',id:-1},{action:'list',before:'1'},{action:'list',before:0},{action:'delete',id:1}])if((await admin(b)).status!==400)return false;return adminReads===n});
  await test('unknown case is 404; DB failure is generic 503',async()=>{const x=await admin({action:'detail',id:99999});dbFail=true;try{const y=await admin({action:'list'});return x.status===404&&y.status===503&&!(await y.json()).ok}finally{dbFail=false}});
  await test('revocation race returns no feedback data',async()=>{revoked=true;try{const x=await admin({action:'detail',id:2}),y=await admin({action:'list'});return x.status===404&&(await y.json()).items.length===0}finally{revoked=false}});
  await test('pagination has no duplicate cases',async()=>{for(let i=0;i<30;i++)await post({message:'synthetic record '+i},{},{...env,TELEGRAM_BOT_TOKEN:undefined});const x=await (await admin({action:'list'})).json(),y=await (await admin({action:'list',before:x.nextBefore})).json();return x.items.length===25&&y.items.length>0&&new Set([...x.items,...y.items].map(r=>r.id)).size===x.items.length+y.items.length});
  await test('admin shell is protected and has no PII or caching',async()=>{const x=await call('/admin/feedback',{method:'GET',session:ADMIN}),y=await call('/admin/feedback',{method:'GET',session:DRIVER}),z=await call('/admin/feedback',{method:'GET'}),page=await x.text();return x.status===200&&y.status===403&&z.status===401&&page.includes('Feedback Inbox')&&page.includes('detail.textContent')&&!page.includes('innerHTML')&&!pii.some(p=>page.includes(p))&&x.headers.get('Content-Security-Policy').includes("frame-ancestors 'none'")&&x.headers.get('Cache-Control').includes('no-store')});
  await test('admin generated script compiles and clears sensitive DOM on hide',async()=>{const r=await call('/admin/feedback',{method:'GET',session:ADMIN}),page=await r.text(),script=page.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];new Function(script);return script.includes("window.addEventListener('pagehide',clearAll)")&&script.includes("document.hidden")&&script.includes("controller.abort()")});
  await test('new service worker never intercepts admin or admin API',()=>{const handlers={};let called=0;const self={location:{origin},addEventListener:(k,fn)=>handlers[k]=fn};new Function('self','URL',serviceWorker)(self,URL);for(const [path,method] of [['/admin/feedback','GET'],['/api/admin/feedback','GET'],['/api/admin/feedback','POST']])handlers.fetch({request:{url:origin+path,method,headers:{has:()=>false},mode:'navigate'},respondWith:()=>called++,waitUntil:()=>called++});return called===0});
  if (!process.argv.includes('--backend-only')) await test('driver form unchanged controls and optional contact, no extra step',()=>html.includes('id="fb-form"')&&html.includes('id="fb-contact"')&&html.includes('id="btn-submit-feedback"')&&html.includes('id="fb-success-view"')&&html.includes('const feedbackOwner = currentCloudOwner()'));
  await test('admin case lookup opens exact case and clears detail on tab hide',async()=>{
    const page=await (await call('/admin/feedback',{method:'GET',session:ADMIN})).text(),script=page.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
    class Element {
      constructor(){this.children=[];this.events={};this.textContent='';this.value='';this.hidden=false;this.disabled=false;}
      get childElementCount(){return this.children.length}
      replaceChildren(){this.children=[];this.textContent=''}
      append(node){this.children.push(node)}
      addEventListener(k,f){this.events[k]=f}
      scrollIntoView(){}
    }
    const elements=new Map(),events={},windowEvents={};const get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)};
    const document={getElementById:get,createElement:()=>new Element(),hidden:false,addEventListener:(k,f)=>events[k]=f},window={addEventListener:(k,f)=>windowEvents[k]=f};
    const calls=[],fetch=async(url,opts)=>{const body=JSON.parse(opts.body);calls.push({url,body,headers:opts.headers});return{ok:true,json:async()=>body.action==='list'?{items:[{id:1,category:'bug',created_at:1}],nextBefore:null}:{item:rows.find(r=>r.id===body.id)}}};
    class AbortController{constructor(){this.signal={aborted:false}}abort(){this.signal.aborted=true}}
    const flush=async()=>{for(let i=0;i<16;i++)await Promise.resolve()};
    new Function('document','window','fetch','AbortController',script)(document,window,fetch,AbortController);await flush();
    if(get('cases').children.length!==1)return false;
    get('caseId').value='2';get('findCase').events.submit({preventDefault(){}});await flush();
    if(calls.at(-1).body.id!==2||calls.at(-1).headers['X-Vroomi-Admin']!=='feedback-v1'||get('detail').hidden||!get('detail').textContent.includes(marker.message))return false;
    document.hidden=true;events.visibilitychange();return get('detail').textContent===''&&get('detail').hidden&&get('cases').children.length===0&&get('caseId').value==='';
  });
  return results;
}
const results=await runTrust001Tests(readFileSync(new URL('../src/worker.js',import.meta.url),'utf8'),readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{URL,Response});
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
