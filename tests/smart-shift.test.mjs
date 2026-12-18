import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const [step,phase]=new Function(html.slice(html.indexOf('function bangkokNow('),html.indexOf('function todayISO('))+
 html.split('// BEGIN SMART SHIFT CORE')[1].split('// END SMART SHIFT CORE')[0]+';return [advanceShift,smartPhase]')();
const idle={status:'idle'}, t=Date.parse('2026-12-18T20:00:00+07:00'), m=60000;
const start=(raw=50000,at=t)=>step(idle,'start',at,raw,true,123);
test('SSA-01–06 validate and reject duplicates or missing permission',()=>{
 assert.equal(start('0').startOdo,0);
 for(const bad of ['',null,'-1','1e4','1.123',NaN,Infinity,10000000]) assert.throws(()=>start(bad));
 assert.throws(()=>step(start(),'start',t,10,true,4));
 assert.throws(()=>step(idle,'start',t,10,false,4));
 assert.equal(phase(idle),'IDLE');
});
test('SSA-07–15 time is elapsed, pauses do not accumulate twice, rollback fails closed',()=>{
 let s=start();
 assert.equal(s.openedAt,t);
 assert.equal(phase(s),'ACTIVE');
 s=step(s,'pause',t+60*m);
 assert.equal(phase(s),'PAUSED');
 assert.throws(()=>step(s,'pause',t+61*m));
 assert.throws(()=>step(s,'resume',t));
 s=step(s,'resume',t+90*m);
 assert.throws(()=>step(s,'resume',t+91*m));
 const end=step(s,'close',t+360*m,50250,false);
 assert.equal(end.accMs,330*m);
 assert.equal(end.isoDate,'2026-12-18');
 assert.equal(phase(end),'CLOSING_DRAFT');
 assert.throws(()=>step(end,'close',t+370*m,50300));
 const paused=step(s,'pause',t+350*m);
 assert.equal(step(paused,'close',t+360*m,50250).accMs,320*m);
});
for(const day of ['2026-12-18','2026-12-20','2026-11-30','2026-12-31','2024-02-29']){
 test('SSA-16–21 Bangkok 23:59 → 00:01 '+day,()=>{
  const at=Date.parse(day+'T16:59:00Z');
  const end=step(start(0,at),'close',at+2*m,1);
  assert.equal(end.isoDate,day);
  assert.equal(end.accMs,2*m);
  assert.notEqual(start(0,at+2*m).isoDate,day);
 });
}
test('SSA-23–29 odometer snapshot, zero, fraction, invalid readings',()=>{
 const s=Object.freeze(start());
 for(const [raw,km] of [[50250,250],[50000,0],[50000.01,0.01]]) assert.equal(step(s,'close',t+m,raw).km,km);
 for(const raw of [49999,'',Infinity,-1]) assert.throws(()=>step(s,'close',t+m,raw));
 assert.equal(s.startOdo,50000);
});
