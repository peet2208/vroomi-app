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
