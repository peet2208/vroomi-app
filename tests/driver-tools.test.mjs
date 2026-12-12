import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const source=await readFile(new URL('../scripts/update-hotspots.mjs',import.meta.url),'utf8');
const json=JSON.parse(await readFile(new URL('../public/data/hotspots.json',import.meta.url),'utf8'));
test('four large tool cards and existing vehicle care preserved',()=>{
  for(const id of ['driver-hotspots-open','driver-fare-open','driver-vehicle-open','driver-vehicle-legacy','sub-panel-care','care-prb-date','care-tax-date','care-ins-date'])assert.ok(html.includes('id="'+id+'"'),id);
  assert.match(html,/เก็บบิลซ่อมรถ/);assert.match(html,/เร็วๆ นี้/);
});
test('two airport summaries and event controls present',()=>{
  for(const id of ['BKK','DMK']) assert.ok(json.airports.some(a=>a.id===id));
  for(const id of ['driver-hotspots-air','driver-hotspots-events','driver-hotspots-source'])assert.ok(html.includes('id="'+id+'"'));
  assert.match(html,/ยังไม่มีข้อมูลสด/);assert.match(html,/คาดว่าเลิก/);
});
test('charter fare uses vehicle config without changing stored shifts',()=>{
  assert.match(html,/Number\(config\.price\)/);
  assert.match(html,/Number\(config\.eff\)/);
  assert.match(html,/Number\(config\.wearRate\)/);
  assert.match(html,/distance=km\*\(returnTrip\?2:1\)/);
  assert.match(html,/navigator\.clipboard\.writeText/);
});
test('daily processor removes outdated or unverified source data',()=>{
  assert.match(source,/now\s*-\s*updated\s*<\s*5400000/);
  assert.match(source,/e\.verified\s*===\s*true/);
  assert.equal(json.events.length,0);
});

test('AUD-04 keeps Care outside the static asset directory and app navigation', async () => {
  const read = path => readFile(new URL('../' + path, import.meta.url),'utf8');
  assert.match(await read('wrangler.toml'),/directory\s*=\s*"\.\/public"/);
  assert.match(await read('docs/drafts/vroomi-care.html'),/Vroomi/i);
  for (const path of ['vroomi-care.html','care.html','care/index.html']) {
    await assert.rejects(read('public/' + path), {code:'ENOENT'});
  }
  for (const source of [html,await read('public/sw.js'),await read('public/manifest.json')]) {
    assert.doesNotMatch(source,/\/(?:vroomi-care\.html|care)(?:["'?#/]|$)/);
  }
});
