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
