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
