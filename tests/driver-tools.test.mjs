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

test('AUD-08 raw charter costs match the automatic shift engine before rounding', () => {
  // Use the same inline sources that ship in the PWA, without exporting financial state.
  const section = (start,end) => {
    const i = html.indexOf(start);
    const j = html.indexOf(end,i);
    assert.ok(i >= 0 && j > i);
    return html.slice(i,j);
  };
  const automatic = new Function('config','getSecondaryFuelMeta','km','unitPrice','eff','dualActive',
    "const wearRate=0, entryMode='auto', dualShiftOverride='blend', useHistoricalFuel=false;" +
    section('// V2.5 Dual-Fuel Energy Engine','// Real efficiency in Bill Mode') +
    'return {cost:energyCost,perKm:costPerKm};');
  const makeQuote = new Function('config','isDualFuelActive','getSecondaryFuelMeta',
    section('function charterEnergy(','function checkOffer(') + 'return charterEnergy;');
  const secondary = () => ({price:38.19,short:'G95'});
  for (const fuelId of ['ngv','lpg','ev_home','ev_ac','ev_tou','ev_dc']) {
    const dual = !fuelId.startsWith('ev');
    for (const secondaryPct of [5,10,17,30,49,50]) {
      const config = {fuelId,secondaryEff:12.4,secondaryPct};
      const quote = makeQuote(config,() => dual,secondary);
      for (const km of [0.1,1,12.3,40.1,113.71,1000]) {
        for (const price of [0,3.2,4.5,7.8,15.82,21]) {
          for (const eff of [0.5,6.5,9.23,13.11]) {
            const expected = automatic(config,secondary,km,price,eff,dual);
            const actual = quote(km,price,eff);
            assert.equal(actual.cost,expected.cost);
            assert.equal(actual.perKm,expected.perKm);
          }
        }
      }
    }
  }
});
