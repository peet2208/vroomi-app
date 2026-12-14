// TRUST-005 synthetic retention and no-silent-history-loss tests.
import {readFileSync} from 'node:fs';
import { backendOnly } from './worker-source-fixture.mjs';
async function runTrust005Tests(worker,html,schema,policy,config){
  const results=[],test=async(name,fn)=>{try{if(await fn()!==true)throw Error('assertion failed');results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
  const start=worker.indexOf('// BEGIN TRUST005 RETENTION'),end=worker.indexOf('// END TRUST005 RETENTION');
  const api=new Function(worker.slice(start,end)+';return {runRetention,RETENTION_BATCH,RETENTION_DAY}')();
  const now=1800000000000,day=api.RETENTION_DAY,cutoff=now-365*day;
  function fixture(mode='apply'){
    const sessions=new Map([['old',now-1],['equal',now],['active',now+1]]);
    const feedback=new Map([[1,{created:cutoff-1,closed:cutoff,reviewed:now,hold:0}],[2,{created:cutoff-2,closed:cutoff-1,reviewed:now,hold:1}],[3,{created:cutoff-3}],[4,{created:cutoff-2,closed:cutoff+1,reviewed:now,hold:0}],[5,{created:cutoff+1,closed:cutoff,reviewed:now,hold:0}],[6,{created:cutoff-1,closed:cutoff,reviewed:now+1,hold:0}]]);
    const o={sessions,feedback,calls:[],fail:false,protectedData:{user_sync:[1,2,3],marketing_consent_events:[1],account_deletion_guard:[1]}};
    o.env={RETENTION_MODE:mode,RETENTION_APPROVED:'yes',RETENTION_HOLD:'off',DB:{prepare(sql){return{bind(...args){return{sql,args}}}},async batch(list){
      o.calls.push(list);if(o.fail)throw Error('D1 down');
      if(list.length!==2)throw Error('unexpected batch');
      const [a,b]=list;
      if(!a.sql.includes('auth_sessions')||!b.sql.includes('feedback_retention_review')||!b.sql.includes('r.hold=0')||!b.sql.includes('f.created_at<=r.closed_at'))throw Error('unsafe query');
      const sa=[...sessions].filter(([k,v])=>v<=a.args[0]).sort((x,y)=>x[1]-y[1]||x[0].localeCompare(y[0])).slice(0,a.args[1]);
      const fb=[...feedback].filter(([k,v])=>v.hold===0&&v.closed<=b.args[0]&&v.reviewed<=b.args[1]&&v.created<=v.closed).sort((x,y)=>x[1].closed-y[1].closed||x[0]-y[0]).slice(0,b.args[2]);
      if(a.sql.startsWith('SELECT COUNT')&&b.sql.startsWith('SELECT COUNT'))return [{success:true,results:[{n:sa.length}]},{success:true,results:[{n:fb.length}]}];
      if(!a.sql.startsWith('DELETE FROM auth_sessions')||!b.sql.startsWith('DELETE FROM feedback WHERE'))throw Error('unexpected delete');
      for(const [k] of sa)sessions.delete(k);for(const [k] of fb)feedback.delete(k);
      return [{success:true,meta:{changes:sa.length}},{success:true,meta:{changes:fb.length}}];
    }}};
    return o;
  }
  await test('disabled by default without DB access',async()=>{const r=await api.runRetention({},now);return r.mode==='disabled'});
  await test('explicit approval and hold off both mandatory',async()=>{const o=fixture();delete o.env.RETENTION_APPROVED;const a=await api.runRetention(o.env,now);o.env.RETENTION_APPROVED='yes';delete o.env.RETENTION_HOLD;const b=await api.runRetention(o.env,now);return a.mode==='disabled'&&b.mode==='disabled'&&o.calls.length===0});
  await test('global hold blocks even approved apply',async()=>{const o=fixture();o.env.RETENTION_HOLD='on';return (await api.runRetention(o.env,now)).mode==='disabled'&&o.calls.length===0});
  await test('unknown mode fails closed',async()=>{const o=fixture('true');return (await api.runRetention(o.env,now)).mode==='disabled'&&o.calls.length===0});
  await test('invalid clock rejects before DB',async()=>{const o=fixture();try{await api.runRetention(o.env,NaN);return false}catch{return o.calls.length===0}});
  await test('dry run counts only and changes nothing',async()=>{const o=fixture('dry-run'),r=await api.runRetention(o.env,now);return r.expiredSessions===2&&r.closedFeedback===1&&o.sessions.size===3&&o.feedback.size===6&&o.calls[0].every(x=>x.sql.startsWith('SELECT COUNT'))});
  await test('apply deletes expired sessions only including exact boundary',async()=>{const o=fixture(),r=await api.runRetention(o.env,now);return r.expiredSessions===2&&o.sessions.size===1&&o.sessions.has('active')});
  await test('feedback hold, open, too young, invalid and future review protected',async()=>{const o=fixture(),r=await api.runRetention(o.env,now);return r.closedFeedback===1&&!o.feedback.has(1)&&[2,3,4,5,6].every(k=>o.feedback.has(k))});
  await test('protected tables are never targeted and unchanged',async()=>{const o=fixture(),before=JSON.stringify(o.protectedData);await api.runRetention(o.env,now);return JSON.stringify(o.protectedData)===before&&o.calls.flat().every(x=>!/(user_sync|marketing_consent_events|account_deletion_guard)/.test(x.sql))});
  await test('bounded batches 100 per category, next run continues',async()=>{const o=fixture();o.sessions.clear();o.feedback.clear();for(let i=0;i<205;i++){o.sessions.set('s'+i,now-1);o.feedback.set(i,{created:cutoff-1,closed:cutoff,reviewed:now,hold:0})}const a=await api.runRetention(o.env,now),b=await api.runRetention(o.env,now),c=await api.runRetention(o.env,now);return [a,b,c].map(x=>x.expiredSessions).join(',')==='100,100,5'&&[a,b,c].map(x=>x.closedFeedback).join(',')==='100,100,5'});
  await test('idempotent cleanup rerun',async()=>{const o=fixture();await api.runRetention(o.env,now);const r=await api.runRetention(o.env,now);return r.expiredSessions===0&&r.closedFeedback===0});
  await test('DB failure surfaces failure',async()=>{const o=fixture();o.fail=true;try{await api.runRetention(o.env,now);return false}catch{return o.sessions.size===3&&o.feedback.size===6}});
  await test('schedule handler only, no cron or public retention route',()=>worker.includes('async scheduled(controller,env,ctx)')&&!worker.includes("url.pathname === '/api/retention'")&&!config.includes('[triggers]')&&!config.includes('RETENTION_MODE'));
  await test('schema review defaults to hold and cascades feedback only',()=>schema.includes('feedback_id INTEGER PRIMARY KEY REFERENCES feedback(id) ON DELETE CASCADE')&&schema.includes('hold INTEGER NOT NULL DEFAULT 1'));
  if (backendOnly) return results;
  const fn=html.slice(html.indexOf('      function pruneDeletedIds(map)'),html.indexOf('      function getFullSyncPayload()'));
  const prune=new Function(fn+';return pruneDeletedIds')();
  await test('valid tombstones older than 90 days survive',()=>{const x=prune({'1':1,'2':now,'3':0,'4':'invalid'});return x['1']===1&&x['2']===now&&!('3'in x)&&!('4'in x)});
  await test('tombstone copy is independent and keeps numeric-string dates',()=>{const a={'12':'12345'},b=prune(a);return b['12']===12345&&a['12']==='12345'&&a!==b});
  await test('no silent 2000-item cap in log write or merge, with an explicit import size error',()=>!html.includes('logs = logs.slice(0, 2000)')&&!html.includes('.slice(0, 2000);')&&html.includes("byteLength > 1_850_000) throw Error('existing_history_limit')"));
  await test('notice explicitly describes no automatic history age/count deletion',()=>policy.includes('ประวัติรายรับรายจ่ายไม่มีกำหนดลบอัตโนมัติตามอายุหรือจำนวนรายการ')&&policy.includes('365 วันหลังปิดเรื่อง'));
  return results;
}
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const results=await runTrust005Tests(read('../src/worker.js'),read('../public/index.html'),read('../schema.sql'),backendOnly ? '' : read('../public/privacy.html'),read('../wrangler.toml'));
for(const r of results)console.log((r.pass?'PASS ':'FAIL ')+r.name+(r.error?' — '+r.error:''));
console.log(results.filter(r=>r.pass).length+'/'+results.length+' passed');
if(results.some(r=>!r.pass))process.exitCode=1;
