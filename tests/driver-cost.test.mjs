import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mergeSyncPayload,readSyncInput} from '../src/sync-merge.js';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function section(start,end){
  const i=html.indexOf('function '+start+'('),j=html.indexOf('function '+end+'(',i+1);
  assert.ok(i>0 && j>i);
  return html.slice(i,j);
}
const {analyzeFuelLogs,fuelOdoConflict}=new Function(
  section('isBackupDate','isBackupId')+section('compareFuelDates','updateFlFormPreview')+`
  const config={fuelId:'g95'},localCalendarToday=()=>new Date(2026,11,12),todayISO=()=>'2026-12-12',
    isDualFuelActive=()=>false,getFuelFamilySafe=()=>'oil',getFuelMeta=()=>({unit:'ลิตร'});
  return {analyzeFuelLogs,fuelOdoConflict};`)();
const fill=(id,odo,liters,fullTank=true)=>({id,isoDate:'2026-12-0'+id,odo,liters,fullTank,baht:liters*30,fuelId:'g95',fuelKind:'main'});
const a=fill(1,10000,50),b=fill(2,10100,10,false),c=fill(3,10300,20);
const stats=rows=>analyzeFuelLogs('main',false,rows);
test('FUEL-A06 A07 A08 A09 A10 A17 A18 chronology, both neighbours, gaps and incomplete inputs',()=>{
  assert.equal(stats([b,c,a]).avgKml,10);
  for(const odo of [9900,10400]) assert.ok(fuelOdoConflict([a,c],{...b,odo}));
  for(const patch of [{liters:0},{liters:-1},{liters:NaN},{odo:0},{odo:Infinity},{odo:10400},{odo:9999},{fullTank:null},{isoDate:a.isoDate}]){
    assert.equal(stats([c,a,{...b,...patch}]).avgKml,0,JSON.stringify(patch));
  }
});
const merge=(stored,payload)=>mergeSyncPayload(stored,readSyncInput({
  accountId:'fixture',syncVersion:2,baseUpdatedAt:1,edits:[],payload
},10000),10000).payload;
test('FUEL-A14 real merge handles delayed edit, delete-wins, restore and stale tombstone',()=>{
  const stale={fuelLogs:[{...a,updatedAt:12}]};
  const edited={fuelLogs:[{...a,baht:950,updatedAt:15}]};
  const fresh=merge(merge(stale,edited),stale);
  assert.deepEqual(fresh.fuelLogs,edited.fuelLogs);
  const deletion={deletedIds:{fuel_1:15},fuelLogs:[]};
  const gone=merge(merge(fresh,deletion),edited);
  assert.deepEqual(gone.fuelLogs,[]);
  const undo={restoredIds:{fuel_1:15},fuelLogs:[{...a,updatedAt:16}]};
  assert.deepEqual(merge(merge(merge(gone,undo),undo),deletion).fuelLogs,undo.fuelLogs);
});

const {validLpgReference,validLpgPrice}=new Function(
  section('isBackupDate','isBackupId')+section('validLpgPrice','stationQuote')+'return {validLpgReference,validLpgPrice}')();
test('ENERGY-B08 B10 B11 B16 B17 reject bad currencies, dates and non-station quotes',()=>{
  const q={provider:'EPPO',area:'Bangkok',date:'2026-12-12',price:15.83,product:'automotive-lpg',unit:'THB/L'};
  assert.ok(validLpgReference(q,q.date));
  for(const patch of [{area:'unknown'},{date:'2026-02-29'},{date:'2026-12-13'},{unit:'THB/kg'},
    {unit:'THB/tank'},{product:'cooking-gas'},{provider:'manual'},{provider:undefined},{price:30},{price:'30.00'},{price:0},{date:undefined}]){
    assert.equal(validLpgReference({...q,...patch},q.date),false);
  }
  for(const price of [-1,0,0.001,NaN,Infinity,null,'14.5',true]) assert.equal(validLpgPrice(price),false);
});

test('ENERGY-B06 unverified 30.00 is never a reference, even with plausible metadata',()=>{
  const quote={provider:'EPPO',area:'Bangkok',date:'2026-12-12',product:'automotive-lpg',unit:'THB/L',price:30};
  assert.equal(validLpgReference(quote,'2026-12-13'),false);
  assert.equal(validLpgPrice(30),true); // manual station entry remains independent
  assert.equal(validLpgReference({...quote,price:14.99},'2026-12-13'),true);
});

const {wearPlan,reverseWear}=new Function(
  section('isBackupDate','validBackup')+section('isQuickExpenseRec','escapeHtml')+
  section('aggregateByDay','setEntryKind').split('// ===')[0]+section('wearPlan','wearInputs')+
  'const dailyFixed={},dailyTax={};return {wearPlan,reverseWear}')();
const costs=[
  {id:1,isoDate:'2026-12-01',km:100,wearRate:3,wearCost:300,cashFlow:900,net:600,updatedAt:5},
  {id:2,isoDate:'2026-11-30',km:200,wearRate:1,wearCost:200,cashFlow:-300,net:-500,updatedAt:8}
];
test('DEPR-C06 C08 C09 C16 C17 C18 C28 C29 C31 C32 real snapshots, negative cash, empty, legacy',()=>{
  const all=wearPlan(costs,'all',0.5,'2026-12-01');
  assert.deepEqual([all.before,all.after,all.newProfit-all.oldProfit],[500,150,350]);
  assert.equal(all.next[1].net,-400);
  const op={...all,id:'sample',time:123};
  const restored=reverseWear(all.next,op,{});
  for (const [i,r] of restored.entries()) {
    const {depreciationUpdatedAt,...rest}=r;
    assert.ok(depreciationUpdatedAt>all.next[i].depreciationUpdatedAt);
    assert.deepEqual(rest,costs[i]);
  }
  assert.equal(reverseWear(all.next.slice(1),op,{}),null);
  assert.equal(reverseWear(all.next,op,{1:99}),null);
  assert.equal(reverseWear([{...all.next[0],updatedAt:90,payout:33},all.next[1]],op,{}),null);
  assert.equal(wearPlan(costs,'month',0,'2026-12-01').after,0);
  assert.equal(wearPlan(costs,'month',0,'2026-12-01').rows.length,1);
  assert.equal(wearPlan([],'all',3,'2026-12-01').newProfit,0);
  assert.equal(wearPlan([{...costs[0],wearRate:undefined}],'all',2,'2026-12-01').skipped,1);
});
const original={...costs[0],payout:1000,tip:0,tipItems:[],energyCost:100};
const corrected={...original,depreciationUpdatedAt:40,wearCost:50,wearRate:.5,net:850};
const income={...original,updatedAt:30,payout:1200,cashFlow:1100,net:800};
const joined={...income,depreciationUpdatedAt:40,wearCost:50,wearRate:.5,net:1050};
const combine=(a,b)=>merge({logs:[a]},{logs:[b]}).logs;
test('DEPR-C21 C22 C23 two devices: both delivery orders, repeated stale replay, same ID',()=>{
  for(const [left,right] of [[corrected,income],[income,corrected]]){
    assert.deepEqual(combine(left,right),[joined]);
    for(const stale of [original,corrected,income,joined]) assert.deepEqual(combine(joined,stale),[joined]);
  }
  const oldClient=readSyncInput({logs:[income]},10000);
  assert.deepEqual(mergeSyncPayload({logs:[corrected]},oldClient,10000).payload.logs,[joined]);
});
test('DEPR-C21 equal revision convergence, later zero correction and changed distance use winning cashFlow',()=>{
  const zero={...corrected,wearRate:0,wearCost:0,net:900};
  assert.deepEqual(combine(zero,corrected),combine(corrected,zero));
  assert.deepEqual(combine(joined,{...zero,depreciationUpdatedAt:41}),[{...joined,depreciationUpdatedAt:41,wearRate:0,wearCost:0,net:1100}]);
  const longer={...income,km:150,wearCost:450,net:650,updatedAt:60};
  assert.deepEqual(combine(corrected,longer),[{...longer,wearRate:.5,wearCost:75,net:1025,depreciationUpdatedAt:40}]);
  assert.deepEqual(combine(corrected,longer),combine(longer,corrected));
});
test('DEPR-C18 C22 deletion wins ties and only explicit restore admits a newer record',()=>{
  const gone=merge({logs:[joined]},{deletedIds:{1:30},logs:[]});
  assert.deepEqual(merge(gone,{logs:[corrected]}).logs,[]);
  const restored={...joined,updatedAt:31};
  const back=merge(gone,{restoredIds:{1:30},logs:[restored]});
  assert.deepEqual(merge(back,{logs:[{...corrected,depreciationUpdatedAt:50}]}).logs,[restored]);
});
test('DEPR-C22 malformed field clocks, expense overrides and invalid rates are rejected',()=>{
  for(const patch of [{depreciationUpdatedAt:-1},{depreciationUpdatedAt:99999999},{depreciationUpdatedAt:'40'},
    {wearRate:-2},{wearCost:-1},{entryType:'expense'},{cashFlow:null}]){
    assert.throws(()=>combine(original,{...corrected,...patch}),/invalid_payload/);
  }
});
test('DEPR-C21 Worker and offline app use the same isolated field resolver',()=>{
  const source=readFileSync(new URL('../src/sync-merge.js',import.meta.url),'utf8');
  const resolver=text=>text.split('// BEGIN WEAR FIELD MERGE')[1].split('// END WEAR FIELD MERGE')[0].trim().replace(/^\s+/gm,'');
  assert.ok(resolver(source).includes('function mergeDepreciation'));
  assert.equal(resolver(source),resolver(html));
});
