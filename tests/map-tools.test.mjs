import test from 'node:test';
import assert from 'node:assert/strict';
import { moveCost, validPlace, writePlace, readPlaces, prefix } from '../public/map-tools.js';
const point = { id: 'demo-1', name: 'พักรถ', type: 'rest', note: '', point: [100.52, 13.74] };
function store() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key: (n) => [...values.keys()][n],
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
    removeItem: (k) => values.delete(k),
  };
}
test('distance plus extras and time compensation remain separate', () => {
  assert.deepEqual(moveCost(['12', '30', '3', '100', '20']), { travel: 56, time: 50, total: 106 });
});
test('round each component to satang', () => {
  assert.deepEqual(moveCost(['1.005', '1', '1', '1', '0']), { travel: 1.01, time: 0.02, total: 1.03 });
});
test('zero costs allowed, malformed or excessive values rejected', () => {
  assert.equal(moveCost(['1', '1', '0', '0', '0']).total, 0);
  for (const bad of ['', '1e2', 'NaN', '-1', '123456789', '0', '0.0001', '1,2', 'Infinity', '10001'])
    assert.equal(moveCost([bad, '15', '3', '40', '20']), null);
});
test('invalid place records are ignored; no overwrite of other storage', () => {
  const s = store();
  s.setItem('vroomi_cfg_v1', '{}');
  s.setItem(prefix + 'broken', '{');
  writePlace(s, point);
  assert.deepEqual(readPlaces(s), [point]);
  assert.equal(s.length, 3);
  assert.equal(s.getItem('vroomi_cfg_v1'), '{}');
});
test('stale edit and duplicate id blocked', () => {
  const s = store();
  writePlace(s, point);
  assert.throws(() => writePlace(s, point));
  writePlace(s, { ...point, name: 'new' }, point);
  assert.throws(() => writePlace(s, point, point));
});
test('reject malformed coordinates, category and unbounded labels', () => {
  for (const p of [
    { name: ' ' },
    { name: 'a'.repeat(61) },
    { type: '__proto__' },
    { point: [181, 13] },
    { point: [100, null] },
    { point: [100, NaN] },
  ])
    assert.equal(validPlace({ ...point, ...p }), false);
});

import { remaining, readRates, saveRates } from '../public/map-tools.js';
test('optional income compares against travel and time down to satang', () => {
  const sums = moveCost(['12', '30', '3', '100', '0']);
  assert.equal(remaining('150', sums), 64);
  assert.equal(remaining('85.99', sums), -0.01);
  assert.equal(remaining('86', sums), 0);
  assert.equal(remaining('0', sums), -86);
  for (const val of ['', '-1', 'abc', '1.234', 'Infinity', '1e5']) assert.equal(remaining(val, sums), null);
  assert.equal(remaining('150', null), null);
});
test('remember rates individually and forget without touching ledger or pins', () => {
  const s = store();
  s.setItem('vroomi_cfg_v1', 'original');
  writePlace(s, point);
  assert.deepEqual(readRates(s), {});
  saveRates(s, { rate: '1.5', expected: '150', km: '30' });
  assert.deepEqual(readRates(s), { rate: '1.5' });
  assert.deepEqual(JSON.parse(s.getItem('vroomi_map_rates_v1')), { rate: '1.5' });
  saveRates(s, { hourly: '100', rate: '3.0' });
  assert.deepEqual(readRates(s), { hourly: '100', rate: '3.0' });
  saveRates(s, { hourly: '0' });
  assert.deepEqual(readRates(s), { hourly: '0' });
  saveRates(s, {});
  assert.equal(s.length, 2);
  assert.deepEqual(readPlaces(s), [point]);
  assert.equal(s.getItem('vroomi_cfg_v1'), 'original');
});
test('invalid persisted data ignored; storage failures surfaced for writes', () => {
  const s = store();
  s.setItem('vroomi_map_rates_v1', '{');
  assert.deepEqual(readRates(s), {});
  saveRates(s, { rate: '-1', hourly: '1e3' });
  assert.deepEqual(readRates(s), {});
  assert.throws(
    () =>
      saveRates(
        {
          setItem() {
            throw Error('quota');
          },
        },
        { rate: '3' },
      ),
    /quota/,
  );
});
