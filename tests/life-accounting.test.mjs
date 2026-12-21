import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {statement,entry,bangkok,budgets,setOpening,reconcile,lifeStore} from '../public/vroomi-life.js';

const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
function section(start,stop) {
  const i=html.indexOf(start),j=html.indexOf(stop,i);
  assert.ok(i>=0 && j>i);
  return html.slice(i,j);
}
// Exercise the application's actual functions without copying the driver's formulas.
const core=new Function('dailyFixed','dailyTax',
  section('function bangkokNow(instant','function todayISO()')+
  section('function isQuickExpenseRec(r)','function escapeHtml')+
  section('function aggregateByDay(list)','// 6. Platform Chips')+
  section('// BEGIN SMART SHIFT CORE','// END SMART SHIFT CORE')+
  ';return {aggregateByDay,advanceShift}');
const today='2024-02-20',month='2024-02';
const driver=core({[today]:100},{[today]:20});
const shift={isoDate:today,payout:1500,cashFlow:1100,wearCost:80,energyCost:300,extra:100};
const days=driver.aggregateByDay([shift]);
const row=(kind,amount,date=today,category='')=>entry({kind,amount,date,category,name:'fixture'});
const book=(...entries)=>({entries,bills:[]});
const view=(data,options={})=>statement(data,{today,...options});
const cash=(data,options)=>view(data,options).cash;

test('A01 • gross 1500, only canonical 900 crosses the bridge',()=>{
  assert.equal(days[today].payout,1500);
  assert.equal(view(book(),{days}).profit,90000);
  assert.equal(cash(book(),{days}).available,90000);
});
test('A02 • no second vehicle deduction or legacy transfer',()=>{
  const d=book(row('transfer',50000));
  assert.equal(cash(d,{days}).available,90000);
  assert.equal(view(d,{days}).expenses,0);
  assert.equal(d.entries[0].amount,50000);
});
test('A03 • repeat reads and restore keep the source unique',async()=>{
  let raw=null;
  const storage={getItem:()=>raw,setItem:(_,v)=>raw=v};
  const s=lifeStore({scope:'guest',active:()=>true,storage,locks:{request:(_,fn)=>Promise.resolve().then(fn)}});
  await s.write(null,d=>({...d,entries:[row('transfer',90000)]}));
  const saved=s.backup();
  raw=null;
  await s.restore(saved);
  await assert.rejects(s.restore(saved));
  for(let i=0;i<3;i++) assert.equal(cash(s.read(),{days}).available,90000);
  assert.deepEqual(s.read().entries,JSON.parse(saved).entries);
});
test('A04 • editing/deleting a driver row recomputes once',()=>{
  const d=book(), logs=[{...shift}];
  const read=()=>cash(d,{days:driver.aggregateByDay(logs)}).available;
  assert.equal(read(),90000);
  logs[0].cashFlow+=100;
  assert.equal(read(),100000);
  logs.pop();
  assert.equal(read(),0);
  assert.deepEqual(d,book());
});
test('A05 • negative profit keeps its sign',()=>{
  const c=cash(book(),{days:driver.aggregateByDay([{...shift,cashFlow:-30}])});
  assert.equal(c.available,-23000);
  assert.equal(c.shortfall,23000);
});
test('A14 • forecasts, future pay and future net cannot fund today',()=>{
  const d=book(row('expected',2000000),row('salary',2000000,'2024-02-21'));
  assert.equal(cash(d,{days:[{isoDate:'2024-02-21',netProfit:123}]}).available,0);
  assert.equal(view(d).expected,2000000);
});
test('A15 • zero allowance exposes full shortfall',()=>{
  const c=cash(book(row('expense',1200,today,'อื่น ๆ')),{lifeGoal:{home:500}});
  assert.deepEqual([c.raw,c.spendable,c.daily,c.shortfall],[-51200,0,0,51200]);
});
test('A16 • Bangkok midnight, leap day, last day, no historical spendable',()=>{
  assert.equal(bangkok(Date.parse('2024-02-29T16:59:59.999Z')),'2024-02-29');
  assert.equal(bangkok(Date.parse('2024-02-29T17:00:00Z')),'2024-03-01');
  const d=book(row('salary',9999));
  assert.equal(cash(d).remaining,10);
  assert.equal(cash(d).daily,9);
  assert.equal(cash(d,{today:'2024-02-29'}).daily,99);
  assert.equal(cash(d,{month:'2024-01'}),null);
  assert.equal(cash(d,{month:'2024-03'}),null);
});
test('A17 • actual Smart Shift opening day survives midnight',()=>{
  const start=driver.advanceShift({status:'idle'},'start',Date.parse('2024-02-29T16:30Z'),10,true,'shift');
  const end=driver.advanceShift(start,'close',Date.parse('2024-02-29T18:00Z'),50);
  const days=driver.aggregateByDay([{...shift,isoDate:end.isoDate}]);
  const opts={days,today:'2024-03-01'};
  assert.equal(view(book(),opts).profit,0);
  assert.equal(view(book(),{...opts,month}).profit,102000);
});
test('A18 • missing or all zero is unconfigured, individual zero is preserved',()=>{
  for(const goal of [undefined,null,{}, {home:0,family:0,saving:0,utilities:0}]) assert.equal(budgets(goal),null);
  const goal=Object.freeze({home:0,family:50,utilities:0,saving:1.25,days:20});
  assert.deepEqual(budgets(goal),{home:0,family:5000,utilities:0,saving:125});
  assert.equal(budgets({home:100}).family,undefined);
});
test('A19 • opening before the first posting of the day, correction upserts without income',()=>{
  const d=book(row('salary',50000,'2024-02-18'),row('salary',4000));
  const net={...days,old:{isoDate:'2024-02-19',netProfit:750}};
  setOpening(d,today,30000,today);
  assert.equal(cash(d,{days:net}).available,124000);
  for (const value of [110000,110000,105000]) reconcile(d,net,value,today);
  assert.equal(cash(d,{days:net}).available,105000);
  assert.equal(d.entries.filter(e=>e.kind==='adjust').length,1);
  assert.equal(view(d,{days:net}).adjustments,-19000);
  assert.equal(view(d,{days:net}).salary,54000);
  assert.equal(view(d,{days:net}).expenses,0);
});
test('A20 • default estimate, verified only while the reconciled amount still matches today',()=>{
  const d=book();
  const read=()=>cash(d,{days});
  assert.equal(read().label,'เงินเหลือใช้โดยประมาณ');
  reconcile(d,days,80000,today);
  assert.equal(read().label,'เงินสดคงเหลือที่ใช้ได้จริง');
  assert.equal(cash(d,{days,today:'2024-02-21'}).verified,false);
  d.entries.push(row('income',10));
  assert.equal(read().verified,false);
});

import {saveBill,payBill,unpayBill,deleteBill,post,removeEntry,categories} from '../public/vroomi-life.js';
const [home,food,utilities,credit,holiday,other]=categories;
function bill(d,category=credit,amount=10000,start=month,once=true) {
  saveBill(d,{name:'bill',active:true,category,amount,start,day:25,once});
  return d.bills.at(-1).id;
}
test('A06 • unpaid bills reserve cash without a transaction',()=>{
  const d=book();
  bill(d);
  assert.equal(view(d).bills[0].status,'รอจ่าย');
  assert.equal(view(d).expenses,0);
  assert.equal(cash(d).bills,10000);
  assert.equal(cash(d).available,0);
  assert.deepEqual(d.entries,[]);
});
test('A07 • one payment on actual date, one stable ID after edits',()=>{
  const d=book(), id=bill(d);
  payBill(d,id,month,today,9900);
  const original=d.entries[0].id;
  assert.equal(view(d).bills[0].status,'จ่ายแล้ว');
  assert.equal(cash(d).bills,0);
  assert.equal(cash(d).available,-9900);
  payBill(d,id,month,'2024-02-16',8000,true);
  assert.equal(d.entries.length,1);
  assert.deepEqual([d.entries[0].id,d.entries[0].bill,d.entries[0].date],[original,id,'2024-02-16']);
  assert.equal(view(d).expenses,8000);
});
test('A08 • retries, competing revisions, reload and late replay after an edit',async()=>{
  let raw;
  const open=()=>lifeStore({scope:'guest',active:()=>true,storage:{getItem:()=>raw??null,setItem:(_,v)=>raw=v},
    locks:{request:(_,fn)=>Promise.resolve().then(fn)}});
  const s=open();
  let id;
  const orig=await s.write(null,d=>{id=bill(d);return d});
  const pay=d=>payBill(d,id,month,today,10000);
  const a=await s.write(orig.revision,pay);
  await assert.rejects(s.write(orig.revision,pay));
  const b=await open().write(a.revision,d=>payBill(d,id,month,today,9700,true));
  await open().write(b.revision,pay);
  assert.deepEqual(open().read().entries,b.entries);
  assert.equal(cash(open().read()).available,-9700);
});
test('A09 • cancel and delete require consent and reconcile exactly the linked payments',()=>{
  const d=book(row('income',30000)), id=bill(d);
  payBill(d,id,month,today,10000);
  assert.throws(()=>unpayBill(d,id,month));
  assert.throws(()=>deleteBill(d,id));
  assert.throws(()=>removeEntry(d,d.entries[1].id));
  unpayBill(d,id,month,true);
  unpayBill(d,id,month,true);
  assert.equal(cash(d).available,30000);
  assert.equal(cash(d).bills,10000);
  payBill(d,id,month,today,10000);
  deleteBill(d,id,true);
  assert.equal(d.entries.length,1);
  assert.equal(cash(d).raw,30000);
});
test('A10 • max of matching obligations, no food double reserve, proper refunds',()=>{
  const d=book(row('expense',30000,today,home),row('expense',40000,today,holiday));
  const opts={lifeGoal:{home:1000,utilities:500,family:800,saving:0}};
  const id=bill(d,home,80000);
  bill(d,utilities,30000);
  bill(d,food,2000);
  assert.equal(cash(d,opts).bills,132000);
  payBill(d,id,month,today,80000);
  assert.equal(cash(d,opts).bills,52000);
  assert.equal(view(d,opts).progress[0].over,true);
  d.entries.push(row('refund',20000,today,home));
  assert.equal(cash(d,opts).bills,62000);
  assert.equal(view(d,opts).progress[0].actual,90000);
  assert.equal(view(d,opts).progress.length,4);
});
test('A11 • deposits release matching savings reserve without consumption',()=>{
  const d=book(row('salary',500000)),opts={lifeGoal:{saving:3000}};
  const initial=cash(d,opts);
  post(d,row('deposit',100000));
  const c=cash(d,opts);
  assert.deepEqual([c.available,c.saving,c.raw],[400000,200000,initial.raw]);
  assert.equal(view(d,opts).expenses,0);
  assert.equal(view(d,opts).progress[3].actual,100000);
});
test('A12 • withdrawals restore cash and reduce savings progress, never income',()=>{
  const d=book(row('deposit',300000)),opts={lifeGoal:{saving:2500}};
  assert.equal(cash(d,opts).saving,0);
  post(d,row('withdraw',100000));
  assert.equal(view(d,opts).savings,200000);
  assert.equal(cash(d,opts).available,-200000);
  assert.equal(cash(d,opts).saving,50000);
  assert.equal(view(d,opts).income,0);
});
test('A13 • cash-basis card memo and linked installment count exactly once',()=>{
  const d=book();
  post(d,row('card',80000));
  assert.equal(view(d).expenses,0);
  assert.throws(()=>post(d,row('expense',80000,today,credit)));
  const id=bill(d,credit,80000);
  assert.equal(cash(d).raw,-80000);
  payBill(d,id,month,today,80000);
  assert.equal(view(d).byCategory[credit],80000);
  assert.equal(cash(d).raw,-80000);
  assert.equal(cash(d).available,-80000);
});
test('A21 • one-off and repeating overdue months retained, late payment leaves current obligation intact',()=>{
  const d=book();
  const id=bill(d,home,50000,'2023-12',false);
  const once=bill(d,utilities,5000,'2024-01');
  const opts={lifeGoal:{home:500}};
  assert.deepEqual(view(d).carry.map(b=>b.due),['2023-12-25','2024-01-25','2024-01-25']);
  assert.ok(view(d).carry.every(b=>b.status==='เลยกำหนด'));
  assert.equal(cash(d,opts).bills,155000);
  payBill(d,id,'2023-12',today,50000);
  payBill(d,once,'2024-01',today,5000);
  assert.equal(view(d).arrears,50000);
  assert.equal(view(d).expenses,55000);
  assert.equal(cash(d,opts).bills,100000);
  assert.equal(cash(d,opts).raw,-155000);
  assert.equal(view(d,{month:'2023-12'}).expenses,0);
  assert.equal(view(d).bills.length,1);
  assert.equal(view(d,{today:'2024-03-01'}).carry.length,2);
  unpayBill(d,id,'2023-12',true);
  assert.equal(cash(d,opts).bills,150000);
});
test('CEO fixture • 15000 available, 8000 reserved, 7000 spendable, 700 per day',()=>{
  const d=book(row('income',500000),row('expense',400000,today,food),row('deposit',100000));
  setOpening(d,'2024-02-01',300000,today);
  bill(d,credit,600000);
  const opts={lifeGoal:{saving:3000},days:[{isoDate:today,netProfit:12000}]};
  const c=cash(d,opts);
  assert.deepEqual([c.available,c.saving,c.reserves,c.spendable,c.remaining,c.daily],[1500000,200000,800000,700000,10,700]);
});
test('all income and expense categories, correction and deletion, zero and missing progress',()=>{
  const d=book();
  for(const kind of ['salary','freelance','income','other']) post(d,row(kind,10000));
  assert.deepEqual(view(d).sources,{salary:10000,freelance:10000,income:10000,other:10000});
  const id=d.entries[0].id;
  post(d,row('salary',20000),id);
  assert.equal(cash(d).available,50000);
  removeEntry(d,id);
  for(const category of [home,food,utilities,holiday,other]) post(d,row('expense',1000,today,category));
  assert.equal(cash(d).available,25000);
  const exp=d.entries.at(-1).id;
  post(d,row('expense',500,today,food),exp);
  const p=view(d,{lifeGoal:{home:40,family:0}}).progress;
  assert.deepEqual(p[1],{key:'family',target:0,actual:1500,remaining:-1500,over:true});
  assert.equal(p[2].target,null);
  assert.equal(p[2].remaining,null);
  removeEntry(d,exp);
  assert.equal(view(d).expenses,4000);
});
test('early rent payment uses payment date for reporting and due month for remaining obligation',()=>{
  const d=book(),id=bill(d,home,300000);
  payBill(d,id,month,'2024-01-31',300000);
  const opts={lifeGoal:{home:3000}};
  assert.equal(view(d,{month:'2024-01'}).expenses,300000);
  assert.equal(view(d,opts).progress[0].actual,0);
  assert.equal(cash(d,opts).bills,0);
  assert.equal(cash(d,opts).available,-300000);
});
test('cash adjustment retry after correcting history and savings without configured target',()=>{
  const d=book(row('withdraw',12000));
  assert.equal(cash(d).spendable,12000);
  reconcile(d,{},10000,today);
  d.entries[0].amount=13000;
  assert.equal(cash(d).verified,false);
  reconcile(d,{},11000,today);
  assert.equal(cash(d).verified,true);
  assert.equal(cash(d).available,11000);
  assert.equal(d.entries.filter(r=>r.kind==='adjust').length,1);
});
