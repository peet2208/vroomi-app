import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, onPeak } from '../public/ev-charge-calc.js';

for (const [date, expected] of [
  ['2026-12-14T01:59:59Z', false], ['2026-12-14T02:00Z', true],
  ['2026-12-18T14:59:59Z', true], ['2026-12-18T15:00Z', false],
  ['2026-12-19T05:00Z', false], ['2026-12-20T05:00Z', false]
]) test('Thai peak ' + date, () => assert.equal(onPeak(Date.parse(date)), expected));

const base = { current: 20, capacity: 45.5, rate: 7 };
test('target and budget invert after 9% metered loss', () => {
  const goal = calculate({ ...base, target: 80 });
  assert.equal(goal.charge, 210);
  assert.equal(goal.units, 30);
  assert.deepEqual(calculate({ ...base, budget: 210 }), goal);
});
test('charge capped at full and overpayment excluded from log', () => {
  const full = calculate({ ...base, budget: 280 });
  assert.equal(full.end, 100);
  assert.equal(full.excess, 0);
  const over = calculate({ ...base, budget: 500 });
  assert.equal(over.charge, 280);
  assert.equal(over.excess, 220);
  assert.equal(over.end, 100);
});
test('satang rounding preserves total for every shortcut', () => {
  for (const budget of [100, 200, 300, 500]) {
    const r = calculate({ ...base, capacity: 44.9, rate: 6.9, budget });
    assert.equal(Math.round((r.charge + r.excess) * 100), budget * 100);
    assert.ok(r.end <= 100 && r.gain > 0);
  }
});
test('reject invalid inputs', () => {
  for (const bad of [{current:-1},{current:100},{rate:0},{rate:Infinity},{rate:7.111},
    {capacity:0},{capacity:NaN},{target:20},{target:101},{budget:-1},{budget:0},{budget:NaN}])
    assert.equal(calculate({ ...base, target: 90, ...bad }), null);
});

import { suggestions, preferences } from '../public/ev-charge-calc.js';
test('limit, exact charge, recommended amount and battery after rounding down', () => {
  const args = { current:20, capacity:44.9, rate:6.9, budget:300 };
  const r = calculate({...args,stop:80});
  assert.equal(r.end,80);
  assert.equal(r.charge,204.27);
  assert.equal(r.excess,95.73);
  assert.equal(r.recommended,204);
  assert.equal(r.recommendedEnd,calculateEnd(204));
  function calculateEnd(budget) {
    return Math.round(calculate({...args,budget}).end * 100) / 100;
  }
  for (const stop of [23,80,87,90,100]) {
    const row = calculate({...args,stop});
    assert.equal(row.end,stop);
    assert.equal(Math.round((row.excess + row.charge)*100),30000);
    assert.ok(row.recommendedEnd <= stop);
  }
  for (const stop of [0,10,20,101,NaN]) assert.equal(calculate({...args,stop}),null);
});
test('legacy capacity and custom rates survive; manual models never guess kWh', () => {
  const p = preferences({car:'BYD Dolphin',capacity:46.3,station:'PEA VOLTA',rates:[[],[7,5.9]]});
  assert.equal(p.displayName,'BYD Dolphin');
  assert.equal(p.capacityKwh,46.3);
  assert.deepEqual(p.manual[1],[true,false]);
  assert.equal(preferences(p).capacityKwh,46.3);
  assert.equal(preferences({capacityKwh:NaN}).capacityKwh,null);
  assert.equal(suggestions('').length,6);
  for (const q of ['DoL','ดอลฟิน','ไอออน','MG','neta','ORA','Deepal','ลูมิน','OMODA','tesla'])
    assert.ok(suggestions(q).length);
  assert.equal(suggestions('Model Y')[0].kwh,null);
});
