import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mergeSyncPayload,readSyncInput} from '../src/sync-merge.js';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const math=html.split('// BEGIN CARE MATH')[1].split('// END CARE MATH')[0];
const {careRate,careDeadline,careBudget}=new Function('isQuickExpenseRec','isBackupDate',
  math+';return {careRate,careDeadline,careBudget}')(
    r=>r.entryType==='expense',d=>Number.isFinite(Date.parse(d)));
const today='2026-12-21';
const rows=[8,10,12,13,15,18,21].map(d=>({km:100,isoDate:'2026-12-'+String(d).padStart(2,'0')}));
test('Seven driving days over fourteen calendar days, excluding expenses, future and old data',()=>{
  const mixed=[...rows,{isoDate:today,entryType:'expense',km:999},{isoDate:'2026-11-21',km:999},{isoDate:'2026-12-22',km:999}];
  assert.deepEqual(careRate(mixed,[],today),{distance:700,rate:50});
  assert.equal(careRate([...rows.slice(1),rows[1]],[],today).rate,undefined);
  assert.equal(careRate([...rows.slice(1),{isoDate:'2026-12-11',km:100}],[],today).rate,undefined);
});
test('Confirmed meter delta takes precedence when reliable, backwards pairs ignored',()=>{
  const meters=[{date:today,km:1140},{date:'2026-12-07',km:1000}];
  assert.equal(careRate(rows,meters,today).rate,10);
  meters[0].km=900;
  assert.equal(careRate(rows,meters,today).rate,50);
});
test('Earlier deadline, no invented mileage date, overdue and exact boundary',()=>{
  assert.equal(careDeadline(250,10,100),3);
  assert.equal(careDeadline(250,2,100),2);
  assert.equal(careDeadline(0,100),0);
  assert.equal(careDeadline(250,Infinity),Infinity);
  assert.equal(careDeadline(250,-2),-2);
});
test('Satang balance once, immediate and peak gap, unknown vs zero, horizons',()=>{
  const due=[{due:60,budget:500},{due:1,budget:100},{due:90,budget:500},{due:0,budget:200},
    {due:30,budget:0},{due:4,budget:null},{due:Infinity,budget:700}];
  assert.deepEqual(careBudget(due,30,12050),{total:300,unknown:1,pending:1,daily:100,now:79.5,gap:179.5});
  assert.equal(careBudget(due,60,12050).total,800);
  assert.equal(careBudget(due,90,12050).total,1300);
  assert.equal(careBudget(due,90,200000).daily,0);
  assert.equal(careBudget([{due:10,budget:100},{due:12,budget:200}],30,0).daily,25);
});
test('Stale edit after history deletion cannot resurrect the item',()=>{
  const now=Date.now(), key='sc_hist_1',old={name:'ยาง',vehicle:'first',km:1000};
  const request=(a,b)=>readSyncInput({syncVersion:2,baseUpdatedAt:1,accountId:'A',
    payload:{logs:[],carCare:{[key]:b}},edits:[{path:['carCare',key],from:{present:true,value:a},to:{present:true,value:b}}]},now);
  const first=mergeSyncPayload({logs:[],carCare:{[key]:old}},request(old,{deleted:true}),now);
  const second=mergeSyncPayload(first.payload,request(old,{...old,km:1010}),now);
  assert.equal(second.conflicts.length,1);
  assert.deepEqual(second.payload.carCare[key],{deleted:true});
});
