import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifeStore } from '../public/vroomi-life.js';
import { previewHTML } from '../scripts/life-preview.mjs';
import { readFile } from 'node:fs/promises';

function fixture() {
  let current = 'guest';
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null,
    setItem: (k,v) => map.set(k,v),
    removeItem: k => map.delete(k)
  };
  const open = scope => {
    current = scope;
    return lifeStore({scope, active:()=>current === scope, storage, locks:{request:async (_,fn)=>fn()}});
  };
  return {map,storage,open};
}
test('OFF returns original page byte for byte and ON pins the local module', async () => {
  assert.equal(await previewHTML(), await readFile(new URL('../public/index.html',import.meta.url),'utf8'));
  assert.match(await previewHTML(true), /module\.integrity = 'sha256-/);
});
test('separate guest, accounts and account generations, reject stale writes and cross restore', async () => {
  const {open, map} = fixture();
  const guest = open('guest');
  assert.equal(guest.read().revision, null);
  assert.equal(map.size,0);
  await guest.write(null, d=>d);
  const raw = guest.backup();
  const a = open('account:A');
  assert.throws(guest.read);
  await assert.rejects(guest.write(null,d=>d));
  await assert.rejects(a.restore(raw));
  await a.write(null,d=>d);
  for (const scope of ['account:B','account:A:generation:'+'x'.repeat(43),'legacy']) {
    assert.equal(open(scope).read().revision,null);
  }
  assert.equal(open('guest').backup(),raw);
});
test('storage errors, damaged JSON, incompatible versions and stale revisions never overwrite', async () => {
  const {open, storage, map} = fixture();
  const s = open('guest');
  await s.write(null,d=>d);
  const raw = s.backup();
  await assert.rejects(s.write(null,d=>d));
  await assert.rejects(s.restore(raw));
  storage.setItem = () => { throw Error('QuotaExceededError'); };
  await assert.rejects(s.write(s.read().revision,d=>d));
  assert.equal(s.backup(),raw);
  for (const bad of ['{','', '[]', raw.replace('"version":1','"version":2')]) {
    map.set(s.key,bad);
    assert.throws(s.read);
    await assert.rejects(s.write(null,d=>d));
    assert.equal(map.get(s.key),bad);
  }
  storage.getItem = () => { throw Error('denied'); };
  assert.throws(s.read);
});
test('Life clear and restore leave Driver intact',async()=>{
  const {open,map} = fixture();
  map.set('vroomi_logs_v1','driver');
  const s=open('guest');
  const revision=(await s.write(null,d=>d)).revision;
  const raw=s.backup();
  await s.clear(revision);
  assert.deepEqual([...map.keys()],['vroomi_logs_v1']);
  assert.notEqual((await s.restore(raw)).revision,revision);
  assert.equal(map.get('vroomi_logs_v1'),'driver');
});

import { monthly, bangkok, dueDate, entry, payBill, saveBill, satang } from '../public/vroomi-life.js';
const bill={name:'บ้าน',amount:1400000,start:'2023-12',day:31,active:true};
test('Bangkok boundaries, New Year, leap day, 29/30/31 clamped',()=>{
  assert.equal(bangkok(Date.parse('2023-12-31T16:59:59Z')),'2023-12-31');
  assert.equal(bangkok(Date.parse('2023-12-31T17:00:00Z')),'2024-01-01');
  for(const day of [29,30,31]) {
    assert.equal(dueDate('2024-02',day),'2024-02-29');
    assert.equal(dueDate('2023-02',day),'2023-02-28');
  }
  assert.equal(dueDate('2024-04',31),'2024-04-30');
});
test('payments unique per bill month, cash on actual date, edits and cancellation preserve history',async()=>{
  const {open}=fixture(), s=open('guest');
  let data=await s.write(null,d=>saveBill(d,bill));
  const id=data.bills[0].id;
  const pay=d=>payBill(d,id,'2023-12','2024-01-02',1250000);
  data=await s.write(data.revision,pay);
  const payment=data.entries[0];
  data=await s.write(data.revision,pay);
  assert.deepEqual(data.entries,[payment]);
  await assert.rejects(s.write(data.revision,d=>{d.entries.push({...d.entries[0],id:crypto.randomUUID()});return d;}));
  data=await s.write(data.revision,d=>saveBill(d,{...bill,start:'2024-01',amount:1500000},d.bills[0]));
  assert.equal(monthly(data,'2023-12').expenses,0);
  assert.equal(monthly(data,'2023-12').pending,0);
  assert.equal(monthly(data,'2023-12').bills[0].paid.amount,1250000);
  assert.equal(monthly(data,'2024-01').balance,-1250000);
  assert.equal(monthly(data,'2024-01').pending,1500000);
  const raw=s.backup();
  await s.clear(data.revision);
  data=await s.restore(raw);
  assert.equal(monthly(data,'2024-01').expenses,1250000);
  data=await s.write(data.revision,d=>{d.entries=[];return d;});
  assert.equal(monthly(data,'2023-12').pending,1400000);
  assert.equal(monthly(data,'2024-01').expenses,0);
  data=await s.write(data.revision,d=>saveBill(d,{...bill,active:false,start:'2024-02'},d.bills[0]));
  assert.equal(monthly(data,'2024-02').pending,0);
  assert.equal(monthly(data,'2024-01').pending,1500000);
});
test('cash only, salary confirmation replaces forecast, never add driver profit or unpaid bills',async()=>{
  const s=fixture().open('guest');
  const make=(kind,amount)=>entry({name:'Test',date:'2024-02-29',kind,amount});
  const data=await s.write(null,d=>{
    d.entries=[make('expected',1800000),make('income',100),make('transfer',200000),
      {...make('expense',201000),category:'อื่น ๆ'}];
    return saveBill(d,bill);
  });
  assert.equal(monthly(data,'2024-02').balance,-200900);
  assert.equal(data.entries.find(r=>r.kind==='transfer').amount,200000);
  const next=await s.write(data.revision,d=>{d.entries[0].kind='salary';return d;});
  assert.equal(monthly(next,'2024-02').balance,1599100);
  assert.equal(monthly(next,'2024-02').expected,0);
  for(const change of [r=>r.amount=-1,r=>r.date='2023-02-29',r=>r.extra=1,r=>r.kind='__proto__']) {
    await assert.rejects(s.write(next.revision,d=>{change(d.entries[0]);return d;}));
  }
  await assert.rejects(s.write(next.revision,d=>{d.entries.push(d.entries[0]);return d;}));
  assert.equal(satang('1.05'),105);
});

import {statement,setOpening,reconcile,driverNet,budgets} from '../public/vroomi-life.js';
test('whole-month golden amounts use cash received, ignore legacy transfer and divide by actual calendar days',()=>{
  const today='2024-02-18', data={entries:[],bills:[]};
  const args={today,lifeGoal:{home:14000,family:8000,saving:5000},days:[{isoDate:today,netProfit:2000}]};
  const add=(kind,amount)=>data.entries.push(entry({kind,name:'Test',date:today,amount}));
  add('salary',1800000);
  add('transfer',200000);
  const report=()=>statement(data,args).cash;
  assert.equal(report().available,2000000);
  assert.equal(report().reserves,1900000);
  assert.equal(report().remaining,12);
  assert.equal(report().daily,83);
  add('expense',800000);
  assert.equal(report().shortfall,700000);
  add('income',699999);
  assert.equal(report().shortfall,1);
  add('income',1);
  assert.equal(report().shortfall,0);
  assert.equal(report().daily,0);
  assert.equal(statement(data,{...args,month:'2024-01'}).cash,null);
});
test('reject malformed money, unsafe sums, negative budgets and impossible day counts',()=>{
  for (const value of [-1,NaN,Infinity,'','1e5','12,34','1.234','0x10','1000000000']) assert.throws(()=>satang(value));
  for (const value of [-1,NaN,Infinity,1.5,32]) assert.throws(()=>dueDate('2024-02',value));
  for (const value of [-1,NaN,Infinity,Number.MAX_SAFE_INTEGER]) assert.throws(()=>budgets({home:value}));
  const data={entries:[],bills:[]};
  assert.throws(()=>setOpening(data,'2024-02-01',1.5));
  setOpening(data,'2024-02-01',Number.MAX_SAFE_INTEGER);
  assert.throws(()=>statement(data,{days:[{isoDate:'2024-02-01',netProfit:1}]}));
  assert.throws(()=>driverNet([{isoDate:'2024-02-01',netProfit:NaN}]));
  assert.throws(()=>reconcile(data,{},Infinity));
});
