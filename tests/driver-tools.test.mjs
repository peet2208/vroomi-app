import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const source=await readFile(new URL('../scripts/update-hotspots.mjs',import.meta.url),'utf8');
const json=JSON.parse(await readFile(new URL('../public/data/hotspots.json',import.meta.url),'utf8'));
test('four large tool cards and existing vehicle care preserved',()=>{
  for(const id of ['driver-hotspots-open','driver-fare-open','driver-vehicle-open','driver-vehicle-legacy','sub-panel-care','care-prb-date','care-tax-date','care-ins-date'])assert.ok(html.includes('id="'+id+'"'),id);
  const home=html.slice(html.indexOf('id="driver-tools-home"'),html.indexOf('id="driver-vehicle-legacy"'));
  assert.doesNotMatch(home,/เก็บบิลซ่อมรถ|เร็วๆ นี้/);
  assert.match(home,/id="driver-ev-open"/);
  assert.match(home,/id="life-goal"/);
});
test('two airport summaries and event controls present',()=>{
  for(const id of ['BKK','DMK']) assert.ok(json.airports.some(a=>a.id===id));
  for(const id of ['driver-hotspots-air','driver-hotspots-events','driver-hotspots-source'])assert.ok(html.includes('id="'+id+'"'));
  assert.match(html,/ช่วงพีคตอนนี้/);assert.match(html,/พีคถัดไป/);assert.match(html,/เช็กเวลา ↗/);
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

// Batch 2 exercises the exact inline helpers used by the offline page.
function batch2Helpers() {
  const part = (start, end) => {
    const i = html.indexOf(start), j = html.indexOf(end, i);
    assert.ok(i >= 0 && j > i, start);
    return html.slice(i,j);
  };
  return new Function(
    "const MASCOT_SRCS={idle:'local'}, MOTO_MASCOT_SRCS={}, FUEL_OPTIONS=[{short:'G95'}];" +
    part('function coachNumber(', 'function coachRatio(') +
    part('const toSatang =','const bahtText =') +
    part('function evSample(', 'const evCard =') +
    part('function shiftPosterView(', 'window.__VROOMI_CAN_SHARE__ =') +
    part('function normalizeInstallment(', 'normalizeInstallment(config);') +
    part('function plusReportRange(', 'function plusReportSelection(') +
    part('function formatPlusReportDate(', 'function syncPlusReportMonth(') +
    'return {evSample,evEstimate,shiftPosterView,normalizeInstallment,plusReportRange,formatPlusReportDate};'
  )();
}
test('Batch 2 EX-052 hidden projection excludes all money, goal and free text before render',()=>{
  const {shiftPosterView} = batch2Helpers();
  const row = {dateIso:'2026-12-11',km:30,totalHrs:2,fuelName:'G95',netProfit:935,
    tip:37,payout:1100,taxCost:98,goalAmt:1000,goalOn:true,platform:'untrusted',note:'untrusted'};
  const view = shiftPosterView(row,true);
  assert.deepEqual(view,{dateIso:row.dateIso,km:30,totalHrs:2,fuelName:'G95',mascots:{idle:'local'}});
  assert.deepEqual(shiftPosterView({...row,netProfit:-500,tip:0,goalOn:false},true),view);
  assert.equal(shiftPosterView(row,false).netProfit,935);
});
test('Batch 2 EX-052 hostile imported labels and images never enter either view',()=>{
  const {shiftPosterView} = batch2Helpers();
  for (const hide of [true,false]) {
    const row = {dateIso:'2026-12-11',name:'secret',email:'secret',plate:'secret',gps:'secret',
      km:'secret',fuelName:'secret',platform:'secret',mascots:{idle:'secret'},payout:'secret'};
    assert.doesNotMatch(JSON.stringify(shiftPosterView(row,hide)),/secret/);
  }
});
test('Batch 2 EX-053 never matches unpaired km and energy, duplicates, expenses or future records',()=>{
  const {evSample} = batch2Helpers();
  const today='2026-12-11', row={isoDate:today,km:65,energyCost:85.25};
  const invalid=[{...row,km:null},{...row,energyCost:''},{...row,km:-1},{...row,energyCost:0},
    {...row,entryType:'expense'},{...row,isoDate:'2026-12-12'},{...row,isoDate:'2026-02-30'}];
  assert.equal(evSample(invalid,today).used,0);
  assert.deepEqual(evSample([...invalid,{id:1,...row},{id:'1',...row},{id:2,...row}],today),
    {shifts:6,used:2,km:130,current:17050});
});
test('Batch 2 EX-053 estimates in satang, rejects incomplete and non-finite assumptions',()=>{
  const {evEstimate} = batch2Helpers();
  assert.equal(evEstimate(130,4.5,6.5),9000);
  assert.equal(evEstimate(100,4.5,6.5),6923);
  for (const n of [0,-1,NaN,Infinity,null,'']) {
    assert.equal(evEstimate(130,n,6),null);
    assert.equal(evEstimate(130,4,n),null);
  }
});
test('Batch 2 paid-off and legacy zero normalize without resetting tax, history or daily rental',()=>{
  const {normalizeInstallment} = batch2Helpers();
  for (const extra of [{installmentPaidOff:true},{rentalMonthlyAmt:0},{rentalOn:false}]) {
    const cfg={rentalMode:'monthly',rentalOn:true,rentalMonthlyAmt:6000,rentalAmt:200,
      taxInsOn:true,monthlyFixedByMonth:{past:1},...extra};
    normalizeInstallment(cfg);
    assert.deepEqual([cfg.rentalOn,cfg.rentalAmt,cfg.rentalMonthlyAmt,cfg.rentalDueDay,cfg.taxInsOn,cfg.monthlyFixedByMonth],
      [false,0,0,0,true,{past:1}]);
  }
  const daily={rentalOn:true,rentalMode:'daily',rentalMonthlyAmt:0,rentalAmt:500};
  normalizeInstallment(daily);
  assert.equal(daily.rentalAmt,500);
});
test('Batch 2 PDF Gregorian boundaries, Buddhist Era labels including leap day and rollover',()=>{
  const {plusReportRange,formatPlusReportDate} = batch2Helpers();
  assert.deepEqual(plusReportRange('year','2026-01-01','','2025'),
    {start:'2025-01-01',end:'2025-12-31',label:'ปี พ.ศ. 2568'});
  assert.equal(plusReportRange('year','2026-01-01','','2569'),null);
  assert.equal(formatPlusReportDate('2024-02-29'),'29 ก.พ. 2567');
  assert.equal(formatPlusReportDate('2026-01-01','month'),'มกราคม 2569');
  assert.match(plusReportRange('month','2026-01-01').label,/2569/);
});

test('WK-002 / WK-007 / WK-008 Calendar Week UTC+7 Mon-Sun bounds, cross-month, cross-year, leap year and midnight boundary',()=>{
  const startIdx = html.indexOf('function bangkokNow(');
  const endIdx = html.indexOf('function bangkokClock(', startIdx);
  const rangeStart = html.indexOf('const THAI_DATE_LOCALE =');
  const rangeEnd = html.indexOf('function formatShiftDate(', rangeStart);
  assert.ok(startIdx >= 0 && endIdx > startIdx && rangeStart >= 0 && rangeEnd > rangeStart);
  const fn = new Function(
    'function parseLocalISODate(iso){const [y,m,d]=iso.split("-").map(Number);return new Date(y,m-1,d);}' +
    'function isBackupDate(iso){return /^\\d{4}-\\d{2}-\\d{2}$/.test(iso);}' +
    html.slice(startIdx, endIdx) +
    html.slice(rangeStart, rangeEnd) +
    'return {bangkokNow,addCalendarDays,getCalendarWeekStartISO,getCalendarWeekBounds,getCurrentWeekStartISO,isIsoInWeek,formatThaiDateRange};'
  )();

  // WK-002: Mon-Sun calendar week for every weekday in 2026-12-07..2026-12-13
  for (const d of ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']) {
    assert.equal(fn.getCalendarWeekStartISO(d), '2026-12-07');
  }
  const sameMonth = fn.getCalendarWeekBounds('2026-12-10');
  assert.deepEqual(sameMonth, {
    start: '2026-12-07',
    end: '2026-12-13',
    endExclusive: '2026-12-14',
    days: ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']
  });
  assert.equal(fn.formatThaiDateRange(sameMonth.start, sameMonth.end), '7–13 ธ.ค. 2569');

  // WK-007: Cross-month, cross-year, and leap year
  const crossMonth = fn.getCalendarWeekBounds('2026-12-02');
  assert.equal(crossMonth.start, '2026-11-30');
  assert.equal(crossMonth.end, '2026-12-06');
  assert.equal(fn.formatThaiDateRange(crossMonth.start, crossMonth.end), '30 พ.ย. – 6 ธ.ค. 2569');

  const crossYear = fn.getCalendarWeekBounds('2026-12-31');
  assert.equal(crossYear.start, '2026-12-28');
  assert.equal(crossYear.end, '2027-01-03');
  assert.equal(fn.formatThaiDateRange(crossYear.start, crossYear.end), '28 ธ.ค. 2569 – 3 ม.ค. 2570');

  const leapWeek = fn.getCalendarWeekBounds('2024-02-29');
  assert.equal(leapWeek.start, '2024-02-26');
  assert.equal(leapWeek.end, '2024-03-03');
  assert.ok(leapWeek.days.includes('2024-02-29'));
  assert.equal(fn.formatThaiDateRange(leapWeek.start, leapWeek.end), '26 ก.พ. – 3 มี.ค. 2567');

  // WK-008: Sunday 23:59:59+07:00 vs Monday 00:00:00+07:00 and inclusive/exclusive bounds
  assert.equal(fn.getCurrentWeekStartISO(Date.parse('2026-12-13T23:59:59+07:00')), '2026-12-07');
  assert.equal(fn.getCurrentWeekStartISO(Date.parse('2026-12-14T00:00:00+07:00')), '2026-12-14');
  assert.equal(fn.isIsoInWeek('2026-12-06', '2026-12-07'), false);
  assert.equal(fn.isIsoInWeek('2026-12-07', '2026-12-07'), true);
  assert.equal(fn.isIsoInWeek('2026-12-13', '2026-12-07'), true);
  assert.equal(fn.isIsoInWeek('2026-12-14', '2026-12-07'), false);
});


test('Installed app refreshes cached shortcuts online and keeps them offline',async()=>{
  const sw=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
  const manifest=await readFile(new URL('../public/manifest.json',import.meta.url),'utf8');
  const request=new Request('https://vroomi.fixture.invalid/manifest.json');
  let saved=Response.json({shortcuts:[{url:'/?shortcut=fuel'}]});
  const cache={match:async()=>saved.clone(),put:async(req,res)=>{assert.equal(req.url,request.url);saved=res;}};
  let online=true, handleFetch;
  const scope={location:new URL(request.url),addEventListener:(name,fn)=>{if(name==='fetch')handleFetch=fn;}};
  new Function('self','caches','fetch',sw)(scope,{open:async()=>cache},async()=>{
    if(!online)throw Error('offline');
    return new Response(manifest);
  });
  for(const connected of [true,false]){
    online=connected;
    const pending=[];
    let result;
    handleFetch({request,respondWith:r=>{result=r;},waitUntil:p=>pending.push(p)});
    assert.equal(await (await result).text(),manifest);
    await Promise.all(pending);
    assert.equal(await saved.clone().text(),manifest);
  }
});
