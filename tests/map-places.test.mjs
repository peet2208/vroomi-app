import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nearby, categories, distanceKm, visiblePins, unknown } from '../public/map-places.js';
const data = JSON.parse(readFileSync(new URL('../public/data/places/bkk.geojson', import.meta.url)));
const bkk = [100.52, 13.745];
test('Haversine in km, including longitude wrap and invalid points', () => {
  assert.equal(distanceKm(bkk, bkk), 0);
  assert.ok(Math.abs(distanceKm([0, 0], [1, 0]) - 111.195) < 0.001);
  assert.ok(Math.abs(distanceKm([179, 0], [-179, 0]) - 222.39) < 0.001);
  assert.equal(distanceKm([0, null], bkk), Infinity);
});
test('pilot source links, unique records, category isolation and sorting', () => {
  const ids = new Set();
  for (const kind of Object.keys(categories)) {
    const rows = nearby(data, kind, bkk);
    assert.ok(rows.length);
    for (const [i, r] of rows.entries()) {
      assert.equal(r.category, kind);
      assert.ok(!ids.has(r.osm));
      ids.add(r.osm);
      assert.ok(!i || r.distance >= rows[i - 1].distance);
      assert.match(r.osm, /^(node|way)\/\d+$/);
      assert.ok(r.name.trim());
      assert.ok(r.hours && r.fee);
    }
  }
  assert.equal(ids.size, data.features.length);
});
test('global and per-category kill switches fail closed', () => {
  for (const enabled of [false, null, undefined, 'true']) {
    assert.deepEqual(nearby({ ...data, enabled }, 'charge', bkk), []);
    const scoped = { ...data, categories: { ...data.categories, charge: enabled } };
    assert.deepEqual(nearby(scoped, 'charge', bkk), []);
    assert.ok(nearby(scoped, 'fuel', bkk).length);
  }
  for (const bad of [null, {}, { ...data, features: null }]) assert.deepEqual(nearby(bad, 'fuel', bkk), []);
  assert.deepEqual(nearby(data, 'other', bkk), []);
});
test('no invented hours, fees or missing identity', () => {
  const item = structuredClone(data.features[0]);
  const kind = item.properties.category;
  delete item.properties.fee;
  delete item.properties.opening_hours;
  const single = { ...data, features: [item] };
  const [row] = nearby(single, kind, bkk);
  assert.equal(row.hours, unknown);
  assert.equal(row.fee, unknown);
  item.properties.osm = 'javascript:alert(1)';
  assert.deepEqual(nearby(single, kind, bkk), []);
});
test('pin budget, viewport and nearest point in same cell', () => {
  const rows = Array.from({ length: 80 }, (_, i) => ({ point: [i * 50, 100] }));
  const project = ([x, y]) => ({ x, y });
  assert.equal(visiblePins(rows, project, 5000, 200).length, 36);
  assert.deepEqual(visiblePins([rows[0], { point: [1, 101] }, ...rows.slice(1)], project, 40, 150), [
    rows[0],
  ]);
});
