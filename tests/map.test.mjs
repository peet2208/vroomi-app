import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkZone, activeZone } from '../public/map-engine.js';

const read = path => readFileSync(new URL('../public/'+path, import.meta.url),'utf8');
const sample = JSON.parse(read('data/zones/sample-bkk.geojson'));
const time = Date.parse('2026-12-21T00:00Z');
const fixture = structuredClone(sample);
const feature = fixture.features[0];
feature.geometry.coordinates = [[[100,13],[101,13],[101,14],[100,14],[100,13]]];
const check = (meters,accuracy=0,data=fixture) =>
  checkZone(data,'Grab',[100.5,13+meters/111195],accuracy,time);

test('all four mock platforms have a complete registry and renderable polygon',()=>{
  for (const name of ['Grab','LINE MAN','ShopeeFood','Bolt']) {
    const meta = activeZone(sample,name,time).properties;
    for (const key of 'platform service_type campaign source verified_level effective_date expires_at updated_at updated_by version is_sample'.split(' ')) assert.ok(meta[key]);
    assert.equal(meta.verified_level,'D');
    assert.equal(meta.is_sample,true);
  }
});
test('inside and outside',()=>{
  assert.equal(check(51),'inside');
  assert.equal(check(-51),'outside');
});
test('50 m inclusive buffer on both sides and at a vertex',()=>{
  for (const m of [-50,-49,0,49,50]) assert.equal(check(m),'near_boundary');
  assert.equal(checkZone(fixture,'Grab',[100,13],0,time),'near_boundary');
});
test('accuracy widens the buffer',()=>{
  assert.equal(check(-99,100),'near_boundary');
  assert.equal(check(101,100),'inside');
  assert.equal(check(200,200),'near_boundary');
});
test('poor GPS and invalid coordinates fail closed',()=>{
  for (const a of [201,Infinity,NaN,-1,null]) assert.equal(check(500,a),'unavailable');
  assert.equal(checkZone(fixture,'Grab',[NaN,13],5,time),'unavailable');
});
test('no data, unknown platform, broken ring',()=>{
  assert.equal(check(100,0,null),'unavailable');
  assert.equal(activeZone(sample,'other',time),null);
  const bad = structuredClone(fixture);
  bad.features[0].geometry.coordinates[0].pop();
  assert.equal(check(100,0,bad),'unavailable');
});
test('global and platform kill switches hide geometry',()=>{
  const copy = structuredClone(fixture);
  copy.features[0].properties.enabled = false;
  for (const data of [copy,{...fixture,enabled:false}]) {
    assert.equal(activeZone(data,'Grab',time),null);
    assert.equal(check(100,0,data),'unavailable');
  }
});
test('before activation and exact expiry',()=>{
  for (const t of [Date.parse(feature.properties.effective_date)-1,Date.parse(feature.properties.expires_at)])
    assert.equal(checkZone(fixture,'Grab',[100.5,13.5],10,t),'unavailable');
});
test('hole excludes its interior and buffers its edge',()=>{
  const copy = structuredClone(fixture);
  copy.features[0].geometry.coordinates.push([[100.2,13.2],[100.8,13.2],[100.5,13.8],[100.2,13.2]]);
  assert.equal(checkZone(copy,'Grab',[100.5,13.4],10,time),'outside');
  assert.equal(checkZone(copy,'Grab',[100.5,13.2],10,time),'near_boundary');
});
test('standalone CSP and pinned Leaflet distribution',()=>{
  const html = read('map.html');
  assert.doesNotMatch(read('index.html'),/leaflet|src="\/map\.js"/i);
  assert.doesNotMatch(html,/unsafe-inline|unsafe-eval/);
  for (const hash of ['20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=','p4NxAoJBhIIN+hmNHrzRCf9tD\/miZyoHS5obTRR9BMY='])
    assert.ok(html.includes('integrity="sha256-'+hash+'" crossorigin="anonymous"'));
});
