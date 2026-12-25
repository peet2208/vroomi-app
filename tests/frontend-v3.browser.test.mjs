import {mergeSyncPayload,readSyncInput} from '../src/sync-merge.js';
import { spawnSync } from "node:child_process";
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after } from 'node:test';

const modulePath = process.env.VROOMI_PLAYWRIGHT;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.VROOMI_CHROME });
after(() => browser.close());
const origin = 'https://vroomi.fixture.invalid';
const publicRoot = new URL('../public/', import.meta.url);
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'application/javascript',
  '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.woff2':'font/woff2' };
const day = '2026-12-11';
const record = (id, fields = {}) => ({
  id, isoDate:day, date:'11 ธ.ค. 22:00', platform:'Grab', mode:'auto',
  payout:500, km:30, hours:2, unitPrice:35, effUsed:14,
  energyCost:75, extra:30, wearCost:0, cashFlow:395, net:395, ...fields
});

async function openFixture(t, { query = '', storage = {}, api, init, viewport = {width:390,height:844}, origin: fixtureOrigin = origin, beforeGoto } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers:'block' });
  t.after(() => context.close());
  await context.addInitScript(data => {
    if (sessionStorage.getItem('fixture-initialized')) return;
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    sessionStorage.setItem('fixture-initialized', '1');
  }, storage);
  if (init) await context.addInitScript(init);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== fixtureOrigin) return route.abort();
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
      const reply = await api?.(route.request(), url);
      if (reply) return route.fulfill(reply);
      if (url.pathname === '/api/me') return route.fulfill({json:{configured:false,loggedIn:false}});
      return route.fulfill({status:503,json:{ok:false,error:'fixture_only'}});
    }
    const path = {'/':'/index.html','/privacy':'/privacy.html','/guide':'/guide.html'}[url.pathname] || url.pathname;
    try {
      const body = await readFile(new URL(path.slice(1), publicRoot));
      return route.fulfill({body,contentType:types[extname(path)] || 'application/octet-stream'});
    } catch {
      return route.fulfill({status:404});
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-11T15:00:00Z'));
  if (beforeGoto) await beforeGoto(page);
  await page.goto(fixtureOrigin + '/' + query, {waitUntil:'domcontentloaded'});
  try {
    await page.waitForFunction(() => document.querySelector('#inp-date')?.value, null, {timeout:5000});
  } catch (error) {
    throw Error('App did not finish booting: ' + errors.join('; '), {cause:error});
  }
  return { page, errors };
}

for (const preview of [false, true]) {
  test('JSON expense edit treats markup as text with Preview ' + (preview ? 'on' : 'off'), async t => {
    const { page, errors } = await openFixture(t, {query:preview ? '?plus=preview' : ''});
    const label = 'ทางด่วน" data-restore-probe="attribute"><span id="restore-probe">fixture</span>';
    const plusFinance = {version:1,grossSatang:60000,platformFeeSatang:10000,withholdingSatang:0};
    const extraItems = [{label,amount:30,categoryCode:'toll'}];
    const backup = {app:'Vroomi',logs:[record(815, {extraItems,plusFinance,plusShiftPeriod:'morning'})]};
    const finance = page.locator('#plus-finance-panel');
    assert.equal(await finance.isVisible(), preview);
    assert.equal(await finance.evaluate(panel => panel.open), false);
    await page.locator('#inp-restore-json').setInputFiles({
      name:'untrusted-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))
    });
    await page.locator('#btn-confirm-ok').click();
    await page.locator('#tab-btn-history').click();
    await page.locator('[data-edit="815"]').click();
    assert.equal(await page.locator('[data-exp-lbl]').inputValue(), label);
    assert.equal(await page.locator('[data-exp-amt]').inputValue(), '30');
    assert.equal(await page.locator('#restore-probe, [data-restore-probe]').count(), 0);
    if (preview) {
      assert.equal(await page.getByLabel('หมวดค่าใช้จ่าย (ไม่บังคับ)').inputValue(), 'toll');
      await finance.locator('summary').click();
      assert.equal(await page.locator('#plus-gross').inputValue(), '600.00');
      assert.equal(await page.locator('#plus-shift-period').inputValue(), 'morning');
    }
    await page.locator('#inp-note').fill('แก้รายการจากไฟล์');
    await page.locator('#btn-save-today').click();
    if (await page.locator('#btn-confirm-ok').isVisible()) await page.locator('#btn-confirm-ok').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vroomi_logs_v1'))?.[0]?.note === 'แก้รายการจากไฟล์');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_logs_v1'))[0]);
    assert.deepEqual(saved.extraItems, extraItems);
    assert.deepEqual(saved.plusFinance, plusFinance);
    assert.equal(saved.plusShiftPeriod, 'morning');
    assert.deepEqual(errors, []);
  });
}

test('FIN-01 saved tip reconciles the exported CSV, A4 income rows and unchanged net', async t => {
  const {page, errors} = await openFixture(t, {query:'?plus=preview'});
  await page.click('#mode-btn-bill');
  await page.fill('#inp-bill','100');
  await page.fill('#inp-payout','1000');
  await page.click('#btn-toggle-tip');
  await page.click('[data-tip-add="50"]');
  await page.click('#btn-save-today');
  await page.click('#tab-btn-history');
  await page.click('[data-filter="all"]');
  const download = page.waitForEvent('download');
  await page.click('#btn-export-csv');
  const csv = await readFile(await (await download).path(), 'utf8');
  const [header, row] = csv.trim().split(/\r?\n/).map(line => line.split(','));
  const field = name => row[header.indexOf(name)];
  assert.equal(field('รายรับรวมทิป'), '1050.00');
  assert.equal(field('ทิป'), '50.00');
  assert.equal(field('กำไรสุทธิ(กะ)'), '950.00');

  await page.click('#plus-print-open');
  await page.selectOption('#plus-print-period','all');
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('#plus-print-button');
  const report = await page.locator('#plus-print-sheet tbody tr').evaluateAll(rows =>
    Object.fromEntries(rows.map(r => [r.cells[0].textContent, r.cells[1].textContent.replaceAll(',', '')])));
  assert.equal(report['ยอดรับสุทธิ (ไม่รวมทิป)'], '1000.00');
  assert.equal(report['ทิป'], field('ทิป'));
  assert.equal(report['รายรับรวมทิป'], field('รายรับรวมทิป'));
  assert.equal(report['กำไรจากที่จดไว้ (ไม่หักค่าธรรมเนียมและภาษีซ้ำ)'], field('กำไรสุทธิ(กะ)'));
  const pdf = await page.pdf({preferCSSPageSize:true});
  assert.equal(pdf.subarray(0,5).toString(), '%PDF-');
  const parsed = spawnSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
  if (parsed.error?.code === 'ENOENT') t.diagnostic('Install Poppler to also inspect embedded PDF text');
  else {
    assert.equal(parsed.status,0);
    const text = parsed.stdout.replace(/[\s,]/g,'');
    for (const label of ['ทิป','รายรับรวมทิป']) assert.ok(text.includes(label + field(label)), label);
  }
  assert.deepEqual(errors, []);
});

test('Preview renders the Coach, produces an A4 PDF and clears the print DOM', async t => {
  const {page,errors} = await openFixture(t, {query:'?plus=preview',storage:{vroomi_logs_v1:[record(815)]}});
  await page.locator('#tab-btn-history').click();
  assert.equal(await page.locator('#plus-coach').isVisible(), false);
  await page.locator('#plus-coach-open').click();
  assert.equal(await page.locator('#plus-coach').isVisible(), true);
  assert.equal(await page.locator('#plus-coach-platforms tr').count(), 1);
  assert.match(await page.locator('#plus-coach-metrics').innerText(), /฿198/);
  assert.match(await page.locator('#plus-coach-metrics').innerText(), /฿13\.17/);
  assert.equal(await page.locator('#plus-coach').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth), true);
  await page.keyboard.press('Escape');
  await page.locator('#plus-print-open').click();
  assert.equal(await page.locator('#plus-print-dialog').isVisible(), true);
  const reportMonth = page.locator('#plus-print-month-name');
  const reportYear = page.locator('#plus-print-month-year');
  assert.deepEqual(await reportMonth.locator('option').allTextContents(), [
    'มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
    'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'
  ]);
  assert.equal(await reportYear.locator('option:checked').textContent(), '2569');
  await reportYear.selectOption({label:'2568'});
  await reportMonth.selectOption({label:'พฤศจิกายน'});
  assert.equal(await page.locator('#plus-print-month').inputValue(), '2025-11');
  await reportYear.selectOption({label:'2569'});
  await reportMonth.selectOption({label:'ธันวาคม'});
  assert.equal(await page.locator('#plus-print-month').inputValue(), '2026-12');
  await page.evaluate(() => { window.print = () => { window.reportReady = document.body.classList.contains('vroomi-plus-print'); }; });
  await page.locator('#plus-print-button').click();
  assert.equal(await page.evaluate(() => window.reportReady), true);
  assert.match(await page.locator('#plus-print-sheet h1').textContent(), /Vroomi/);
  const reportText = await page.locator('#plus-print-sheet').textContent();
  assert.match(reportText, /ธันวาคม 2569 \| 1 ธ\.ค\. 2569 – 11 ธ\.ค\. 2569/);
  assert.match(reportText, /วันที่สร้างรายงาน: 11 ธ\.ค\. 2569/);
  assert.match(reportText, /วันที่คุณจดไว้: 11 ธ\.ค\. 2569 – 11 ธ\.ค\. 2569/);
  assert.doesNotMatch(reportText, /\b2026-12-\d{2}\b/);
  const pdf = await page.pdf({preferCSSPageSize:true});
  assert.ok(pdf.length > 5000 && pdf.subarray(0,5).toString() === '%PDF-');
  const mediaBox = pdf.toString('latin1').match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(mediaBox, 'A4 page dimensions are present');
  assert.ok(Math.abs(Number(mediaBox[1]) - 595.28)<2 && Math.abs(Number(mediaBox[2]) - 841.89)<2);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.equal(await page.locator('#plus-print-sheet').innerHTML(), '');
  assert.deepEqual(errors, []);
});

test('V2.5.2 tools, three Poster themes, multi-app trips, Undo, timer, tips and illustrations survive', async t => {
  const {page,errors} = await openFixture(t, {storage:{vroomi_cfg_v1:{confirmBeforeSave:true}}});
  const click = id => page.locator('#'+id).click();
  await click('btn-timer-start');
  await page.clock.setFixedTime(new Date('2026-12-11T16:00:00Z'));
  await click('btn-timer-pause');
  await page.clock.setFixedTime(new Date('2026-12-11T17:00:00Z'));
  await click('btn-timer-stop');
  assert.equal(await page.locator('#inp-hours').inputValue(),'1');
  await click('btn-toggle-tip');
  await page.locator('[data-tip-add="10"]').click();
  await click('entry-kind-quick');
  for (const [app,amount] of [['Grab','100'],['Bolt','150']]) {
    await page.locator('[data-tplat="'+app+'"]').click();
    await page.locator('#inp-trip-amt').fill(amount);
    await click('btn-add-live-trip');
  }
  const original = await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_live_trips_v1')));
  await page.locator('[data-del-trip="'+original[0].id+'"]').click();
  await click('btn-confirm-ok');
  await click('btn-vroomi-undo');
  const meta = await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_meta_v1')));
  assert.ok(meta.restoredIds['trip_'+original[0].id]);
  await click('btn-merge-trips-to-shift');
  assert.equal(await page.locator('#inp-payout').inputValue(),'250');
  assert.equal(await page.locator('#platform-chips-wrap .active').count(),0);
  await click('btn-share-card');
  const images = new Set();
  for (const theme of ['dark','light','special']) {
    const option = page.locator('[data-vps-theme="'+theme+'"]');
    await option.click();
    assert.equal(await option.getAttribute('aria-pressed'),'true');
    await page.waitForFunction(() => !document.querySelector('#vps-btn-download').disabled);
    images.add(await page.locator('#vps-preview-img').getAttribute('src'));
  }
  assert.equal(images.size,3);
  await click('vps-close');
  await click('tab-btn-tools');
  await click('driver-vehicle-open');
  await click('sub-btn-care');
  assert.equal(await page.locator('#sub-btn-care').evaluate(el => el.classList.contains('active')),true);
  assert.equal(await page.locator('#cfg-eye-shield-on').count(),1);
  const names = (await readdir(new URL('illustrations/',publicRoot), { withFileTypes: true }))
    .filter(entry => entry.isFile() && !/^pocket-jar-(empty|low|medium|full)\.webp$/.test(entry.name))
    .map(entry => entry.name);
  assert.equal(names.length,16);
  const loaded = await page.evaluate(files => Promise.all(files.map(name => new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0);
    img.onerror = () => resolve(false);
    img.src = '/illustrations/'+name;
  }))),names);
  assert.equal(loaded.filter(Boolean).length,16);
  assert.deepEqual(errors,[]);
});

test('An account must read its own revision before explicitly importing; a second account stays isolated', async t => {
  let owner = 'A';
  let revision = 101;
  let upload;
  const calls = [];
  const generationHeaders = [];
  const {page,errors} = await openFixture(t, {storage:{vroomi_logs_v1:[record(815)],vroomi_fuel_logs_v1:[
    {id:816,isoDate:day,fuelId:'g95',liters:10,baht:350}
  ]},api:(request,url) => {
    if (url.pathname === '/api/me') return {json:{configured:true,loggedIn:true,user:{id:owner,sub:owner,email:owner+'@example.invalid'}}};
    if (url.pathname !== '/api/sync') return;
    calls.push([request.method(),request.headers()['x-vroomi-owner']]);
    generationHeaders.push(request.headers()['x-vroomi-generation']);
    if (request.headers()['x-vroomi-owner'] !== owner) return {status:409,json:{ok:false,error:'account_changed'}};
    if (request.method() === 'GET') return {json:{ok:true,accountId:owner,owner,updatedAt:revision,payload:{}}};
    upload = request.postDataJSON();
    if (revision === 101) {
      revision++;
      return {status:409,json:{ok:false,error:'stale_revision',owner,updatedAt:revision,payload:{}}};
    }
    return {json:{ok:true,owner,updatedAt:++revision,payload:upload.payload,conflicts:[]}};
  }});
  await page.locator('#trust-import-modal').waitFor({state:'visible'});
  assert.deepEqual(calls, [['GET','A']]);
  assert.match(await page.locator('#trust-import-summary').textContent(), /2/);
  await page.locator('#trust-import-accept').click();
  await page.locator('#trust-import-modal').waitFor({state:'hidden'});
  assert.equal(upload.baseUpdatedAt,102);
  assert.equal(upload.payload.logs[0].id,815);
  assert.equal(upload.payload.fuelLogs[0].id,816);
  assert.deepEqual(calls,[['GET','A'],['POST','A'],['POST','A']]);
  owner = 'B';
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => localStorage.getItem('vroomi_trust_active_v1') === 'account:B');
  await page.locator('#tab-btn-history').click();
  assert.equal(await page.locator('[data-edit="815"]').count(),0);
  assert.equal(await page.locator('#trust-import-modal').isVisible(),false);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_logs_v1'))[0].id),815);
  assert.ok(generationHeaders.every(value => value === undefined));
  assert.deepEqual(errors, []);
});

test('Privacy Center starts consent off and uses typed deletion after offering a cloud backup', async t => {
  let loggedIn = true;
  let lastEventId = 0;
  let granted = false;
  let deleted = false;
  const ledger = [record(815)];
  const storage = {'vroomi_first_log_dismissed:account:A':'1','vroomi_first_log_dismissed:account:B':'1'};
  const {page,errors} = await openFixture(t,{storage,api:(request,url) => {
    if (url.pathname === '/api/me') return {json:{configured:true,loggedIn,user:loggedIn?{id:'A',sub:'A'}:null}};
    if (url.pathname === '/api/oil-prices') return;
    if (request.headers()['x-vroomi-owner'] !== 'A') return {status:409,json:{ok:false,error:'account_changed'}};
    if (url.pathname === '/api/sync') return {json:{ok:true,accountId:'A',owner:'A',updatedAt:123,payload:{logs:ledger}}};
    if (url.pathname === '/api/account/privacy') {
      const body = request.postDataJSON();
      if (body.action === 'set') {
        assert.equal(body.expectedEventId,lastEventId);
        assert.equal(body.version,'marketing-email-v1');
        granted = body.granted;
        lastEventId++;
      }
      return {json:{ok:true,owner:'A',consent:{granted,lastEventId,version:'marketing-email-v1',
        wording:'ข้อความทดสอบ',updatedAt:lastEventId?Date.now():null},events:[]}};
    }
    if (url.pathname === '/api/account/delete') {
      assert.deepEqual(request.postDataJSON(),{confirm:'DELETE_VROOMI_ACCOUNT'});
      deleted = true;
      loggedIn = false;
      return {json:{ok:true,owner:'A',deleted:true}};
    }
  }});
  await page.locator('#privacy-center-open').click();
  await page.waitForFunction(() => !document.querySelector('#privacy-marketing').disabled);
  const consent = page.locator('#privacy-marketing');
  assert.equal(await consent.isChecked(),false);
  assert.equal(lastEventId,0);
  await consent.click();
  await page.waitForFunction(() => document.querySelector('#privacy-marketing').checked && !document.querySelector('#privacy-marketing').disabled);
  await consent.click();
  await page.waitForFunction(() => !document.querySelector('#privacy-marketing').checked && !document.querySelector('#privacy-marketing').disabled);
  assert.equal(lastEventId,2);
  await page.locator('#privacy-delete').click();
  const submit = page.locator('#trust-delete-submit');
  const field = page.locator('#trust-delete-confirm');
  await field.fill('ลบบัญชี ');
  assert.equal(await submit.isEnabled(),false);
  const backup = page.waitForEvent('download');
  await page.locator('#trust-delete-export').click();
  const backupFile = await backup;
  assert.equal(backupFile.suggestedFilename(),'vroomi-cloud-backup.json');
  assert.equal(JSON.parse(await readFile(await backupFile.path(),'utf8')).logs[0].id,815);
  assert.equal(deleted,false);
  await field.fill('ลบบัญชี');
  const reloaded = page.waitForEvent('framenavigated', frame => frame === page.mainFrame());
  await submit.click();
  await reloaded;
  await page.waitForFunction(() => document.querySelector('#inp-date')?.value && localStorage.getItem('vroomi_trust_active_v1') === 'guest');
  assert.equal(deleted,true);
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_first_log_dismissed:account:A')),null);
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_first_log_dismissed:account:B')),'1');
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_trust_scope_v1:account:A:vroomi_logs_v1')),null);
  assert.deepEqual(errors,[]);
});


test('Driver tools home opens airport sheet with two cards and safe missing-live fallback', async t => {
  const {page,errors} = await openFixture(t);
  await page.locator('#tab-btn-tools').click();
  assert.equal(await page.locator('#driver-tools-home').isVisible(), true);
  assert.equal(await page.locator('#driver-tools-home > div > button').count(), 4);
  await page.locator('#driver-hotspots-open').click();
  assert.equal(await page.locator('#driver-hotspots-dialog').isVisible(), true);
  assert.equal(await page.locator('#driver-hotspots-air article').count(), 2);
  const airOfflineText = await page.locator('#driver-hotspots-air').innerText();
  assert.match(airOfflineText, /ช่วงพีคตอนนี้|พีคถัดไป \d{2}:\d{2}/);
  assert.doesNotMatch(airOfflineText, /ยังไม่มีข้อมูลสด/);
  await page.locator('#driver-hotspots-events-tab').click();
  assert.match(await page.locator('#driver-hotspots-events').innerText(), /ยังไม่มีงาน/);
  await page.locator('#driver-hotspots-dialog .driver-dialog-close').click();
  await page.locator('#driver-vehicle-open').click();
  assert.ok(await page.isVisible('#care-km-list'));
  await page.click('#sub-btn-oil');
  assert.equal(await page.locator('#sub-panel-oil').isVisible(), true);
  await page.locator('#sub-btn-care').click();
  assert.equal(await page.locator('#sub-panel-care').isVisible(), true);
  assert.equal(await page.locator('#care-prb-date').count(), 1);
  assert.deepEqual(errors, []);
});

test('Charter quote reflects settings and return trip, never changes historic records', async t => {
  const config = {price:35,eff:14,wearRate:1.5,includeWear:true};
  const existingShift = record(100);
  const {page,errors} = await openFixture(t,{viewport:{width:320,height:568},storage:{
    vroomi_cfg_v1:config,
    vroomi_logs_v1:[existingShift]
  }});
  await page.context().grantPermissions(['clipboard-read','clipboard-write'], {origin});
  const savedData = () => page.evaluate(() => ({
    history: localStorage.getItem('vroomi_logs_v1'),
    config: localStorage.getItem('vroomi_cfg_v1')
  }));
  const before = await savedData();
  await page.locator('#tab-btn-tools').click();
  assert.ok((await page.locator('#driver-fare-open').boundingBox()).height >= 144);
  await page.locator('#driver-fare-open').click();
  const sheet = page.locator('#driver-fare-dialog .driver-tool-sheet');
  const bounds = await sheet.boundingBox();
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 568);
  assert.ok(await sheet.evaluate(el => el.scrollHeight >= el.clientHeight));
  await page.locator('#driver-fare-km').fill('100');
  await page.locator('#driver-fare-extra').fill('100');
  await page.locator('#driver-fare-profit').fill('500');
  assert.equal(await page.locator('#driver-fare-total').innerText(),'฿1,000');
  const details = page.locator('#driver-fare-breakdown');
  assert.match(await details.innerText(), /฿250[\s\S]*฿150[\s\S]*35 บาท\/ลิตร[\s\S]*14 กม\.\/ลิตร/);
  await page.locator('#driver-fare-copy').click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /เที่ยวเดียว[\s\S]*฿1,000/);
  await page.locator('#driver-fare-return').click();
  assert.equal(await page.locator('#driver-fare-total').innerText(),'฿1,400');
  await page.locator('#driver-fare-copy').click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /ไป-กลับ[\s\S]*฿1,400/);
  assert.deepEqual(await savedData(),before);
  assert.deepEqual(errors,[]);
});

test('Vehicle care keeps Buddhist calendar dates, tax copy and maintenance through reload', async t => {
  const {page,errors} = await openFixture(t,{storage:{vroomi_logs_v1:[record(101,{km:12500})]}});
  const openCare = async () => {
    await page.locator('#tab-btn-tools').click();
    await page.locator('#driver-vehicle-open').click();
    await page.locator('#sub-btn-care').click();
  };
  await openCare();
  await page.click('#sc-tab-docs');
  for (const [id,days,date] of [['prb',25,'2027-01-05'],['ins',75,'2027-02-24']]) {
    await page.locator(`#care-${id}-date + button`).click();
    assert.match(await page.locator('#vdp-month-label').innerText(), /ธันวาคม 2569/);
    await page.locator(`[data-vdp-add="${days}"]`).click();
    await page.locator('#vdp-btn-confirm').click();
    assert.equal(await page.locator(`#care-${id}-date`).inputValue(),date);
    assert.match(await page.locator(`#care-${id}-date + button`).innerText(), /2570/);
  }
  await page.locator('#btn-copy-prb-to-tax').click();
  assert.equal(await page.locator('#care-tax-date').inputValue(),'2027-01-05');
  await page.click('#sc-tab-service');
  const oil = page.locator('#care-km-list > div').filter({has:page.locator('[data-care-reset="oil"]')});
  assert.match(await oil.innerText(),/ถึงรอบเช็กแล้ว/);
  await oil.locator('.sc-more').click();
  await oil.locator('[data-care-reset="oil"]').click();
  await submitCare(page);
  assert.match(await oil.innerText(),/เหลืออีก 10,000 กม\./);
  await page.reload();
  await openCare();
  assert.equal(await page.locator('#care-prb-date').inputValue(),'2027-01-05');
  assert.equal(await page.locator('#care-ins-date').inputValue(),'2027-02-24');
  assert.equal(await page.locator('#care-tax-date').inputValue(),'2027-01-05');
  assert.match(await oil.innerText(),/เหลืออีก 10,000 กม\./);
  assert.deepEqual(errors,[]);
});

test('Vehicle card on EV still opens charging, care and SOS panels', async t => {
  const {page,errors} = await openFixture(t,{storage:{vroomi_cfg_v1:{fuelId:'ev_home',price:4.5,eff:6}}});
  await page.locator('#tab-btn-tools').click();
  await page.locator('#driver-vehicle-open').click();
  assert.ok(await page.isVisible('#care-km-list'));
  await page.click('#sub-btn-fuellog');
  assert.equal(await page.locator('#sub-btn-oil').isVisible(),false);
  assert.equal(await page.locator('#sub-panel-fuellog').isVisible(),true);
  await page.locator('#sub-btn-care').click();
  assert.equal(await page.locator('#sub-panel-care').isVisible(),true);
  await page.locator('#sub-btn-sos').click();
  assert.equal(await page.locator('#sub-panel-sos').isVisible(),true);
  await page.locator('#driver-vehicle-back').click();
  assert.equal(await page.locator('#driver-vehicle-open').evaluate(el => document.activeElement === el),true);
  assert.deepEqual(errors,[]);
});

test('Hotspots opens driving directions for both airports and a verified event', async t => {
  const {page,errors} = await openFixture(t);
  const context = page.context();
  const venue = 'อิมแพ็ค เมืองทองธานี';
  await context.route('**/data/hotspots.json', route => route.fulfill({json:{
    airports: [],
    events: [
      {date:day, venue, title:'คอนเสิร์ตตัวอย่าง', endTime:'22:30', verified:true},
      {date:day, venue, title:'งานยังไม่ยืนยัน', endTime:'22:30', verified:false}
    ]
  }}));
  await context.route('https://www.google.com/maps/dir/**', route => route.fulfill({body:'Directions fixture'}));
  await page.locator('#tab-btn-tools').click();
  await page.locator('#driver-hotspots-open').click();
  const dialog = page.locator('#driver-hotspots-dialog');
  assert.equal(await dialog.locator('.driver-dialog-close').evaluate(el => document.activeElement === el),true);
  const openMap = async (link, destination) => {
    const [popup] = await Promise.all([page.waitForEvent('popup'),link.click()]);
    await popup.waitForLoadState('domcontentloaded');
    const url = new URL(popup.url());
    assert.equal(url.origin,'https://www.google.com');
    assert.equal(url.pathname,'/maps/dir/');
    assert.equal(url.searchParams.get('api'),'1');
    assert.equal(url.searchParams.get('travelmode'),'driving');
    assert.equal(url.searchParams.get('dir_action'),'navigate');
    assert.equal(url.searchParams.get('destination'),destination);
    await popup.close();
  };
  const airportCard = code => page.locator('#driver-hotspots-air article').filter({hasText:code});
  assert.equal(await page.locator('#driver-weather-card label').count(), 0);
  assert.equal(await airportCard('BKK').locator('.driver-aot-link').count(), 0);
  assert.equal(await airportCard('DMK').locator('.driver-aot-link').count(), 0);
  // Fixture clock is 2026-12-11T15:00:00Z = 22:00 Asia/Bangkok: BKK is inside 21:00–00:00 peak, DMK is past 19:00–22:00 -> next 06:00
  assert.match(await airportCard('BKK').innerText(), /🟢 ช่วงพีคตอนนี้/);
  assert.match(await airportCard('DMK').innerText(), /⏳ พีคถัดไป 06:00/);
  assert.equal(await airportCard('BKK').locator('.airport-peak-chip').count(), 3);
  assert.equal(await airportCard('BKK').locator('.airport-peak-chip.active').count(), 1);
  assert.equal(await airportCard('DMK').locator('.airport-peak-chip.next').count(), 1);
  assert.doesNotMatch(await page.locator('#driver-hotspots-air').innerText(), /ยังไม่มีข้อมูลสด|เวลาคนออก/);
  assert.match(await page.locator('#driver-hotspots-air').innerText(), /ช่วงเวลาพีคแนะนำโดยประมาณ ไม่ใช่ตารางเที่ยวบินสดจากสนามบิน/);
  await openMap(airportCard('BKK').locator('.driver-map-link'),'สนามบินสุวรรณภูมิ');
  await openMap(airportCard('DMK').locator('.driver-map-link'),'สนามบินดอนเมือง');
  await page.locator('#driver-hotspots-events-tab').click();
  const event = page.locator('#driver-hotspots-events article');
  await event.getByRole('heading',{name:'คอนเสิร์ตตัวอย่าง'}).waitFor();
  assert.equal(await event.count(),1);
  assert.match(await event.innerText(),/22:30/);
  await openMap(event.locator('.driver-map-link'),venue);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(),false);
  assert.equal(await page.locator('#driver-hotspots-open').evaluate(el => document.activeElement === el),true);
  assert.deepEqual(errors,[]);
});

test('Installed shortcuts open the requested panels without exposing Care or Plus', async t => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', publicRoot), 'utf8'));
  const panels = new Map([
    ['/?action=today', '#view-today'],
    ['/?action=fuel', '#sub-panel-fuellog #fl-form-wrap'],
    ['/?action=summary', '#view-history [data-filter="month"].active']
  ]);
  assert.equal(manifest.start_url, '/');
  assert.deepEqual(manifest.shortcuts.map(s => s.name), ['📝 จดยอดวันนี้','⛽ จดเติมน้ำมัน','📊 สรุปยอด']);
  const legacy = new Map([
    ['/?shortcut=today', '#view-today'],
    ['/?shortcut=summary', '#view-history [data-filter="month"].active'],
    ['/?shortcut=fuel', '#sub-panel-fuellog']
  ]);
  assert.deepEqual(manifest.shortcuts.map(s => s.url), [...panels.keys()]);
  for (const [url, panel] of [...panels, ...legacy]) {
    const {page, errors} = await openFixture(t, {query:new URL(url, origin).search});
    await page.locator(panel).waitFor({state:'visible'});
    if (url === '/?action=fuel') {
      const amount=await page.locator('#inp-fl-baht').boundingBox();
      assert.ok(amount.y>=0 && amount.y+amount.height<=page.viewportSize().height);
    }
    assert.equal(await page.locator('a[href="/care"], a[href*="vroomi-care"]').count(), 0);
    assert.equal(await page.locator('#plus-history-actions').isVisible(), false);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('One-tap fuel entry below prices preserves drafts, header and existing vehicle menu', async t => {
  const {page,errors}=await openFixture(t,{storage:{vroomi_logs_v1:[record(72)]}});
  const fuel=page.getByRole('button',{name:'เติมน้ำมัน',exact:true});
  assert.equal(await fuel.locator('img[src="/icons/icon-fuel.webp"]').count(), 1);
  for (const width of [320,360,390]) for (const dark of [false,true]) {
    await page.setViewportSize({width,height:740});
    await page.evaluate(d=>document.body.classList.toggle('dark-mode',d),dark);
    const b=await fuel.boundingBox(), bar=await page.locator('#global-utility-bar').boundingBox();
    assert.ok(b.width>=44 && b.height>=44 && b.x>=0 && b.x+b.width<=width);
    assert.ok(b.y>=bar.y+bar.height && b.y+b.height<740);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await fuel.evaluate(el=>getComputedStyle(el).position),'static');
  }
  await page.setViewportSize({width:320,height:640});
  await page.fill('#inp-payout','865');
  await fuel.click();
  await page.waitForSelector('#sub-panel-fuellog #fl-form-wrap');
  const amount=await page.locator('#inp-fl-baht').boundingBox();
  assert.ok(amount.y>=0 && amount.y+amount.height<=640);
  assert.ok(await page.isHidden('#driver-tools-home'));
  assert.ok(await page.isHidden('#sub-panel-sos'));
  await page.fill('#inp-fl-baht','432');
  await page.click('#tab-btn-today');
  assert.equal(await page.inputValue('#inp-payout'),'865');
  await fuel.click();
  assert.equal(await page.inputValue('#inp-fl-baht'),'432');
  await page.click('#btn-fl-cancel');
  await page.click('#driver-vehicle-back');
  await page.click('#driver-vehicle-open');
  await page.click('#sub-btn-fuellog');
  assert.ok(await page.isVisible('#btn-fl-toggle-form'));
  assert.deepEqual(errors,[]);
});

test('Unknown PWA action stays on Today and the existing EV form stays in EV mode', async t=>{
  const {page,errors}=await openFixture(t,{query:'?action=other',storage:{vroomi_cfg_v1:{fuelId:'ev_dc'}}});
  assert.ok(await page.isVisible('#view-today'));
  await page.click('#btn-today-fuel');
  assert.match(await page.innerText('#fl-form-title'),/ชาร์จไฟ/);
  assert.ok(await page.isHidden('#fl-date-row'));
  assert.equal((await costStored(page,'cfg')).fuelId,'ev_dc');
  assert.deepEqual(errors,[]);
});

test('Plus Coach independently selects calendar months and the all-time filter, including tax changes', async t => {
  const {page, errors} = await openFixture(t, {
    query:'?shortcut=summary&plus=preview',
    storage:{vroomi_logs_v1:[record(2), record(1, {
      isoDate:'2026-11-30', payout:600, net:495, cashFlow:495
    })]}
  });
  for (const [selector, amount, expectedPeriod] of [
    [null, 395, /ธันวาคม 2569/],
    ['[data-step="-1"]', 495, /พฤศจิกายน 2569/],
    ['[data-mode="all"]', 890, /ทั้งหมด/]
  ]) {
    await page.locator('#plus-coach-open').click();
    if (selector) await page.locator('#plus-coach-range '+selector).click();
    assert.equal(await page.locator('#sum-total-net').textContent(), '฿395');
    assert.match(await page.locator('#plus-coach-period').textContent(), expectedPeriod);
    if (!await page.locator('#plus-tax-rate').isVisible()) {
      await page.locator('#plus-coach .plus-tax-box summary').click();
    }
    await page.locator('#plus-tax-rate').selectOption('50');
    assert.match(await page.locator('#plus-tax-result').textContent(), /ผลเทียบเบื้องต้น/);
    assert.match(await page.locator('#plus-tax-result').textContent(), /หักเหมา 50% ≈/);
    assert.equal(await page.locator("#plus-coach-verdict p").first().textContent(), "กำไรสุทธิ ฿"+amount);
    assert.equal(await page.locator('#plus-coach-metrics .plus-metric-value').last().textContent(), '฿'+amount);
    await page.keyboard.press('Escape');
  }
  await page.click('#btn-cal-prev');
  assert.equal(await page.textContent('#sum-total-net'),'฿495');
  await page.click('#plus-coach-open');
  assert.match(await page.textContent('#plus-coach-period'),/ทั้งหมด/);
  await page.keyboard.press('Escape');
  await page.click('[data-filter="all"]');
  assert.equal(await page.textContent('#sum-total-net'),'฿890');
  assert.deepEqual(errors, []);
});

test('First-log banner dismissal survives reload without hiding the hint or creating history', async t => {
  const {page,errors} = await openFixture(t);
  await page.click('#first-log-dismiss');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#first-log-hint');
  assert.equal(await page.isVisible('#first-log-banner'),false);
  assert.equal(await page.isVisible('#first-log-example'),true);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]').length),0);
  assert.deepEqual(errors,[]);
});

test('First-log preview restores a bill draft, tip and original calculation in Plus preview', async t => {
  const {page,errors} = await openFixture(t,{query:'?plus=preview'});
  await page.click('#mode-btn-bill');
  await page.fill('#inp-payout','751.25');
  await page.fill('#inp-bill','175');
  await page.click('#btn-toggle-tip');
  await page.fill('#inp-tip','22');
  await page.click('#btn-tip-add-custom');
  const snapshot = () => page.evaluate(() => ({
    calc:window.__VROOMI_LAST_CALC__, draft:sessionStorage.getItem('vroomi_shift_form_v2'),
    tips:localStorage.getItem('vroomi_tip_draft_v1')
  }));
  const before = await snapshot();
  assert.equal(before.calc.tip,22);
  assert.equal(before.calc.energyCost,175);
  await page.click('#first-log-example');
  const sample = await snapshot();
  assert.equal(sample.calc.tip,0);
  assert.equal(sample.draft,before.draft);
  assert.equal(sample.tips,before.tips);
  await page.click('#first-log-example');
  assert.deepEqual(await snapshot(),before);
  assert.equal(await page.isVisible('#inp-bill'),true);
  await page.click('#first-log-example');
  await page.click('#entry-kind-quick');
  await page.click('#entry-kind-shift');
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(errors,[]);
});

for (const cfg of [
  {fuelId:'ev_home',price:4.5,eff:6},
  {fuelId:'lpg',price:15.8,eff:10,dualFuelOn:true,secondaryFuelId:'g95',secondaryPct:10}
]) {
  test('Repeated sample matches a manually entered shift with wear and rent for ' + cfg.fuelId, async t => {
    const {page,errors} = await openFixture(t,{storage:{vroomi_cfg_v1:{
      ...cfg,manualPrice:true,includeWear:true,wearRate:0.5,rentalOn:true,rentalAmt:150
    }}});
    const calc = () => page.evaluate(() => window.__VROOMI_LAST_CALC__);
    await page.click('#first-log-example');
    const sample = await calc();
    assert.equal(sample.dayRental,150);
    assert.equal(sample.wearCost,50);
    assert.equal(sample.payout,600);
    assert.equal(sample.km,100);
    assert.ok(sample.energyCost > 0);
    await page.click('#first-log-example');
    await page.click('#first-log-example');
    assert.deepEqual(await calc(),sample);
    await page.click('#first-log-example');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('vroomi_shift_form_v2')),null);
    await page.fill('#inp-payout','600');
    await page.fill('#inp-km','100');
    assert.deepEqual(await calc(),sample);
    assert.deepEqual(errors,[]);
  });
}

test('Customer offer uses exact 2/5 thresholds, rounds counter up and preserves the original quote', async t => {
  const {page,errors} = await openFixture(t, {storage:{
    vroomi_cfg_v1:{price:35,eff:14,wearRate:1.5,includeWear:false}, vroomi_logs_v1:[record(100)]
  }});
  const field = id => page.locator('#driver-' + id);
  const snapshot = () => page.evaluate(() => ['vroomi_cfg_v1','vroomi_logs_v1'].map(k => localStorage.getItem(k)));
  const before = await snapshot();
  await page.click('#tab-btn-tools');
  await field('fare-open').click();
  await field('fare-km').fill('100');
  await field('fare-extra').fill('12');
  await field('fare-profit').fill('300');
  assert.equal(await field('fare-total').innerText(), '฿712');
  await field('offer-mode').click();
  assert.equal(await field('fare-copy').isVisible(), false);
  assert.equal(await field('fare-profit').isVisible(), false);
  assert.equal(await field('offer-results').isVisible(), false);
  for (const [offer,level,counter] of [['912','green',null], ['911.99','yellow','฿950'],
    ['612','yellow','฿950'], ['611.99','red','฿950'], ['400','red','฿950']]) {
    await field('offer-price').fill(offer);
    assert.equal(await field('offer-verdict').getAttribute('data-level'),level);
    assert.equal(await field('counter').isVisible(),!!counter);
    if (counter) assert.equal(await field('counter-price').innerText(),counter);
    if (offer === '911.99') assert.equal(await field('offer-average').innerText(),'< 5.00');
  }
  assert.equal(await field('offer-net').innerText(),'-฿12.00');
  assert.equal(await field('offer-average').innerText(),'-0.12');
  await field('fare-return').click();
  assert.equal(await field('counter-price').innerText(),'฿1,900');
  assert.equal(await field('offer-net').innerText(),'-฿412.00');
  assert.equal(await field('offer-average').innerText(),'-2.06');
  await field('fare-extra').fill('0');
  assert.equal(await field('counter-price').innerText(),'฿1,800');
  await field('fare-oneway').click();
  assert.equal(await field('counter-price').innerText(),'฿900');
  for (const invalid of ['-1','']) {
    await field('offer-price').fill(invalid);
    assert.equal(await field('offer-results').isVisible(),false);
  }
  await field('quote-mode').click();
  assert.equal(await field('fare-total').innerText(),'฿700');
  assert.ok(await field('fare-copy').isEnabled());
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(errors,[]);
});

test('Empty-return reminder only appears above 40 km for a one-way offer', async t => {
  const {page,errors} = await openFixture(t);
  await page.click('#tab-btn-tools');
  await page.click('#driver-fare-open');
  const note = page.locator('#driver-return-note');
  await page.fill('#driver-fare-km','41');
  assert.equal(await note.isVisible(),false);
  await page.click('#driver-offer-mode');
  await page.fill('#driver-offer-price','350');
  for (const [km,visible] of [['0',false],['39.9',false],['40',false],['40.1',true]]) {
    await page.fill('#driver-fare-km',km);
    assert.equal(await note.isVisible(),visible);
    assert.equal(await page.isVisible('#driver-offer-results'),km !== '0');
  }
  await page.click('#driver-fare-return');
  assert.equal(await note.isVisible(),false);
  await page.click('#driver-fare-oneway');
  assert.ok(await note.isVisible());
  await page.click('#driver-quote-mode');
  assert.equal(await note.isVisible(),false);
  assert.deepEqual(errors,[]);
});

test('Customer offer uses the current dual-fuel blend and charges wear once', async t => {
  const {page,errors} = await openFixture(t,{storage:{vroomi_cfg_v1:{
    fuelId:'lpg',price:15.8,manualPrice:true,eff:10,dualFuelOn:true,secondaryFuelId:'g95',
    secondaryPct:20,secondaryEff:12,includeWear:true,wearRate:0.5
  }}});
  await page.fill('#inp-payout','600');
  await page.fill('#inp-km','100');
  const {energyCost} = await page.evaluate(() => window.__VROOMI_LAST_CALC__);
  await page.click('#tab-btn-tools');
  await page.click('#driver-fare-open');
  await page.click('#driver-offer-mode');
  await page.fill('#driver-offer-price','600');
  await page.fill('#driver-fare-km','100');
  assert.equal(await page.innerText('#driver-offer-net'),'฿' + (600 - energyCost - 50).toFixed(2));
  assert.deepEqual(errors,[]);
});

async function checkMobileLayout(page, screen) {
  const problems = await page.evaluate(async () => {
    await document.fonts.ready;
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth) problems.push('page');
    const controls = document.querySelectorAll('button,input,.cozy-card,.driver-tool-sheet,#modal-vehicle-scroll,#shift-amounts label,.plus-dialog[open],[data-oil-fuel] span');
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      const outside = r.left < -1 || r.right > innerWidth + 1;
      // The mascot has an intentionally offset energy badge.
      const clipped = el.id !== 'btn-mascot-tap' && (el.scrollWidth > el.clientWidth + 1 ||
        (el.matches('button') && el.scrollHeight > el.clientHeight + 1));
      if (outside || clipped) problems.push(el.id || el.className || el.tagName);
    }
    for (const row of document.querySelectorAll('nav,.liquid-group,.fare-modes,[role="group"],#shift-amounts,#driver-tools-home > div')) {
      const children = [...row.children].filter(el => el.offsetWidth && !el.matches('.liquid-indicator'));
      for (let i = 0; i < children.length; ++i) {
        const a = children[i].getBoundingClientRect();
        for (const sibling of children.slice(i+1)) {
          const b = sibling.getBoundingClientRect();
          if (Math.min(a.right,b.right) > Math.max(a.left,b.left)+1 &&
              Math.min(a.bottom,b.bottom) > Math.max(a.top,b.top)+1) problems.push('overlap ' + sibling.id);
        }
      }
    }
    return problems;
  });
  assert.deepEqual(problems,[],screen + ' ' + problems.join(', '));
}

for (const width of [375,382,390]) {
  for (const [size,scale] of [['sm',1],['md',1.1],['lg',1.18]]) {
    test('Font setting ' + size + ' persists and fits ' + width + 'px across screens and dialogs', async t => {
      const {page,errors} = await openFixture(t,{query:width === 382 ? '?plus=preview' : '',viewport:{width,height:812},storage:{
        vroomi_cfg_v1:{eff:14,customKey:'keep'}, vroomi_logs_v1:[record(815)]
      }});
      const font = selector => page.locator(selector).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
      const history = await page.evaluate(() => localStorage.vroomi_logs_v1);
      await page.click('#btn-open-vehicle');
      const choice = page.locator('[data-font-sz="' + size + '"]');
      await choice.click();
      assert.equal(await choice.getAttribute('aria-pressed'),'true');
      assert.equal(await font('html'),16 * scale);
      assert.ok(Math.abs(await font('#modal-vehicle h2') - 18 * scale) < .01);
      await checkMobileLayout(page,'settings');
      await page.reload();
      await page.waitForSelector('html.vroomi-font-' + size);
      const config = await page.evaluate(() => JSON.parse(localStorage.vroomi_cfg_v1));
      assert.equal(config.fontScale,size);
      assert.equal(config.customKey,'keep');
      assert.equal(config.eff,14);
      assert.equal(await page.evaluate(() => localStorage.vroomi_logs_v1),history);
      assert.ok(Math.abs(await font('#tab-btn-today') - 11 * scale) < .01);
      await checkMobileLayout(page,'today');
      await page.click('#btn-timer-start');
      await page.click('#btn-timer-pause');
      await checkMobileLayout(page,'paused timer');
      await page.click('#btn-timer-stop');
      await page.click('#mode-btn-bill');
      await checkMobileLayout(page,'bill');
      await page.click('#entry-kind-quick');
      await checkMobileLayout(page,'quick');
      await page.click('#tab-btn-history');
      await checkMobileLayout(page,'summary');
      if (width === 382) {
        for (const id of ['plus-coach-open','plus-print-open']) {
          await page.click('#' + id);
          await checkMobileLayout(page,id);
          await page.keyboard.press('Escape');
        }
      }
      await page.click('#tab-btn-tools');
      await checkMobileLayout(page,'tools');
      await page.click('#driver-fare-open');
      assert.ok(Math.abs(await font('#driver-fare-title') - 16 * scale) < .01);
      await checkMobileLayout(page,'quote');
      await page.click('#driver-offer-mode');
      await page.fill('#driver-offer-price','600');
      await page.fill('#driver-fare-km','100');
      await checkMobileLayout(page,'offer');
      await page.keyboard.press('Escape');
      await page.click('#driver-hotspots-open');
      await checkMobileLayout(page,'hotspots');
      await page.keyboard.press('Escape');
      await page.click('#driver-vehicle-open');
      for (const panel of ['oil','fuellog','care','sos']) {
        await page.click('#sub-btn-' + panel);
        await checkMobileLayout(page,panel);
      }
      assert.deepEqual(errors,[]);
    });
  }
}

test('Legacy device font is a read-only fallback and malformed settings use normal size', async t => {
  const {page} = await openFixture(t,{storage:{vroomi_font_size_v1:'md'}});
  await page.waitForSelector('html.vroomi-font-md');
  await page.click('#btn-open-vehicle');
  await page.click('[data-font-sz="lg"]');
  assert.equal(await page.evaluate(() => localStorage.vroomi_font_size_v1),'md');
  await page.evaluate(() => localStorage.vroomi_cfg_v1 = JSON.stringify({fontScale:'unexpected'}));
  await page.reload();
  await page.waitForSelector('html.vroomi-font-sm');
});

test('Account font reacts to cloud reads and sends an owner-scoped preference edit', async t => {
  let revision = 100;
  const {page,errors} = await openFixture(t,{api:(request,url) => {
    if (url.pathname === '/api/me') return {json:{configured:true,loggedIn:true,user:{id:'A',sub:'A'}}};
    if (url.pathname !== '/api/sync') return;
    const payload = request.method() === 'GET' ? {config:{fontScale:'lg',eff:13}} : request.postDataJSON().payload;
    return {json:{ok:true,accountId:'A',owner:'A',payload,updatedAt:++revision,conflicts:[]}};
  }});
  await page.waitForSelector('html.vroomi-font-lg');
  await page.click('#btn-open-vehicle');
  const sent = page.waitForRequest(req => req.url().endsWith('/api/sync') && req.method() === 'POST' &&
    req.postDataJSON().payload.config.fontScale === 'md');
  await page.click('[data-font-sz="md"]');
  const request = await sent;
  assert.equal(request.headers()['x-vroomi-owner'],'A');
  const body = request.postDataJSON();
  assert.equal(body.payload.config.eff,13);
  assert.deepEqual(body.edits.find(edit => edit.path[1] === 'fontScale'),{
    path:['config','fontScale'],from:{present:true,value:'lg'},to:{present:true,value:'md'}
  });
  assert.deepEqual(errors,[]);
});

const monthlyConfig = {rentalOn:true,rentalMode:'monthly',rentalMonthlyAmt:10000,rentalAmt:333};
const novemberShift = record(610,{isoDate:'2026-11-30',payout:20105,net:20000,cashFlow:20000});
const novemberTargets = {monthlyInstTarget:10000,monthlyTaxTarget:0};

async function saveInstallment(page, amount) {
  await page.click('#btn-open-vehicle');
  await page.fill('#cfg-rental-monthly-amt',String(amount));
  await page.click('#btn-save-vehicle');
  await page.waitForSelector('#modal-vehicle',{state:'hidden'});
}

test('AUD-02 December changes preserve November targets, daily deductions, net and original shifts', async t => {
  const {page,errors} = await openFixture(t,{query:'?shortcut=summary',storage:{
    vroomi_cfg_v1:monthlyConfig, vroomi_logs_v1:[novemberShift,record(611)],
    vroomi_daily_fixed_v1:{'2026-11-30':333,'2026-12-11':333}
  }});
  const ledger = () => page.evaluate(() => [localStorage.vroomi_logs_v1,localStorage.vroomi_daily_fixed_v1]);
  const original = await ledger();
  const checkNovember = async () => {
    assert.match(await page.textContent('#inst-fixed-breakdown'),/ค่างวด ฿10,000/);
    assert.equal(await page.textContent('#inst-true-net'),'+฿10,000');
    assert.equal(await page.textContent('#sum-total-net'),'฿19,667');
  };
  await page.click('#btn-cal-prev');
  await checkNovember(); // Legacy fallback, before the first snapshot.
  for (const value of [15000,16000]) {
    await saveInstallment(page,value);
    await checkNovember();
    await page.click('#btn-cal-next');
    assert.ok((await page.textContent('#inst-fixed-breakdown')).includes(value.toLocaleString('en-US')));
    await page.click('#btn-cal-prev');
  }
  await page.reload();
  await page.click('#btn-cal-prev');
  await checkNovember();
  const snapshots = () => page.evaluate(() => JSON.parse(localStorage.vroomi_cfg_v1).monthlyFixedByMonth);
  assert.deepEqual(await snapshots(),{'2026-11':novemberTargets});
  // Bangkok has entered January while UTC is still December.
  await page.clock.setFixedTime(new Date('2026-12-31T17:01:00Z'));
  await saveInstallment(page,18000);
  assert.deepEqual(await snapshots(),{'2026-11':novemberTargets,'2026-12':{...novemberTargets,monthlyInstTarget:16000}});
  assert.deepEqual(await ledger(),original);
  assert.deepEqual(errors,[]);
});

test('AUD-02 preserves tax, zero targets and disabled installments across toggles', async t => {
  const {page,errors} = await openFixture(t,{query:'?shortcut=summary',storage:{
    vroomi_cfg_v1:{...monthlyConfig,taxInsOn:true,taxPrbYr:600,taxRegYr:1400,taxInsYr:10000,
      monthlyFixedByMonth:{'2026-10':{monthlyInstTarget:0,monthlyTaxTarget:0}}},
    vroomi_logs_v1:[novemberShift,record(612,{isoDate:'2026-10-01'})],
    vroomi_daily_fixed_v1:{'2026-11-30':333},vroomi_daily_tax_v1:{'2026-11-30':33}
  }});
  await page.click('#btn-open-vehicle');
  await page.uncheck('#cfg-rental-on');
  await page.uncheck('#cfg-tax-on');
  await page.click('#btn-save-vehicle');
  assert.equal(await page.isVisible('#monthly-installment-card'),false);
  await page.click('#btn-cal-prev');
  assert.match(await page.textContent('#inst-fixed-breakdown'),/฿11,000.*฿10,000.*฿1,000/);
  assert.equal(await page.textContent('#inst-true-net'),'+฿9,000');
  await page.click('#btn-cal-prev');
  assert.equal(await page.isVisible('#monthly-installment-card'),false);
  assert.deepEqual(errors,[]);
});

test('AUD-02 account retry unions offline and cloud snapshots, then reloads the old summary', async t => {
  let revision = 100;
  let cloud = {config:monthlyConfig,logs:[novemberShift]};
  const oct = {monthlyInstTarget:8000,monthlyTaxTarget:0};
  const sent = [];
  const {page,errors} = await openFixture(t,{query:'?shortcut=summary',api:(request,url) => {
    if (url.pathname === '/api/me') return {json:{configured:true,loggedIn:true,user:{id:'A',sub:'A'}}};
    if (url.pathname !== '/api/sync') return;
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      if (body.payload.config.rentalMonthlyAmt === 15000) {
        sent.push(body);
        if (sent.length === 1) {
          cloud = {logs:[novemberShift,record(613,{isoDate:'2026-09-30'})],
            config:{...monthlyConfig,monthlyFixedByMonth:{'2026-10':oct}}};
          return {status:409,json:{ok:false,error:'stale_revision',owner:'A',updatedAt:++revision,payload:cloud}};
        }
        cloud = body.payload;
        revision++;
      }
    }
    return {json:{ok:true,accountId:'A',owner:'A',payload:cloud,updatedAt:revision,conflicts:[]}};
  }});
  await page.waitForSelector('#monthly-installment-card');
  const retry = page.waitForResponse(res => res.url().endsWith('/api/sync') && sent.length === 2 && res.ok());
  await saveInstallment(page,15000);
  await retry;
  assert.deepEqual(sent[0].payload.config.monthlyFixedByMonth,{'2026-11':novemberTargets});
  assert.deepEqual(sent[1].payload.config.monthlyFixedByMonth,{
    '2026-11':novemberTargets,'2026-10':oct,'2026-09':novemberTargets
  });
  assert.ok(sent[1].edits.every(edit => edit.path[1] !== 'monthlyFixedByMonth'));
  await page.reload();
  await page.waitForSelector('#monthly-installment-card');
  await page.click('#btn-cal-prev');
  assert.equal(await page.textContent('#inst-true-net'),'+฿10,000');
  assert.deepEqual(errors,[]);
});

for (const cfg of [
  {fuelId:'lpg',price:15.8,eff:10,dualFuelOn:true,secondaryFuelId:'g95',secondaryEff:12,secondaryPct:20},
  {fuelId:'ngv',price:21,eff:14,dualFuelOn:true,secondaryFuelId:'e20',secondaryEff:15,secondaryPct:35},
  {fuelId:'ev_home',price:4.65,eff:6.2},
  {fuelId:'ev_dc',price:8.3,eff:5.8},
  {fuelId:'ev_tou',price:3.2,eff:6.5},
  {fuelId:'ev_ac',price:7,eff:6.5}
]) {
  test('AUD-08 both charter modes match automatic energy for ' + cfg.fuelId, async t => {
    const {page,errors} = await openFixture(t,{storage:{vroomi_cfg_v1:{
      ...cfg,manualPrice:true,includeWear:true,wearRate:1.5
    }}});
    const km = 73.5;
    const references = [];
    for (const distance of [km,km*2]) {
      await page.fill('#inp-km',String(distance));
      references.push(await page.evaluate(() => window.__VROOMI_LAST_CALC__));
    }
    await page.click('#tab-btn-tools');
    await page.click('#driver-fare-open');
    await page.fill('#driver-fare-km',String(km));
    await page.fill('#driver-fare-extra','45');
    await page.fill('#driver-fare-profit','500');
    for (const [i,{energyCost,wearCost,km:distance}] of references.entries()) {
      if (i) {
        await page.click('#driver-quote-mode');
        await page.click('#driver-fare-return');
      }
      const cost = energyCost + wearCost + 45;
      const perKm = (energyCost / distance).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
      const details = await page.innerText('#driver-fare-breakdown');
      assert.ok(details.includes('ค่าพลังงาน: ฿' + energyCost.toLocaleString('th-TH',{maximumFractionDigits:2})));
      assert.ok(details.includes(perKm + ' บาท/กม.'));
      assert.equal(await page.innerText('#driver-fare-total'),'฿' + Math.ceil(cost+500).toLocaleString('th-TH'));
      await page.click('#driver-offer-mode');
      await page.fill('#driver-offer-price','1100');
      assert.equal(await page.innerText('#driver-offer-net'),'฿' + (1100-cost).toFixed(2));
      assert.ok((await page.innerText('#driver-offer-costs')).includes(perKm + ' บาท/กม.'));
    }
    assert.deepEqual(errors,[]);
  });
}

const accountPrefix = 'vroomi_trust_scope_v1:account:A:';
const pendingKey = accountPrefix + 'vroomi_sync_settings_v2_pending';
function syncFixture() {
  let revision = 100;
  const posts = [];
  const api = (request, url) => {
    if (url.pathname === '/api/me') return {json:{configured:true,loggedIn:true,user:{sub:'A'}}};
    if (url.pathname !== '/api/sync') return;
    assert.equal(request.headers()['x-vroomi-owner'], 'A');
    if (request.method() === 'POST') posts.push(request.postDataJSON());
    const payload = posts.at(-1)?.payload ?? {config:{fontScale:'lg'},logs:[record(804)]};
    return {json:{ok:true,accountId:'A',owner:'A',updatedAt:++revision,payload,conflicts:[]}};
  };
  return {api, posts};
}

for (const [key,raw] of [['vroomi_logs_v1','[{"oops":'],['vroomi_cfg_v1',''],['vroomi_daily_fixed_v1','null']]) {
  test('AUD-05 quarantines ' + key + ' without writing defaults or syncing', async t => {
    const scoped = accountPrefix + key;
    const {api,posts} = syncFixture();
    const {page, errors} = await openFixture(t,{storage:{[scoped]:raw},api});
    await page.waitForSelector('#storage-warning');
    await page.fill('#inp-payout','420');
    await page.fill('#inp-km','12');
    await page.click('#btn-save-today');
    if (await page.isVisible('#btn-confirm-ok')) await page.click('#btn-confirm-ok');
    assert.equal(await page.inputValue('#inp-payout'),'420');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(950);
    await page.reload();
    await page.waitForSelector('#storage-warning');
    assert.match(await page.textContent('#storage-warning'),/อ่านข้อมูลในเครื่องไม่ได้/);
    assert.deepEqual(await page.evaluate(k => [localStorage.getItem(k),localStorage.getItem(k+'_corrupt_backup'),
      localStorage.getItem(k.split(':').at(-1)+'_corrupt_backup')],scoped),[raw,raw,null]);
    assert.deepEqual(posts,[]);
    assert.deepEqual(errors,[]);
  });
}

test('AUD-05 storage access exception is not a missing ledger', async t => {
  const {api,posts} = syncFixture();
  const key = accountPrefix + 'vroomi_logs_v1';
  const {page,errors} = await openFixture(t,{api,storage:{[key]:[record(42)]},init:() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function(k) {
      if (k.endsWith('vroomi_logs_v1')) throw new DOMException('blocked','SecurityError');
      return read.call(this,k);
    };
    window.unblockRead = () => {Storage.prototype.getItem = read;};
  }});
  await page.waitForSelector('#storage-warning');
  await page.evaluate(() => {window.unblockRead(); window.dispatchEvent(new Event('online'));});
  await page.waitForTimeout(950);
  assert.deepEqual(await page.evaluate(k => JSON.parse(localStorage.getItem(k)),key),[record(42)]);
  assert.deepEqual(posts,[]);
  assert.deepEqual(errors,[]);
});

function mockUpgrade() {
  const sw = new EventTarget();
  const reg = new EventTarget();
  reg.update = async () => {};
  reg.waiting = {postMessage: msg => {
    if (msg.type === 'VROOMI_ACTIVATE_UPDATE') window.activateRequested = true;
  }};
  sw.controller = {};
  sw.register = sw.getRegistration = async () => reg;
  Object.defineProperty(navigator,'serviceWorker',{value:sw});
}

test('AUD-06 activation restores the latest amount, custom category and label after reload', async t => {
  const {page,errors} = await openFixture(t,{init:mockUpgrade});
  await page.click('#entry-kind-quick');
  await page.click('#btn-midday-sub-exp');
  await page.click('[data-qcat="อื่นๆ"]');
  await page.fill('#inp-quick-custom-lbl','ที่จอดสนามบิน');
  await page.fill('#inp-quick-amt','98');
  await page.click('#vroomi-update-now');
  assert.equal(await page.evaluate(() => window.activateRequested),true);
  await Promise.all([page.waitForEvent('framenavigated'),page.evaluate(() => {
    document.querySelector('#inp-quick-amt').value = '109';
    navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  })]);
  await page.waitForSelector('#inp-quick-custom-lbl');
  assert.equal(await page.inputValue('#inp-quick-amt'),'109');
  assert.equal(await page.inputValue('#inp-quick-custom-lbl'),'ที่จอดสนามบิน');
  assert.equal(await page.locator('#quick-exp-cats .active').getAttribute('data-qcat'),'อื่นๆ');
  assert.deepEqual(errors,[]);
});

test('AUD-06 cannot activate an update when the draft cannot be verified', async t => {
  const {page,errors} = await openFixture(t,{init:mockUpgrade});
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (this === sessionStorage) throw new DOMException('full','QuotaExceededError');
      write.call(this,k,v);
    };
  });
  await page.fill('#inp-payout','401');
  await page.click('#vroomi-update-now');
  assert.equal(await page.evaluate(() => !!window.activateRequested),false);
  assert.equal(await page.inputValue('#inp-payout'),'401');
  assert.deepEqual(errors,[]);
});

for (const resume of ['focus','reload']) test('AUD-09 resumes quota-blocked edits on ' + resume + ' and clears pending after POST', async t => {
  const {api,posts} = syncFixture();
  const {page,errors} = await openFixture(t,{api});
  await page.waitForSelector('html.vroomi-font-lg');
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (this === localStorage && k.endsWith('vroomi_sync_settings_v2')) throw new DOMException('full','QuotaExceededError');
      write.call(this,k,v);
    };
    window.freeSpace = () => {Storage.prototype.setItem = write;};
  });
  await page.click('#btn-open-vehicle');
  await page.click('[data-font-sz="md"]');
  await page.waitForSelector('#storage-warning');
  assert.match(await page.textContent('#storage-warning'),/พื้นที่เครื่องเต็ม/);
  assert.equal(await page.evaluate(k => sessionStorage.getItem(k),pendingKey),'1');
  await page.waitForTimeout(950);
  assert.deepEqual(posts,[]);
  if (resume === 'reload') await page.reload();
  else await page.evaluate(() => {window.freeSpace(); window.dispatchEvent(new Event('focus'));});
  await page.waitForFunction(k => !sessionStorage.getItem(k),pendingKey);
  assert.equal(posts.length,1);
  assert.equal(posts[0].payload.logs[0].id,804);
  assert.equal(posts[0].payload.config.fontScale,'md');
  assert.equal(await page.evaluate(k => sessionStorage.getItem(k+'_edits'),pendingKey),null);
  assert.equal(posts[0].edits.find(e => e.path[1]==='fontScale').to.value,'md');
  assert.deepEqual(errors,[]);
});

test('AUD-09 full local storage at boot resumes saved records on next launch after owner read', async t => {
  const {api,posts} = syncFixture();
  const {page,errors} = await openFixture(t,{api,storage:{[accountPrefix+'vroomi_logs_v1']:[record(45)]},init:() => {
    if (sessionStorage.getItem('free-space')) return;
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (this === localStorage && !k.endsWith('vroomi_logs_v1')) throw new DOMException('full','QuotaExceededError');
      write.call(this,k,v);
    };
  }});
  await page.waitForSelector('#storage-warning');
  assert.equal(await page.evaluate(k => sessionStorage.getItem(k),pendingKey),'1');
  assert.match(await page.textContent('#storage-warning'),/พื้นที่เครื่องเต็ม/);
  assert.deepEqual(posts,[]);
  await page.evaluate(() => sessionStorage.setItem('free-space','1'));
  await page.reload();
  await page.waitForFunction(k => !sessionStorage.getItem(k),pendingKey);
  assert.equal(posts.length,1);
  assert.equal(posts[0].baseUpdatedAt,101);
  assert.deepEqual(posts[0].payload.logs.map(row => row.id),[804,45]);
  assert.deepEqual(errors,[]);
});

test('AUD-09 rejected quick expense stays in the form and saves exactly once on retry', async t => {
  const {page,errors} = await openFixture(t);
  await page.click('#entry-kind-quick');
  await page.click('#btn-midday-sub-exp');
  await page.fill('#inp-quick-amt','61');
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (this === localStorage && k.endsWith('vroomi_logs_v1')) throw new DOMException('full','QuotaExceededError');
      write.call(this,k,v);
    };
    window.freeSpace = () => {Storage.prototype.setItem = write;};
  });
  await page.click('#btn-save-quick-exp');
  await page.waitForSelector('#storage-warning');
  assert.equal(await page.inputValue('#inp-quick-amt'),'61');
  await page.evaluate(() => window.freeSpace());
  await page.click('#btn-save-quick-exp');
  await page.waitForSelector('#storage-warning',{state:'hidden'});
  assert.equal(await page.inputValue('#inp-quick-amt'),'');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.vroomi_logs_v1).map(r => r.extra)),[61]);
  assert.deepEqual(errors,[]);
});

test('Large-font tab indicator stays inside the 390px viewport throughout the slide', async t => {
  const {page} = await openFixture(t,{viewport:{width:390,height:812},storage:{vroomi_cfg_v1:{fontScale:'lg'}}});
  await page.waitForSelector('nav.liquid-ready');
  await page.evaluate(() => document.querySelectorAll('nav .liquid-indicator').forEach(el =>
    el.getAnimations().forEach(animation => animation.finish())));
  await page.click('#tab-btn-tools');
  const indicator = page.locator('nav .liquid-indicator');
  await page.waitForFunction(() => document.querySelector('nav .liquid-indicator').getAnimations()
    .some(animation => animation.transitionProperty === 'transform'));
  const widest = await indicator.evaluate(el => {
    const slide = el.getAnimations().find(animation => animation.transitionProperty === 'transform');
    slide.pause();
    let width = 0;
    for (let step = 0; step <= 20; step++) {
      slide.currentTime = slide.effect.getTiming().duration * step / 20;
      width = Math.max(width,document.documentElement.scrollWidth,el.getBoundingClientRect().right);
    }
    return width;
  });
  assert.ok(widest <= 390,'Tab animation extends to ' + widest + 'px');
});

// Prefab Batch 1 uses the same offline-capable browser fixture as the original app.
async function openPocket(page) {
  await page.click('#tab-btn-history');
  await page.click('#smart-pocket > summary');
  await page.waitForFunction(() => document.getElementById('pocket-base').textContent);
}
async function saveDriving(page, payout, hours = '', mins = '') {
  await page.fill('#inp-payout',String(payout));
  if (String(hours) || String(mins)) {
    if (await page.locator('#duration-drawer').isHidden()) await page.click('#btn-toggle-duration');
    await page.fill('#inp-hours',String(hours));
    await page.fill('#inp-mins',String(mins));
  }
  await page.click('#btn-save-today');
  if (await page.isVisible('#btn-confirm-ok')) await page.click('#btn-confirm-ok');
}
const readCfg = page => page.evaluate(() => JSON.parse(localStorage.vroomi_cfg_v1 || '{}'));
const pocketEntry = (jar,satang,at=1) => ({jar,satang,day,at});
const pocketSeed = {vroomi_logs_v1:[record(810,{wearCost:100,net:295})],
  vroomi_daily_fixed_v1:{[day]:200},vroomi_daily_tax_v1:{[day]:15}};
for (const count of [1,2]) {
  test('Prefab: fixed and insurance once for ' + count + ' shifts, tips and quick cost once', async t => {
    const logs = [...pocketSeed.vroomi_logs_v1,record(813,{entryType:'expense',extra:25,payout:0,energyCost:0,cashFlow:-25,net:-25})];
    if (count === 2) logs.push(record(811,{tip:15,cashFlow:410,wearCost:50,net:360}));
    const {page,errors} = await openFixture(t,{storage:{...pocketSeed,vroomi_logs_v1:logs,
      vroomi_cfg_v1:{rentalAmt:980,wearRate:40,rentalMode:'monthly'}}});
    await openPocket(page);
    const values = await page.evaluate(() => ['base','fixed','wear','left'].map(k => document.querySelector('#pocket-'+k).textContent));
    assert.deepEqual(values,count === 1 ? ['฿370','฿215','฿100','฿55'] : ['฿780','฿215','฿150','฿415']);
    assert.deepEqual(errors,[]);
  });
}
test('Prefab: loss, rent already charged, prior-month wear snapshot and no shift day', async t => {
  const {page} = await openFixture(t,{storage:{...pocketSeed,vroomi_logs_v1:[
    record(800,{fixedKind:'daily',payout:5,wearCost:30,cashFlow:-100,net:-130}),
    record(801,{isoDate:'2026-11-01',wearCost:39}),
    record(802,{isoDate:'2026-11-03',entryType:'expense',extra:20,cashFlow:-20})],
    vroomi_daily_fixed_v1:{[day]:200,'2026-11-03':99}}});
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-left'),'฿0');
  assert.match(await page.textContent('#pocket-gap'),/฿345/);
  assert.match(await page.textContent('#pocket-rent'),/฿200/);
  assert.equal(await page.textContent('#pocket-plan'),'฿69');
  await page.click('#pocket-card-fixed');
  assert.equal(await page.textContent('#pocket-plan-fixed'),'฿15');
});
test('Prefab: confirm, cancel, duplicate click, withdrawal, Undo, Car Care and no net change offline', async t => {
  const {page,errors} = await openFixture(t,{storage:pocketSeed});
  await page.context().setOffline(true);
  await openPocket(page);
  await page.click('#pocket-card-wear');
  const original = await page.evaluate(() => localStorage.vroomi_logs_v1);
  await page.fill('#pocket-amount','50.75');
  await page.click('#pocket-add');
  await page.click('#btn-confirm-cancel');
  assert.equal((await readCfg(page)).pocketEntries,undefined);
  await page.click('#pocket-add');
  await page.evaluate(() => { for(let i=0;i<2;i++) document.getElementById('btn-confirm-ok').click(); });
  await page.waitForFunction(() => document.querySelector('#pocket-actual').textContent === '฿50.75');
  assert.equal(Object.keys((await readCfg(page)).pocketEntries).length,1);
  assert.equal(await page.textContent('#pocket-plan'),'฿100');
  for (const amount of ['51','10.50']) {
    await page.fill('#pocket-amount',amount);
    await page.click('#pocket-take');
    if (amount==='51') {
      assert.equal(await page.isVisible('#btn-confirm-ok'),false);
      assert.match(await page.textContent('#pocket-message'),/ในกระปุกมี ฿50.75/);
    } else await page.click('#btn-confirm-ok');
  }
  await page.waitForFunction(() => document.querySelector('#pocket-actual').textContent === '฿40.25');
  await page.locator('#pocket-history button').first().click();
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(() => document.querySelector('#pocket-actual').textContent === '฿50.75');
  assert.equal(await page.evaluate(() => localStorage.vroomi_logs_v1),original);
  await page.click('#tab-btn-tools');
  await page.click('#driver-vehicle-open');
  await page.click('#sub-btn-care');
  await page.click('[aria-controls=sc-options-oil]');
  await page.click('[data-care-reset="oil"]');
  await submitCare(page);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.vroomi_carcare_v1).oilBaseKm),30);
  assert.equal(Object.keys((await readCfg(page)).pocketEntries).length,3);
  await page.context().setOffline(false);
  await page.evaluate(() => {
    localStorage.vroomi_logs_v1 = '[]';
  });
  await page.reload();
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-actual'),'฿50.75');
  assert.equal(await page.textContent('#pocket-plan'),'฿0');
  assert.doesNotMatch(await page.textContent('#pocket-status'),/%/);
  assert.deepEqual(errors,[]);
});
test('Prefab: SVG byte budget and exact boundaries including fractional values and overfunding',async t => {
  const html = await readFile(new URL('index.html',publicRoot),'utf8');
  const sizes = [/<span class="jar-slot"[\s\S]*?เก็บแล้ว/,/\/\* Vroom motion \*\/[\s\S]*?\/\* End Vroom motion \*\//,
    /const cards = \{wear:well[\s\S]*?function readPocket/].map(re => Buffer.byteLength(html.match(re)[0]));
  const assets = (await readdir(new URL('illustrations/',publicRoot))).filter(name=>/^pocket-jar-(empty|low|medium|full)\.webp$/.test(name));
  const webpSizes = [];
  for (const file of assets) webpSizes.push((await readFile(new URL('illustrations/'+file,publicRoot))).length);
  t.diagnostic('Raw jar markup / motion CSS / controller bytes: '+sizes.join(' / ')+' | HD WebP bytes: '+webpSizes.join(' / '));
  assert.ok(sizes.reduce((a,b) => a+b,0) <= 15000);
  assert.equal(webpSizes.length,4);
  assert.ok(webpSizes.every(n => n <= 30000) && webpSizes.reduce((a,b) => a+b,0) <= 100000);
  const {page} = await openFixture(t,{storage:pocketSeed});
  await openPocket(page);
  for (const [amount,level] of [[0,1],[30,1],[30.01,2],[31,2],[75,2],[75.01,2],[76,2],[99,2],[99.99,2],[100,3],[125,3]]) {
    await page.evaluate(({day,amount}) => {
      const cfg = {pocketEntries:{a:{day,at:1,jar:'wear',satang:Math.round(amount*100)}}};
      localStorage.vroomi_cfg_v1 = JSON.stringify(cfg);
    },{day,amount});
    await page.reload();
    await openPocket(page);
    const state = await page.locator('#vroom-jar').evaluate(svg => [
      Number(svg.dataset.level),...['coins','notes','stack','full'].map(layer =>
        getComputedStyle(svg.querySelector('[data-layer="'+layer+'"]')).display !== 'none')
    ]);
    assert.deepEqual(state,[level,amount>0,level>=2,level===3,amount>=100]);
    assert.equal((await page.textContent('#pocket-status')).includes('ครบตามแผน'),amount>=100);
    if (amount===125) assert.match(await page.textContent('#pocket-status'),/125%/);
  }
});
test('Prefab: life plan rounds up, reuses one goal, preserves old overrides, scoped config sync',async t => {
  let revision = 100;
  const {page,errors} = await openFixture(t,{api:(request,url) => {
    if (url.pathname === '/api/me') return {json:{configured:true,loggedIn:true,user:{id:'A',sub:'A'}}};
    if (url.pathname !== '/api/sync') return;
    const payload = request.method() === 'GET'
      ? {config:{dailyGoal:400,goalOn:false,rentalMonthlyAmt:9000,dailyGoalsByDate:{[day]:1000,'2026-12-09':888}}}
      : request.postDataJSON().payload;
    return {json:{ok:true,accountId:'A',owner:'A',payload,updatedAt:++revision,conflicts:[]}};
  }});
  await openPocket(page);
  await page.click('#tab-btn-tools');
  await page.click('#life-goal summary');
  for (const [key,value] of Object.entries({home:6000,family:9000,utilities:1000,saving:4001,days:32})) {
    await page.fill('#life-form [name='+key+']',String(value));
  }
  await page.click('#life-form button');
  assert.match(await page.textContent('#life-message'),/1–31/);
  await page.fill('#life-form [name=days]','20');
  const sent = page.waitForRequest(req => req.url().endsWith('/api/sync') && req.method()==='POST' && req.postDataJSON().payload.config.lifeGoal);
  await page.click('#life-form button');
  const req = await sent;
  const body = req.postDataJSON();
  assert.equal(req.headers()['x-vroomi-owner'],'A');
  assert.equal(body.payload.config.dailyGoal,1001);
  assert.deepEqual(body.payload.config.dailyGoalsByDate,{'2026-12-09':888});
  assert.deepEqual(body.payload.config.lifeGoal,{home:6000,family:9000,utilities:1000,saving:4001,days:20});
  assert.ok(body.edits.some(e=>e.path[1]==='lifeGoal'));
  assert.equal(body.payload.config.rentalMonthlyAmt,9000);
  assert.match(await page.textContent('#pocket-goal'),/1,001/);
  assert.match(await page.textContent('#v-plan-res-sub'),/1,001/);
  assert.match(await page.textContent('#goal-target-lbl'),/1,001/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_trust_scope_v1:account:A:vroomi_cfg_v1')).dailyGoal),1001);
  assert.deepEqual(errors,[]);
});

for (const [label,h,m,payout,goal,expected] of [
  ['7:59 below goal',7,59,999,1000,null], ['8:00 below goal',8,0,999,1000,'8 ชม.'],
  ['first 10h plus goal',10,0,1100,1000,'10 ชม.'], ['exact goal without hours','','',1000,1000,'ถึงเป้า'],
  ['above goal',1,0,1001,1000,'ถึงเป้า'], ['zero goal',1,0,1200,0,null]
]) {
  test('Prefab: rest after new save only, '+label,async t => {
    const {page,errors} = await openFixture(t,{storage:{vroomi_cfg_v1:{dailyGoal:goal}}});
    assert.equal(await page.isVisible('#rest-nudge'),false);
    const start = performance.now();
    await saveDriving(page,payout,h,m);
    const duration = performance.now()-start;
    assert.ok(duration < 10000);
    t.diagnostic('Fixture input through save (ms) '+Math.round(duration));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.vroomi_logs_v1).length),1);
    if (expected) {
      await page.waitForSelector('#rest-nudge');
      assert.ok((await page.textContent('#rest-reason')).includes(expected));
      assert.equal((await readCfg(page)).restShownDay,day);
      await page.click('#rest-close');
      await saveDriving(page,500,1);
      await page.reload();
      await page.waitForSelector('#inp-payout');
      await saveDriving(page,1000,1);
    } else {
      assert.equal((await readCfg(page)).restShownDay,undefined);
    }
    assert.equal(await page.isVisible('#rest-nudge'),false);
    assert.deepEqual(errors,[]);
  });
}
test('Prefab: offline 4h + 4h in one day triggers once across tabs and resets at Bangkok midnight',async t => {
  const {page} = await openFixture(t);
  await saveDriving(page,50,4);
  const other = await page.context().newPage();
  await other.clock.setFixedTime(new Date('2026-12-11T16:59:00Z'));
  await other.goto(origin);
  await other.waitForSelector('#inp-payout');
  await page.context().setOffline(true);
  await saveDriving(page,50,4);
  await page.waitForSelector('#rest-nudge');
  await saveDriving(other,50,4);
  assert.equal(await other.isVisible('#rest-nudge'),false);
  await other.clock.setFixedTime(new Date('2026-12-11T17:00:00Z'));
  await other.locator('#inp-date').evaluate(el => {
    el.value = '2026-12-12';
    el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await saveDriving(other,1001);
  await other.waitForSelector('#rest-nudge');
  assert.equal((await readCfg(other)).restShownDay,'2026-12-12');
});
test('Prefab: no rest on edited or backdated shift even at 11 hours',async t => {
  const {page} = await openFixture(t,{storage:{vroomi_logs_v1:[record(891)]}});
  await page.click('#tab-btn-history');
  await page.click('[data-edit="891"]');
  await saveDriving(page,1500,11);
  await page.locator('#inp-date').evaluate(el => {
    el.value='2026-12-10';
    el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await saveDriving(page,1800,11);
  assert.equal(await page.isVisible('#rest-nudge'),false);
  assert.equal((await readCfg(page)).restShownDay,undefined);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.vroomi_logs_v1).map(r=>[r.isoDate,r.hours])),[[day,11],['2026-12-10',11]]);
});
test('Prefab: uncertain hours, duplicate trip links and impossible day do not trigger by time', async t => {
  const html = await readFile(new URL('index.html',publicRoot),'utf8');
  const reason = Function('return '+html.match(/function restReason[\s\S]*?\n      \}/)[0])();
  for (const shifts of [[{hours:0},{hours:8}],[{hours:null},{hours:9}],[{hours:20},{hours:7}],
    [{hours:4,tripItems:[{id:43}]},{hours:5,tripItems:[{id:43}]}]]) {
    const dayData = {shiftCount:2,shifts:shifts.map((s,id)=>({...s,id})),netProfit:400};
    assert.equal(reason(dayData,0),'');
    assert.equal(reason(dayData,400),'goal');
  }
});
test('Prefab: failed write never confirms movement or shows rest', async t => {
  const {page} = await openFixture(t,{storage:pocketSeed});
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k,v) {
      if (['vroomi_cfg_v1','vroomi_logs_v1'].includes(k)) throw new DOMException('full','QuotaExceededError');
      orig.call(this,k,v);
    };
  });
  await saveDriving(page,1500,11);
  assert.equal(await page.inputValue('#inp-payout'),'1500');
  assert.equal(await page.isVisible('#rest-nudge'),false);
  await openPocket(page);
  await page.fill('#pocket-amount','22');
  await page.click('#pocket-add');
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-message').textContent.includes('ยังไม่ได้บันทึก'));
  assert.equal(await page.locator('.jar-slot.drop').count(),0);
  assert.equal(await page.textContent('#jar-credit'),'');
  assert.equal(await page.inputValue('#pocket-amount'),'22');
  assert.equal(await page.textContent('#pocket-actual'),'฿0');
  assert.equal((await readCfg(page)).pocketEntries,undefined);
});

function wellnessMetrics(selector = ".wellness, .wellness *:not(svg,svg *)") {
  const rgb = s => s.match(/[\d.]+/g).map(Number);
  const shield = getComputedStyle(document.querySelector('#vroomi-night-shield'));
  const overlay = rgb(shield.backgroundColor);
  const alpha = overlay[3] * Number(shield.opacity);
  const luma = css => rgb(css).reduce((sum,c,i)=>{
    const v = (c*(1-alpha)+overlay[i]*alpha)/255;
    return sum + (v<=.04045?v/12.92:((v+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];
  },0);
  const issues = [];
  const ratios = [];
  for (const el of document.querySelectorAll(selector)) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    if (box.left < 0 || box.right > innerWidth || (el.clientWidth && el.scrollWidth>el.clientWidth+1)) issues.push(el.id || el.tagName);
    if (el.matches('button,input,select,summary') && Math.min(box.width,box.height)<44) issues.push('touch '+el.id);
    let bg = el;
    while (bg && getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)') bg = bg.parentElement;
    const a = luma(getComputedStyle(el).color);
    const b = luma(getComputedStyle(bg).backgroundColor);
    ratios.push((Math.max(a,b)+.05)/(Math.min(a,b)+.05));
  }
  return {issues,contrast:Math.min(...ratios),alpha,scale:getComputedStyle(document.documentElement).fontSize};
}
for (const size of ['sm','md','lg']) {
  test('Prefab: 360/375/382/390 layout, 44px controls, contrast, shield and reduced motion '+size,async t=>{
    const pocketEntries={a:pocketEntry('wear',3500),b:pocketEntry('fixed',8000,2),c:pocketEntry('wear',-1000,3)};
    const {page,errors} = await openFixture(t,{storage:{...pocketSeed,vroomi_cfg_v1:{fontScale:size,pocketEntries}}});
    await saveDriving(page,500,8);
    await page.waitForSelector('#rest-nudge');
    await page.addStyleTag({content:'#vroomi-night-shield, .wellness * {transition:none!important}'});
    await openPocket(page);
    await page.click('#tab-btn-tools');
    await page.click('#life-goal summary');
    await page.fill('#life-form [name=home]','15000');
    await page.click('#tab-btn-history');
    await page.click('#pocket-card-fixed');
    await page.fill('#pocket-amount','999');
    await page.click('#pocket-take');
    assert.ok(await page.isVisible('#pocket-all'));
    await page.click('#pocket-more');
    await page.click('#smart-pocket details summary');
    let min=Infinity;
    for (const width of [360,375,382,390]) {
      await page.setViewportSize({width,height:810});
      for (const theme of ['light','dark','shield']) {
        await page.evaluate(theme => {
          document.body.classList.toggle('dark-mode',theme!=='light');
          document.body.classList.toggle('eye-shield-on',theme==='shield');
        },theme);
        for (const reducedMotion of ['reduce','no-preference']) {
          await page.emulateMedia({reducedMotion});
          for (const tab of ['today','history','tools']) {
            await page.evaluate(tab => document.getElementById('tab-btn-'+tab).click(),tab);
            const metrics = await page.evaluate(wellnessMetrics);
            assert.equal(metrics.alpha>0,theme==='shield');
            assert.equal(metrics.scale,{sm:'16px',md:'17.6px',lg:'18.88px'}[size]);
            assert.deepEqual(metrics.issues,[],width+' '+theme+' '+tab);
            min = Math.min(min,metrics.contrast);
          }
        }
      }
    }
    t.diagnostic('Minimum rendered contrast '+min.toFixed(2)+':1');
    assert.ok(min>=7);
    assert.deepEqual(errors,[]);
  });
}
test('WP2-005 Coin Drop: one sequence only on confirmed deposit, none under shield or reduced motion',async t => {
  const {page,errors} = await openFixture(t,{storage:pocketSeed});
  await page.route('**/illustrations/pocket-jar-*.webp',route=>route.fulfill({status:404,body:''}));
  await openPocket(page);
  await page.click('#pocket-card-wear');
  await page.evaluate(() => {
    window.drops = [];
    document.querySelector('.jar-slot').addEventListener('animationstart', e => {
      const style = getComputedStyle(e.target);
      window.drops.push([e.animationName,style.animationDuration,style.animationIterationCount]);
    });
  });
  for (const mode of ['normal','shield','reduce']) {
    await page.evaluate(mode => {
      document.body.classList.toggle('dark-mode',mode==='shield');
      document.body.classList.toggle('eye-shield-on',mode==='shield');
    },mode);
    await page.emulateMedia({reducedMotion:mode==='reduce'?'reduce':'no-preference'});
    await page.fill('#pocket-amount','100');
    await page.click('#pocket-add');
    if (mode==='normal') {
      await page.click('#btn-confirm-cancel');
      await page.click('#pocket-add');
      assert.deepEqual(await page.evaluate(()=>window.drops),[]);
    }
    await page.evaluate(()=>{ for(let i=0;i<2;i++) document.querySelector('#btn-confirm-ok').click(); });
    await page.waitForFunction(n=>document.querySelector('#pocket-actual').textContent==='฿'+n,
      {normal:100,shield:200,reduce:300}[mode]);
    if (mode==='normal') await page.waitForFunction(()=>window.drops.length>=4);
    else assert.equal(await page.locator('.jar-slot.drop').count(),0);
    await page.waitForSelector('.jar-slot.drop',{state:'detached'});
    assert.equal(await page.textContent('#jar-credit'),'');
    assert.equal(await page.locator('#vroom-jar .spark').isVisible(),mode!=='shield');
    assert.deepEqual(await page.evaluate(()=>window.drops.sort()),[
      ['vroom-bounce','0.14s','1'],['vroom-credit','0.6s','1'],
      ['vroom-drop','0.48s','1'],['vroom-glints','0.36s','1']
    ]);
  }
  assert.deepEqual(errors,[]);
});

test('Prefab: newly saved installments, fixed snapshot and exact profit threshold on second shift',async t => {
  const {page,errors} = await openFixture(t,{storage:{vroomi_cfg_v1:{dailyGoal:500,rentalOn:true,
    rentalMode:'monthly',rentalMonthlyAmt:6000,rentalAmt:200,taxInsOn:true,taxPrbYr:0,taxRegYr:0,taxInsYr:5475}}});
  await saveDriving(page,500);
  assert.equal(await page.isVisible('#rest-nudge'),false);
  await saveDriving(page,215);
  await page.waitForSelector('#rest-nudge');
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-fixed'),'฿215');
  assert.equal(await page.textContent('#pocket-left'),'฿500');
  assert.equal(await page.textContent('#pocket-base'),'฿715');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.vroomi_logs_v1).map(r=>r.fixedKind)),['monthly','monthly']);
  assert.deepEqual(errors,[]);
});
test('Prefab: repeated backup import unions movements without replacing settings or copying reminder',async t => {
  const movement = {jar:'wear',day,at:1,satang:12500};
  const {page,errors} = await openFixture(t,{storage:{...pocketSeed,vroomi_cfg_v1:{dailyGoal:888,pocketEntries:{a:movement}}}});
  for (let i=0;i<2;i++) {
    await page.locator('#inp-restore-json').setInputFiles({name:'saved.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({app:'Vroomi',logs:[],config:{restShownDay:day,dailyGoal:300,pocketEntries:{b:movement}}}))});
    await page.click('#btn-confirm-ok');
  }
  const cfg = await readCfg(page);
  assert.equal(cfg.dailyGoal,888);
  assert.equal(cfg.restShownDay,undefined);
  assert.equal(Object.keys(cfg.pocketEntries).length,2);
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-actual'),'฿250');
  assert.deepEqual(errors,[]);
});
test('Prefab: account B can receive a reminder independently from A, no Guest or A savings',async t => {
  const saved = {restShownDay:day,pocketEntries:{a:{jar:'wear',day,at:1,satang:20000}}};
  const {page,errors} = await openFixture(t,{storage:{'vroomi_trust_scope_v1:account:A:vroomi_cfg_v1':saved,
    'vroomi_trust_scope_v1:guest:vroomi_cfg_v1':saved},api:(request,url)=>{
    if (url.pathname==='/api/me') return {json:{configured:true,loggedIn:true,user:{sub:'B',id:'B'}}};
    if (url.pathname==='/api/sync') return {json:{ok:true,accountId:'B',owner:'B',payload:request.method()==='GET'?{config:{dailyGoal:300}}:request.postDataJSON().payload,updatedAt:40,conflicts:[]}};
  }});
  await page.click('#trust-import-defer');
  await saveDriving(page,1500);
  await page.waitForSelector('#rest-nudge');
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-actual'),'฿0');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('vroomi_trust_scope_v1:account:B:vroomi_cfg_v1')).restShownDay),day);
  assert.deepEqual(errors,[]);
});

test('Batch 2 EX-052 private preview, download and share have identical PNG bytes independent of money and PII',async t=>{
  const secret='Somchai secret@example.invalid กข1234 13.7563,100.5018';
  const {page,errors}=await openFixture(t,{storage:{vroomi_logs_v1:[record(901,{payout:91234,note:secret,
    platform:secret,plate:secret,gps:secret,name:secret,email:secret,fuelId:secret})]},init:()=>{
    const proto=CanvasRenderingContext2D.prototype, draw=proto.fillText;
    window.drawn=[];
    proto.fillText=function(text,...args){
      if (this.canvas.width===1080) window.drawn.push(String(text));
      return draw.call(this,text,...args);
    };
    navigator.canShare=()=>true;
    navigator.share=async data=>{window.shared=URL.createObjectURL(data.files[0]);};
  }});
  const ready=()=>page.waitForSelector('#vps-btn-download:enabled');
  const bytes=async shared=>Buffer.from(await page.evaluate(async fromShare=>{
    const url=fromShare?window.shared:document.querySelector('#vps-preview-img').src;
    return Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer()));
  },shared));
  await page.click('#btn-share-card');
  await ready();
  assert.match(await page.evaluate(()=>window.drawn.join(' ')),/91,234/);
  assert.doesNotMatch(await page.evaluate(()=>window.drawn.join(' ')),/Somchai|@|กข1234|13\.7563/);
  const toggle=page.getByRole('switch',{name:'ซ่อนยอดเงินก่อนแชร์'});
  await page.evaluate(()=>{ window.drawn=[]; });
  await toggle.click();
  await ready();
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.deepEqual(await page.evaluate(()=>Object.keys(__VROOMI_GET_POSTER_DATA__()).sort()),
    ['dateIso','fuelName','km','mascots','totalHrs']);
  const png=await bytes(false);
  assert.equal(png.subarray(1,4).toString(),'PNG');
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#vps-btn-download')]);
  assert.deepEqual(await readFile(await download.path()),png);
  await page.click('#vps-btn-share-file');
  await page.waitForFunction(()=>window.shared);
  assert.deepEqual(await bytes(true),png);
  for (const theme of ['special','dark','light']) {
    await page.click('[data-vps-theme="'+theme+'"]');
    await page.click('#vps-tog-ratio');
    await ready();
    await page.click('#vps-tog-ratio');
    await ready();
  }
  const hiddenDrawn = await page.evaluate(()=>window.drawn.join(' '));
  assert.match(hiddenDrawn,/สรุปความขยันรอบนี้/);
  assert.match(hiddenDrawn,/บันทึกครบ • ซ่อนตัวเลขเงิน/);
  assert.match(hiddenDrawn,/ระยะทางวิ่ง/);
  assert.match(hiddenDrawn,/เวลาวิ่งงาน/);
  assert.match(hiddenDrawn,/จำนวนรอบวิ่ง/);
  assert.match(hiddenDrawn,/โหมดซ่อนยอดเงินสำหรับแชร์/);
  assert.doesNotMatch(hiddenDrawn,/••••|฿|91,234|Somchai|@|กข1234|13\.7563/);
  await page.click('#vps-close');
  await page.fill('#inp-km','30');
  if (await page.locator('#duration-drawer').isHidden()) await page.click('#btn-toggle-duration');
  await page.fill('#inp-hours','2');
  await page.fill('#inp-payout','1');
  await page.click('#btn-share-card');
  await page.evaluate(()=>{
    const button=document.querySelector('#vps-tog-privacy');
    button.click(); button.click();
    if (!document.querySelector('#vps-btn-download').disabled) throw Error('Stale image still available');
  });
  await ready();
  // Same non-financial fields and theme, opposite financial outcome.
  const masked=await bytes(false);
  await page.click('#vps-close');
  await page.fill('#inp-payout','77777');
  await page.click('#btn-share-card');
  await ready();
  assert.ok(masked.equals(await bytes(false)));
  assert.deepEqual(errors,[]);
});

test('Batch 2 EX-053 local matched shifts follow period, adjustable assumptions and empty state',async t=>{
  const {page,errors}=await openFixture(t,{query:'?shortcut=summary',storage:{vroomi_logs_v1:[
    record(902,{km:65,energyCost:100}),record(903,{km:65,energyCost:150,mode:'bill'}),
    record(904,{km:0,energyCost:330}),record(905,{km:50,energyCost:null}),record(906,{entryType:'expense'}),
    record(907,{isoDate:'2026-11-30',km:0,energyCost:250})]}});
  await page.click('#tab-btn-tools');
  const requests=[];
  page.on('request',req=>requests.push(req.url()));
  const stored=()=>page.evaluate(()=>[localStorage.vroomi_cfg_v1,localStorage.vroomi_logs_v1]);
  const original=await stored();
  await page.click('#driver-ev-open');
  await page.waitForSelector('#ev-rate');
  assert.match(await page.textContent('#ev-coverage'),/2 จาก 4 กะ รวม 130 กม./);
  assert.equal(await page.textContent('#ev-current'),'฿250');
  assert.equal(await page.textContent('#ev-estimate'),'฿90');
  assert.equal(await page.textContent('#ev-difference'),'EV ถูกกว่า ฿160');
  await page.fill('#ev-eff','5.2');
  await page.fill('#ev-rate','10');
  assert.match(await page.textContent('#ev-difference'),/เท่ากัน/);
  await page.fill('#ev-rate','11');
  assert.equal(await page.textContent('#ev-difference'),'EV แพงกว่า ฿25');
  for (const value of ['','0','-1']) {
    await page.fill('#ev-eff',value);
    assert.equal(await page.textContent('#ev-estimate'),'—');
    assert.doesNotMatch(await page.textContent('#ev-difference'),/฿|NaN|Infinity/);
  }
  assert.deepEqual(await stored(),original);
  assert.deepEqual(requests.filter(url=>url.includes('/api/')),[]);
  await page.keyboard.press('Escape');
  await page.click('#tab-btn-history');
  await page.click('#btn-cal-prev');
  await page.click('#tab-btn-tools');
  await page.click('#driver-ev-open');
  assert.equal(await page.textContent('#ev-current'),'฿250');
  await page.click('#ev-range [data-step="-1"]');
  assert.equal(await page.isVisible('#ev-panel'),false);
  assert.equal(await page.textContent('#ev-current'),'');
  assert.match(await page.innerText('#ev-comparison'),/กะเดียวกัน/);
  assert.doesNotMatch(await page.innerText('#ev-comparison'),/฿|kWh/);
  assert.deepEqual(errors,[]);
});

test('Batch 2 paid-off with tax, prior month and explicit financing after reload',async t=>{
  const {page,errors}=await openFixture(t,{query:'?shortcut=summary',storage:{
    vroomi_cfg_v1:{...monthlyConfig,rentalDueDay:20,taxInsOn:true,taxPrbYr:0,taxRegYr:0,taxInsYr:12000},
    vroomi_logs_v1:[novemberShift,record(908,{net:3000,cashFlow:3000,payout:3105})],
    vroomi_daily_fixed_v1:{[day]:333},vroomi_daily_tax_v1:{[day]:33}
  }});
  await saveInstallment(page,0);
  await page.reload();
  const cfg=await page.evaluate(()=>JSON.parse(localStorage.vroomi_cfg_v1));
  assert.deepEqual([cfg.rentalOn,cfg.rentalMonthlyAmt,cfg.rentalAmt,cfg.rentalDueDay],[false,0,0,0]);
  assert.equal(cfg.monthlyFixedByMonth['2026-11'].monthlyInstTarget,10000);
  assert.match(await page.textContent('#inst-title-lbl'),/ภาษี\/ประกันรายเดือน/);
  assert.equal(await page.textContent('#inst-back-total'),'฿1,000/เดือน');
  assert.equal(await page.locator('#inst-split-rental-lbl').evaluate(el=>el.hidden),true);
  assert.equal(await page.isVisible('#btn-toggle-due-inline'),false);
  assert.match(await page.textContent('#inst-ratio-lbl'),/จ่ายครบแล้ว/);
  await page.click('#btn-open-vehicle');
  assert.equal(await page.isChecked('#cfg-rental-on'),false);
  await page.check('#cfg-rental-on');
  assert.equal(await page.inputValue('#cfg-rental-monthly-amt'),'0');
  await page.fill('#cfg-rental-monthly-amt','9000');
  await page.click('#btn-save-vehicle');
  await page.reload();
  assert.equal(await page.textContent('#inst-back-total'),'฿10,000/เดือน');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.vroomi_cfg_v1).installmentPaidOff),false);
  assert.deepEqual(errors,[]);
});

test('Batch 2 monthly switch off survives stale revision retry, legacy cloud and account reload',async t=>{
  let revision=100, attempts=0;
  const old={config:{...monthlyConfig,rentalDueDay:15},logs:[novemberShift]};
  const {page,errors}=await openFixture(t,{query:'?shortcut=summary',api:(req,url)=>{
    if (url.pathname==='/api/me') return {json:{configured:true,loggedIn:true,user:{id:'A',sub:'A'}}};
    if (url.pathname!=='/api/sync') return;
    const payload=req.method()==='POST'?req.postDataJSON().payload:old;
    if (payload.config?.installmentPaidOff && ++attempts===1) {
      return {status:409,json:{ok:false,error:'stale_revision',owner:'A',updatedAt:++revision,payload:old}};
    }
    return {json:{ok:true,owner:'A',accountId:'A',updatedAt:++revision,payload,conflicts:[]}};
  }});
  await page.waitForSelector('#monthly-installment-card');
  await page.click('#btn-open-vehicle');
  await page.uncheck('#cfg-rental-on');
  const saved=page.waitForResponse(res=>res.url().endsWith('/api/sync') && res.ok() && attempts>=2);
  await page.click('#btn-save-vehicle');
  await saved;
  await page.reload();
  await page.waitForSelector('#tab-btn-history');
  await page.click('#btn-open-vehicle');
  assert.equal(await page.isChecked('#cfg-rental-on'),false);
  const cfg=await page.evaluate(()=>JSON.parse(localStorage.getItem('vroomi_trust_scope_v1:account:A:vroomi_cfg_v1')));
  assert.equal(cfg.installmentPaidOff,true);
  assert.equal(cfg.rentalAmt,0);
  assert.equal(await page.isVisible('#monthly-installment-card'),false);
  assert.deepEqual(errors,[]);
});

test('Batch 2 A4 annual selector, chosen interval, creation and ledger dates use BE in all six periods',async t=>{
  const {page,errors}=await openFixture(t,{query:'?plus=preview',storage:{vroomi_logs_v1:[
    record(909,{isoDate:'2025-01-01'}),record(910,{isoDate:'2025-12-31'}),record(911)]}});
  await page.click('#tab-btn-history');
  await page.evaluate(()=>{window.print=()=>{};});
  for (const period of ['year','month','all','7d','6m','12m']) {
    await page.click('#plus-print-open');
    await page.selectOption('#plus-print-period',period);
    if (period==='year') {
      assert.equal(await page.textContent('#plus-print-year option:checked'),'2569');
      await page.selectOption('#plus-print-year',{label:'2568'});
      assert.equal(await page.inputValue('#plus-print-year'),'2025');
    }
    await page.click('#plus-print-button');
    const text=await page.textContent('#plus-print-sheet');
    assert.match(text,/วันที่สร้างรายงาน: 11 ธ.ค. 2569/);
    assert.doesNotMatch(text,/ค\.ศ\.|202[56]|311[12]/);
    if (period==='year') {
      assert.match(text,/ปี พ\.ศ\. 2568 \| 1 ม.ค. 2568 – 31 ธ.ค. 2568/);
      assert.match(text,/วันที่คุณจดไว้: 1 ม.ค. 2568 – 31 ธ.ค. 2568/);
      assert.match(text,/2 รายการ · 2 กะ/);
    }
    const pdf=await page.pdf({preferCSSPageSize:true,displayHeaderFooter:false});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    const parsed=spawnSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'});
    if (parsed.error?.code==='ENOENT') t.diagnostic('Install Poppler to also inspect embedded PDF text');
    else {
      assert.equal(parsed.status,0);
      assert.match(parsed.stdout,/2569/);
      if (period==='year') assert.ok(parsed.stdout.split('2568').length>=6);
      assert.doesNotMatch(parsed.stdout,/202[56]|311[12]/);
    }
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    if (await page.isVisible('#plus-print-dialog')) await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
});

for (const size of ['sm','md','lg']) {
  test('Batch 2 mobile Poster, EV and BE controls, shield and motion '+size,async t=>{
    const {page,errors}=await openFixture(t,{query:'?plus=preview',storage:{
      vroomi_logs_v1:[record(912)],vroomi_cfg_v1:{fontScale:size,...monthlyConfig}
    }});
    await page.addStyleTag({content:'#vroomi-night-shield {transition:none!important}'});
    let min=Infinity;
    async function check(selector) {
      for (const width of [360,375,382,390]) {
        await page.setViewportSize({width,height:810});
        for (const theme of ['light','dark','shield']) {
          await page.evaluate(theme=>{
            document.body.classList.toggle('dark-mode',theme!=='light');
            document.body.classList.toggle('eye-shield-on',theme==='shield');
          },theme);
          for (const reducedMotion of ['reduce','no-preference']) {
            await page.emulateMedia({reducedMotion});
            const m=await page.evaluate(wellnessMetrics,selector);
            const context=[selector,width,theme,reducedMotion].join(' ');
            assert.equal(m.alpha>0,theme==='shield');
            assert.equal(m.scale,{sm:'16px',md:'17.6px',lg:'18.88px'}[size]);
            assert.deepEqual(m.issues,[],context);
            assert.ok(m.contrast>=7,context+' '+m.contrast);
            min=Math.min(min,m.contrast);
            if (reducedMotion==='reduce' && selector.includes('vps')) {
              assert.equal(await page.locator('#vps-tog-privacy').evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
            }
          }
        }
      }
    }
    await page.click('#btn-share-card');
    await page.click('#vps-tog-privacy');
    await page.waitForSelector('#vps-btn-download:enabled');
    await check('#vroomi-poster-sheet, #vroomi-poster-sheet button, #vps-title, #vps-sub, #vps-save-hint');
    await page.click('#vps-close');
    await page.click('#tab-btn-tools');
    await page.click('#driver-ev-open');
    await page.waitForSelector('#ev-rate');
    await check('#ev-comparison .wellness, #ev-comparison .wellness *');
    await page.click('#ev-comparison .driver-dialog-close');
    await page.click('#tab-btn-history');
    await page.click('#plus-print-open');
    await page.selectOption('#plus-print-period','year');
    await check('#plus-print-dialog, #plus-print-dialog :is(h2,label,button,p,select)');
    t.diagnostic('Lowest measured contrast '+min.toFixed(2)+':1');
    assert.deepEqual(errors,[]);
  });
}

// Wave 2 — exercise the same mobile DOM and account fixtures as the release gate.
test('WP2-001 floating history controls use both theme palettes, pressed states and 48px taps', async t => {
  const {page,errors} = await openFixture(t,{query:'?shortcut=summary'});
  await page.waitForSelector('.history-track.liquid-ready');
  await page.evaluate(()=>document.body.classList.remove('dark-mode','eye-shield-on'));
  const tracks = page.locator('.history-track');
  assert.equal(await tracks.count(),2);
  for (const width of [360,375,382,390]) {
    await page.setViewportSize({width,height:810});
    for (const font of ['sm','md','lg']) {
      const metrics = await tracks.evaluateAll((rows,font) => {
        document.documentElement.className = 'vroomi-font-'+font;
        return rows.map(row => {
          const buttons = [...row.querySelectorAll('button')];
          const pill = row.querySelector('.liquid-indicator');
          return [
            getComputedStyle(row).backgroundColor, getComputedStyle(pill).backgroundColor,
            getComputedStyle(row.querySelector('.active')).color,
            getComputedStyle(row.querySelector('button:not(.active)')).color,
            buttons.every(b => Math.min(b.offsetWidth,b.offsetHeight)>=48 &&
              b.scrollWidth<=b.clientWidth && getComputedStyle(b).borderWidth==='0px'),
            buttons.filter(b => b.getAttribute('aria-pressed')==='true').length
          ];
        });
      },font);
      for (const row of metrics) assert.deepEqual(row,[
        'rgb(232, 228, 217)','rgb(255, 255, 255)','rgb(48, 83, 63)','rgb(81, 72, 63)',true,1
      ]);
    }
  }
  await page.evaluate(()=>document.body.classList.add('dark-mode','eye-shield-on'));
  await page.click('#viz-btn-time');
  assert.equal(await page.getAttribute('#viz-btn-time','aria-pressed'),'true');
  assert.equal(await page.locator('.history-track .liquid-indicator').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(21, 31, 26)');
  assert.deepEqual(errors,[]);
});

test('WP2-002 summary keeps Pocket and tools use 2×2 plus a full-width life plan', async t => {
  const {page,errors} = await openFixture(t,{query:'?shortcut=summary'});
  assert.deepEqual(await page.locator('#view-history .wellness').evaluateAll(ns=>ns.map(n=>n.id)),['smart-pocket']);
  await page.click('#tab-btn-tools');
  const grid = page.locator('#driver-tools-home > div > button');
  assert.deepEqual(await grid.evaluateAll(ns=>ns.map(n=>n.id)),['hotspots','fare','ev','vehicle'].map(k=>'driver-'+k+'-open'));
  assert.doesNotMatch(await page.innerText('#view-tools'),/เก็บบิลซ่อมรถ/);
  const [a,b,c,d] = await grid.evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().toJSON()));
  assert.ok(a.x===c.x && a.y===b.y && c.y===d.y && b.x===d.x && a.right<b.x && a.bottom<c.y);
  const life = await page.locator('#life-goal').boundingBox();
  assert.ok(life.y>d.bottom && life.x===a.left && life.width===d.right-a.left);
  await page.click('#driver-ev-open');
  await page.waitForSelector('#ev-comparison');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'driver-ev-open');
  assert.deepEqual(errors,[]);
});

test('WP2-003 monthly fields have explicit units, reflow with scale and keep typed amounts', async t => {
  const {page} = await openFixture(t,{viewport:{width:390,height:844}});
  await page.click('#tab-btn-tools');
  await page.click('#life-goal summary');
  const labels = page.locator('.life-monthly label');
  assert.equal(await labels.count(),4);
  for (const text of await labels.allTextContents()) assert.match(text,/บาท \/ เดือน/);
  assert.equal(await page.locator('#life-goal summary').evaluate(e=>getComputedStyle(e,'::after').content),'"›"');
  await page.fill('#life-form [name=home]','5150');
  const columns = () => labels.evaluateAll(ns=>new Set(ns.map(n=>n.offsetLeft)).size);
  assert.equal(await columns(),2);
  await page.setViewportSize({width:320,height:844});
  assert.equal(await columns(),1);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.documentElement.className='vroomi-font-lg');
  assert.equal(await columns(),1);
  assert.equal(await page.inputValue('#life-form [name=home]'),'5150');
});

test('WP2-004 fractional daily net matches saved hero, strip and Pocket across two shifts', async t => {
  const {page,errors}=await openFixture(t,{storage:{vroomi_cfg_v1:{includeWear:false,goalOn:false}}});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.click('#mode-btn-bill');
  for (const [i,bill,expected] of [[1,'99.90','฿400'],[2,'98.60','฿802']]) {
    await page.fill('#inp-bill',bill);
    await saveDriving(page,500);
    assert.equal(await page.textContent('#hero-net'),expected);
    assert.ok((await page.textContent('#today-summary-text')).endsWith('+'+expected));
    await page.click('#tab-btn-history');
    if (i===1) await page.click('#smart-pocket > summary');
    await page.waitForFunction(expected=>document.querySelector('#pocket-left').textContent===expected,expected);
    if (!await page.locator('#smart-pocket details').evaluate(n=>n.open)) await page.click('#smart-pocket details summary');
    assert.match(await page.innerText('#smart-pocket'),/คำนวณจากค่างวด ประกัน และค่าดูแลรถที่ตั้งไว้/);
    assert.match(await page.innerText('#smart-pocket'),/เป็นยอดแนะนำ ไม่ใช่เงินออมจริง/);
    await page.click('#tab-btn-today');
  }
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.vroomi_logs_v1).map(r=>r.energyCost).sort()),[98.6,99.9]);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#hero-net').textContent==='฿802');
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-left'),'฿802');
  assert.deepEqual(errors,[]);
});

test('WP2-004 negative daily net stays a deficit and fractional snapshots are not rounded twice',async t=>{
  const {page} = await openFixture(t,{storage:{...pocketSeed,vroomi_daily_tax_v1:{[day]:15.501}}});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.click('#mode-btn-bill');
  await page.fill('#inp-bill','180');
  await saveDriving(page,1);
  assert.equal(await page.textContent('#hero-net'),'-฿100');
  assert.match(await page.textContent('#today-summary-text'),/-฿100$/);
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-left'),'฿0');
  assert.match(await page.textContent('#pocket-gap'),/฿100 /);
  assert.equal(await page.textContent('#pocket-fixed'),'฿216');
});

async function transparentJarFixture(page) {
  return page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=384;
    return canvas.toDataURL('image/webp').split(',')[1];
  });
}

test('WP2-005 real WebP decoding in all slots and SVG fallback without resizing',async t=>{
  const {page,errors}=await openFixture(t,{storage:pocketSeed});
  const webp = await transparentJarFixture(page);
  let failLow=false;
  await page.route('**/illustrations/pocket-jar-*.webp',route=>failLow && route.request().url().endsWith('jar-low.webp')
    ? route.fulfill({status:404,body:''})
    : route.fulfill({contentType:'image/webp',headers:{'cache-control':'no-store'},body:Buffer.from(webp,'base64')}));
  await openPocket(page);
  await page.click('#pocket-card-wear');
  await page.waitForSelector('#jar-picture[src$="jar-empty.webp"]:visible');
  const box=()=>page.locator('#pocket-card-wear .jar-slot').evaluate(n=>[n.offsetWidth,n.offsetHeight]);
  const initial=await box();
  assert.ok(initial[0]===initial[1] && initial[0]>0);
  for (const [amount,level] of [['30','low'],['45','medium'],['25','full']]) {
    await page.fill('#pocket-amount',amount);
    await page.click('#pocket-add');
    await page.click('#btn-confirm-ok');
    await page.waitForSelector('#jar-picture[src$="jar-'+level+'.webp"]:visible');
    assert.deepEqual(await box(),initial);
    assert.equal(await page.isVisible('#vroom-jar [data-layer=coins]'),false);
  }
  // Reload with failLow=true so Blink's per-document image list starts clean with full.webp visible,
  // then withdraw 90 (full -> low) to verify live WebP->SVG fallback without resizing.
  failLow=true;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.querySelector('#inp-date')?.value);
  await openPocket(page);
  await page.click('#pocket-card-wear');
  await page.waitForSelector('#jar-picture[src$="jar-full.webp"]:visible');
  await page.fill('#pocket-amount','90');
  await page.click('#pocket-take');
  await page.click('#btn-confirm-ok');
  await page.waitForSelector('#vroom-jar [data-layer=coins]:visible');
  assert.equal(await page.isVisible('#jar-picture'),false);
  assert.deepEqual(await box(),initial);
  assert.deepEqual(errors,[]);
});

test('WP2-006 first visible frame snaps, selection slides 200ms, resize and reduced motion snap',async t=>{
  const {page}=await openFixture(t,{query:'?shortcut=summary'});
  const measure = () => page.evaluate(()=>[...document.querySelectorAll('.liquid-group')].filter(g=>g.offsetWidth).map(g=>{
    const target = g.querySelector('button.active');
    const pill=g.querySelector('.liquid-indicator');
    const a=target.getBoundingClientRect(), b=pill.getBoundingClientRect();
    return [Math.abs(a.left-b.left)<1 && Math.abs(a.width-b.width)<1 && Math.abs(a.top-b.top)<1,
      pill.getAnimations().map(x=>x.effect.getTiming().duration)];
  }));
  await page.waitForSelector('.history-track.liquid-ready');
  for (const row of await measure()) assert.deepEqual(row,[true,[]]);
  const times = await page.evaluate(()=>{
    document.querySelector('#tab-btn-tools').click();
    return new Promise(resolve=>requestAnimationFrame(()=>resolve(document.querySelector('nav .liquid-indicator')
      .getAnimations().map(a=>a.effect.getTiming().duration))));
  });
  assert.ok(times.length && times.every(n=>n===200));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.click('#tab-btn-history');
  await page.click('[data-filter="all"]');
  await page.setViewportSize({width:360,height:810});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  for (const row of await measure()) assert.deepEqual(row,[true,[]]);
});

test('WP2-007 moto hides airports and opens events with weather, car restores airports after confirmed settings change',async t=>{
  const {page,errors}=await openFixture(t,{storage:{vroomi_cfg_v1:{vehicleType:'moto',fontScale:'lg'}},viewport:{width:360,height:800}});
  await page.click('#tab-btn-tools');
  assert.match(await page.innerText('#driver-hotspots-open'),/ฝน • PM2\.5 • งานใหญ่เลิก/);
  assert.equal(await page.getAttribute('#driver-vehicle-open', 'data-vehicle'), 'moto');
  assert.equal(await page.locator('#driver-vehicle-open img[src="/icons/icon-carcare.webp"]').count(), 1);
  assert.ok(await page.locator('#driver-vehicle-open .tool-title').evaluate(n=>
    n.innerText==='ดูแลรถของฉัน' && n.offsetHeight<=parseFloat(getComputedStyle(n).lineHeight)+1 &&
    n.getBoundingClientRect().right<=n.parentElement.getBoundingClientRect().right));
  await page.click('#driver-hotspots-open');
  assert.equal(await page.isVisible('#driver-weather-card'),true);
  assert.equal(await page.isVisible('#driver-hotspots-air-tab'),false);
  assert.equal(await page.isVisible('#driver-hotspots-events'),true);
  assert.doesNotMatch(await page.innerText('#driver-hotspots-dialog'),/สนามบิน|เที่ยวบิน/);
  await page.keyboard.press('Escape');
  await page.click('#btn-open-vehicle');
  await page.click('#cfg-veh-car');
  await page.click('#btn-save-vehicle');
  await page.click('#btn-cf-fuel-ok');
  assert.equal(await page.getAttribute('#driver-vehicle-open', 'data-vehicle'), 'car');
  assert.match(await page.innerText('#driver-hotspots-open'),/ฝน • สนามบิน • งานเลิก/);
  await page.click('#driver-hotspots-open');
  assert.equal(await page.isVisible('#driver-hotspots-air-tab'),true);
  assert.equal(await page.locator('#driver-hotspots-air article:visible').count(),2);
  assert.deepEqual(errors,[]);
});

for (const webp of [false,true]) {
  test('WP2-005 Coin Drop: timing, amount and stable layout on '+(webp?'WebP':'SVG fallback'),async t=>{
    const {page,errors}=await openFixture(t,{viewport:{width:360,height:800},storage:{
      ...pocketSeed,vroomi_cfg_v1:{fontScale:'lg',pocketEntries:{seed:{jar:'wear',day,at:1,satang:1000}}}
    },beforeGoto:!webp ? async p => {
      await p.route('**/illustrations/pocket-jar-*.webp',route=>route.fulfill({status:404,body:''}));
    } : undefined});
    await page.evaluate(()=>document.body.classList.remove('dark-mode','eye-shield-on'));
    await openPocket(page);
    await page.click('#pocket-card-wear');
    await page.waitForSelector(webp?'#jar-picture:visible':'#vroom-jar:visible');
    await page.addStyleTag({content:'.jar-slot.drop * { animation-play-state: paused !important; }'});
    await page.fill('#pocket-amount','12.75');
    const layout = () => page.evaluate(()=>['.jar-slot','#pocket-add','#pocket-card-wear'].map(s=>{
      const n=document.querySelector(s);
      return [n.offsetLeft,n.offsetTop,n.offsetWidth,n.offsetHeight];
    }));
    const initial=await layout();
    await page.click('#pocket-add');
    await page.click('#btn-confirm-ok');
    await page.waitForSelector('.jar-slot.drop');
    assert.equal(await page.textContent('#jar-credit'),'+฿12.75');
    assert.equal(await page.textContent('#pocket-actual'),'฿22.75');
    assert.equal(await page.isVisible('#jar-picture'),webp);
    assert.equal(await page.isVisible('#vroom-jar'),!webp);
    const frame = time => page.locator('#pocket-card-wear .jar-slot').evaluate((slot,time)=>{
      const animations = slot.getAnimations({subtree:true});
      for (const a of animations) a.currentTime=time;
      const get = s=>slot.querySelector(s);
      const style = s=>getComputedStyle(get(s));
      const coin = get('.dropping').getBoundingClientRect(), box=slot.getBoundingClientRect();
      return {
        effects:animations.map(a=>{
          const {duration,delay}=a.effect.getTiming();
          const props=a.effect.getKeyframes().flatMap(f=>Object.keys(f)).filter(k=>
            !['offset','computedOffset','easing','composite','opacity','transform'].includes(k));
          return [a.animationName,duration,delay,props];
        }).sort(),
        coin: (coin.top+coin.height/2-box.top)/box.height,
        ease:style('.dropping').animationTimingFunction,
        bounce:new DOMMatrix(style('.jar-body').transform).d,
        label:get('#jar-credit').getBoundingClientRect().top,
        alpha:Number(style('.jar-label').opacity), glints:Number(style('.jar-glints').opacity),
        stars:get('.jar-glints').childElementCount, top:box.top, overflow:document.documentElement.scrollWidth>innerWidth
      };
    },time);
    const start=await frame(80), inside=await frame(420), impact=await frame(481);
    const bounce=await frame(535), up=await frame(640), fade=await frame(980);
    assert.deepEqual(start.effects,[
      ['vroom-bounce',140,440,[]],['vroom-credit',600,480,[]],
      ['vroom-drop',480,0,[]],['vroom-glints',360,480,[]]
    ]);
    assert.equal(start.ease,'ease-in');
    assert.ok(start.coin<0 && inside.coin>.25 && inside.coin<.8);
    assert.ok(Math.abs(impact.bounce-.96)<.002 && Math.abs(bounce.bounce-1.03)<.002 && up.bounce===1);
    assert.ok(start.alpha===0 && up.alpha===1 && up.glints>0 && up.stars===3);
    assert.ok(fade.label<up.label && up.label<up.top && fade.label>=0 && fade.alpha<up.alpha);
    assert.equal(fade.overflow,false);
    assert.deepEqual(await layout(),initial);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForSelector('.jar-slot.drop',{state:'detached'});
    assert.equal(await page.locator('#pocket-card-wear .jar-slot').evaluate(n=>n.getAnimations({subtree:true}).length),0);
    assert.equal(await page.textContent('#jar-credit'),'');
    assert.deepEqual(await layout(),initial);
    assert.deepEqual(errors,[]);
  });
}

test('WP2-005 Coin Drop: rapid deposits restart with the new amount, withdrawal lifts once and Undo stays still',async t=>{
  const {page}=await openFixture(t,{storage:pocketSeed});
  await openPocket(page);
  await page.click('#pocket-card-wear');
  await page.evaluate(()=>document.body.classList.remove('dark-mode','eye-shield-on'));
  await page.addStyleTag({content:'.jar-slot.drop * {animation-play-state:paused!important}'});
  for (const amount of ['15','7.25']) {
    await page.fill('#pocket-amount',amount);
    await page.click('#pocket-add');
    await page.click('#btn-confirm-ok');
    await page.waitForFunction(amt=>document.querySelector('#jar-credit').textContent==='+฿'+amt,amount);
    await page.evaluate(()=>document.querySelector('.jar-slot').getAnimations({subtree:true}).forEach(a=>a.currentTime=500));
    await page.waitForTimeout(60);
    assert.equal(await page.textContent('#jar-credit'),'+฿'+amount);
  }
  await page.fill('#pocket-amount','5');
  await page.click('#pocket-take');
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-actual').textContent==='฿17.25');
  assert.equal(await page.locator('.jar-slot.drop').count(),0);
  await page.waitForSelector('.jar-slot.lift');
  assert.equal(await page.textContent('#jar-credit'),'-฿5');
  assert.deepEqual(await page.locator('.jar-slot.lift').evaluate(n=>n.getAnimations({subtree:true})
    .map(a=>[a.animationName,a.effect.getTiming().duration]).sort()),[['vroom-credit',560],['vroom-lift',480]]);
  await page.locator('#pocket-history li').filter({hasText:'ถอน'}).locator('button').click();
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-actual').textContent==='฿22.25');
  assert.equal(await page.locator('.jar-slot.drop').count(),0);
  assert.equal(await page.textContent('#jar-credit'),'');
});

test('Pocket: satang rounding conserves inputs and never exceeds either remaining share', async () => {
  const html = await readFile(new URL('index.html',publicRoot),'utf8');
  const allocate = new Function(html.match(/function allocatePocket[\s\S]*?\n      }/)[0]+';return allocatePocket')();
  for (const wear of [0,1,2,37,10000,999999999999]) for (const fixed of [0,1,2,3,21500,999999999991]) {
    const left = wear+fixed;
    const state = {left,remaining:{wear,fixed}};
    for (const amount of [0,1,2,3,11,Math.floor(left/2),left-1,left,left+1]) {
      const result = allocate(amount,state);
      if (amount<=0 || amount>left) { assert.equal(result,null); continue; }
      assert.equal(result.wear+result.fixed,amount);
      assert.ok(result.wear>=0 && result.wear<=wear && result.fixed>=0 && result.fixed<=fixed);
      assert.ok(Math.abs(result.wear-amount*wear/left)<.501);
    }
  }
});

const journal = async page => (await readCfg(page)).pocketEntries || {};
const waitJournal = (page,count) => page.waitForFunction(n=>
  Object.keys(JSON.parse(localStorage.vroomi_cfg_v1 || '{}').pocketEntries || {}).length===n,count);

test('Pocket: two taps, atomic split, duplicate Confirm, compact Undo and idempotent backup restore', async t => {
  const {page,errors}=await openFixture(t,{storage:pocketSeed});
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-head'),'รอแยกวันนี้ ฿315');
  assert.equal(await page.textContent('#pocket-gap-summary'),'ควรโอนรวม ฿315');
  assert.equal(await page.textContent('#pocket-gap-line'),'ต้องโอนเพิ่ม ฿100');
  assert.equal(await page.textContent('#pocket-gap-line-fixed'),'ต้องโอนเพิ่ม ฿215');
  await page.click('#pocket-card-wear');
  assert.equal(await page.textContent('#pocket-fill-gap'),'โอนครบขาด (+฿100)');
  await page.click('#pocket-fill-gap');
  assert.equal(await page.inputValue('#pocket-amount'),'100');
  await page.click('#pocket-auto');
  await page.fill('#pocket-amount','');
  assert.equal(await page.textContent('#pocket-quick'),'หยอดตามแผนวันนี้ ฿315');
  await page.evaluate(()=>{
    window.writes=[];
    const orig=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(k==='vroomi_cfg_v1') window.writes.push(Object.keys(JSON.parse(v).pocketEntries || {}).length);
      return orig.call(this,k,v);
    };
  });
  await page.click('#pocket-quick');
  assert.deepEqual(await journal(page),{});
  assert.match(await page.textContent('#modal-confirm'),/ทุนดูแลรถ ฿100[\s\S]*ประกัน\/ภาษี ฿215[\s\S]*รวม ฿315/);
  await page.evaluate(()=>{for(let i=0;i<2;i++) document.querySelector('#btn-confirm-ok').click();});
  await waitJournal(page,2);
  const original=await journal(page);
  assert.deepEqual(await page.evaluate(()=>window.writes),[2]);
  assert.equal(new Set(Object.keys(original).map(key=>key.split('_')[1])).size,1);
  assert.deepEqual(Object.values(original).map(r=>r.satang),[10000,21500]);
  assert.equal(await page.textContent('#pocket-head'),'วันนี้ครบตามแผน ✓');
  assert.equal(await page.textContent('#pocket-gap-line'),'✓ ครบแผนแล้ว');
  assert.equal(await page.textContent('#pocket-gap-line-fixed'),'✓ ครบแผนแล้ว');
  assert.equal(await page.isVisible('#pocket-gap-summary'),false);
  assert.equal(await page.locator('#pocket-history li').count(),1);
  assert.equal(await page.isVisible('#pocket-quick'),false);
  const [download]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>document.querySelector('#btn-backup-json').click())]);
  const buffer=await readFile(await download.path());
  assert.deepEqual(JSON.parse(buffer).config.pocketEntries,original);
  await page.click('#pocket-history button');
  await page.click('#btn-confirm-ok');
  await waitJournal(page,4);
  const reversed=await journal(page);
  for(const [id,r] of Object.entries(original)) {
    assert.deepEqual(reversed[id],r);
    assert.deepEqual(reversed['undo_'+id],{...r,satang:-r.satang});
  }
  assert.equal(await page.textContent('#pocket-head'),'รอแยกวันนี้ ฿315');
  assert.equal(await page.locator('#pocket-history button').count(),0);
  for(let i=0;i<2;i++){
    await page.locator('#inp-restore-json').setInputFiles({name:'journal.json',mimeType:'application/json',buffer});
    await page.click('#btn-confirm-ok');
  }
  assert.deepEqual(await journal(page),reversed);
  assert.deepEqual(errors,[]);
});

test('Pocket: live net daily plan, normal withdrawal, blocked group Undo, history expand/collapse',async t=>{
  const entries={a:pocketEntry('wear',3500),b:pocketEntry('fixed',8000,2),c:pocketEntry('wear',-1000,3),
    d:{...pocketEntry('fixed',3000,4),day:'2026-12-10'},undo_d:pocketEntry('fixed',-3000,5)};
  const {page}=await openFixture(t,{storage:{...pocketSeed,vroomi_cfg_v1:{pocketEntries:entries}}});
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-sub'),'วันนี้เหลือแยกอีก ฿200');
  await page.fill('#pocket-amount','100.01');
  assert.equal(await page.textContent('#pocket-part-wear'),'แบ่ง ฿32.50');
  assert.equal(await page.textContent('#pocket-part-fixed'),'แบ่ง ฿67.51');
  await page.click('#pocket-add');
  await page.click('#btn-confirm-ok');
  await waitJournal(page,7);
  assert.equal(await page.textContent('#pocket-quick'),'หยอดตามแผนวันนี้ ฿99.99');
  await page.click('#pocket-card-fixed');
  await page.fill('#pocket-amount','148');
  await page.click('#pocket-take');
  assert.equal(await page.isVisible('#btn-confirm-ok'),false);
  assert.equal(await page.textContent('#pocket-all'),'ถอนทั้งหมด ฿147.51');
  await page.click('#pocket-all');
  await page.click('#btn-confirm-ok');
  await waitJournal(page,8);
  assert.equal(await page.textContent('#pocket-actual-fixed'),'฿0');
  assert.equal(await page.textContent('#pocket-quick'),'หยอดตามแผนวันนี้ ฿99.99');
  assert.equal(await page.locator('#pocket-history li').count(),2);
  await page.locator('#pocket-history li').filter({hasText:'2 ใบ'}).locator('button').click();
  assert.equal(await page.isVisible('#btn-confirm-ok'),false);
  assert.match(await page.textContent('#pocket-message'),/ย้อนรายการไม่ได้/);
  assert.equal(Object.keys(await journal(page)).length,8);
  assert.equal(await page.textContent('#pocket-more'),'ดูเพิ่มเติม (อีก 5 รายการ)');
  await page.click('#pocket-more');
  assert.equal(await page.locator('#pocket-history li').count(),7);
  assert.equal(await page.textContent('#pocket-more'),'แสดงน้อยลง');
  await page.click('#pocket-more');
  assert.equal(await page.locator('#pocket-history li').count(),2);
});

for(const scenario of ['zero','complete','excess']) {
  test('Pocket: '+scenario+' requires a voluntary jar and saves the full input only after confirmation',async t=>{
    const seed=scenario==='zero'?{}:pocketSeed;
    const {page}=await openFixture(t,{storage:seed});
    await openPocket(page);
    if(scenario==='complete') {
      await page.click('#pocket-quick');
      await page.click('#btn-confirm-ok');
      await waitJournal(page,2);
    }
    if(scenario==='zero') assert.equal(await page.textContent('#pocket-head'),'ยังไม่ได้ตั้งค่า');
    const n=scenario==='complete'?2:0;
    await page.fill('#pocket-amount','315.01');
    await page.click('#pocket-add');
    assert.equal(await page.isVisible('#btn-confirm-ok'),false);
    await page.click('#pocket-card-fixed');
    await page.click('#pocket-add');
    assert.equal(Object.keys(await journal(page)).length,n);
    await page.click('#btn-confirm-ok');
    await waitJournal(page,n+1);
    assert.equal(Object.values(await journal(page)).at(-1).satang,31501);
    assert.equal(Object.values(await journal(page)).at(-1).jar,'fixed');
  });
}

test('Pocket: negative legacy balance shows review, preserves history and blocks debit',async t=>{
  const pocketEntries={legacy:pocketEntry('wear',-1)};
  const {page}=await openFixture(t,{storage:{...pocketSeed,vroomi_cfg_v1:{pocketEntries}}});
  await page.click('#tab-btn-history');
  assert.equal(await page.textContent('#pocket-head'),'กรุณาทวนรายการ');
  assert.equal(await page.textContent('#pocket-sub'),'');
  await page.click('#smart-pocket summary');
  await page.click('#pocket-card-wear');
  await page.fill('#pocket-amount','1');
  await page.click('#pocket-take');
  assert.equal(await page.isVisible('#btn-confirm-ok'),false);
  assert.deepEqual(await journal(page),pocketEntries);
  assert.match(await page.textContent('#pocket-history'),/−฿0.01/);
});

test('Pocket: second tab updates closed header and invalidates stale withdrawal and daily split',async t=>{
  const {page}=await openFixture(t,{storage:pocketSeed});
  await page.click('#tab-btn-history');
  const other=await page.context().newPage();
  await other.clock.setFixedTime(new Date('2026-12-11T15:00:00Z'));
  await other.goto(origin);
  await openPocket(other);
  await other.click('#pocket-card-wear');
  await other.fill('#pocket-amount','30');
  await other.click('#pocket-add');
  await other.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-head').textContent==='เก็บแล้วบางส่วน');
  assert.equal(await page.locator('#smart-pocket').evaluate(n=>n.open),false);
  assert.equal(await page.textContent('#pocket-sub'),'วันนี้เหลือแยกอีก ฿285');
  await page.click('#smart-pocket > summary');
  await page.click('#pocket-card-wear');
  for(const p of [page,other]){
    await p.fill('#pocket-amount','20');
    await p.click('#pocket-take');
    assert.ok(await p.isVisible('#btn-confirm-ok'));
  }
  await other.click('#btn-confirm-ok');
  await waitJournal(page,2);
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-all').textContent==='ถอนทั้งหมด ฿10');
  assert.equal(Object.keys(await journal(page)).length,2);
  await page.click('#pocket-quick');
  await other.click('#pocket-quick');
  await other.click('#btn-confirm-ok');
  await waitJournal(page,4);
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-message').textContent.includes('แผนวันนี้เปลี่ยนแล้ว'));
  assert.equal(Object.keys(await journal(page)).length,4);
  assert.equal(await page.textContent('#pocket-head'),'วันนี้ครบตามแผน ✓');
});

test('Pocket: actual HD image remains visible through deliberately delayed decode and 99.99%',async t=>{
  const {page}=await openFixture(t,{storage:pocketSeed});
  await openPocket(page);
  await page.click('#pocket-card-wear');
  await page.waitForSelector('#jar-picture[src$="empty.webp"]:visible');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{
    const decode=HTMLImageElement.prototype.decode;
    window.pending=[];
    HTMLImageElement.prototype.decode=async function(){
      await decode.call(this);
      if(this.src.endsWith('medium.webp')) await new Promise(resolve=>window.pending.push(resolve));
    };
  });
  for(const [amount,level] of [['30','low'],['69.99','medium'],['0.01','full']]) {
    await page.fill('#pocket-amount',amount);
    await page.click('#pocket-add');
    await page.click('#btn-confirm-ok');
    if(level==='medium') {
      await page.waitForFunction(()=>window.pending.length>0);
      for(let i=0;i<6;i++) {
        await page.evaluate(()=>new Promise(requestAnimationFrame));
        assert.ok(await page.isVisible('#jar-picture[src$="low.webp"]'));
        assert.equal(await page.isVisible('#vroom-jar'),false);
      }
      await page.evaluate(()=>window.pending.forEach(done=>done()));
    }
    await page.waitForSelector('#jar-picture[src$="'+level+'.webp"]:visible');
    assert.equal(await page.locator('#jar-picture').evaluate(n=>n.naturalWidth),384);
  }
});

test('Pocket: zero-shift configured rest day, shield and reduced motion suppress withdrawal effects',async t=>{
  const {page}=await openFixture(t,{storage:{vroomi_cfg_v1:{includeWear:true,pocketEntries:{a:pocketEntry('wear',10000)}}}});
  await openPocket(page);
  assert.equal(await page.textContent('#pocket-head'),'วันนี้พักเก็บได้');
  await page.click('#pocket-card-wear');
  await page.evaluate(()=>{
    window.motion=[];
    document.querySelector('#smart-pocket').addEventListener('animationstart',e=>window.motion.push(e.animationName));
  });
  for (const reduced of [false,true]) {
    await page.evaluate(flag=>{
      document.body.classList.toggle('dark-mode',!flag);
      document.body.classList.toggle('eye-shield-on',!flag);
    },reduced);
    await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
    await page.fill('#pocket-amount','1');
    await page.click('#pocket-take');
    await page.click('#btn-confirm-ok');
    await waitJournal(page,reduced?3:2);
    await page.waitForTimeout(240);
    assert.deepEqual(await page.evaluate(()=>window.motion),[]);
  }
});

test('Pocket: quick cancel preserves draft, concurrent shift edit invalidates Confirm',async t=>{
  const {page}=await openFixture(t,{storage:pocketSeed});
  await openPocket(page);
  await page.fill('#pocket-amount','42.05');
  await page.click('#pocket-quick');
  await page.click('#btn-confirm-cancel');
  assert.equal(await page.inputValue('#pocket-amount'),'42.05');
  await page.click('#pocket-quick');
  await page.evaluate(()=>{localStorage.vroomi_logs_v1='[]';});
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-message').textContent.includes('ข้อมูลกะเปลี่ยน'));
  assert.deepEqual(await journal(page),{});
});

test('Pocket: a withdrawal between group review and save rejects both compensations',async t=>{
  const {page}=await openFixture(t,{storage:pocketSeed});
  await openPocket(page);
  await page.click('#pocket-quick');
  await page.click('#btn-confirm-ok');
  await waitJournal(page,2);
  await page.click('#pocket-history button');
  await page.evaluate(entry=>{
    const cfg=JSON.parse(localStorage.vroomi_cfg_v1);
    cfg.pocketEntries.other=entry;
    localStorage.vroomi_cfg_v1=JSON.stringify(cfg);
  },pocketEntry('wear',-1));
  await page.click('#btn-confirm-ok');
  await page.waitForFunction(()=>document.querySelector('#pocket-message').textContent.includes('ย้อนรายการไม่ได้'));
  const entries=await journal(page);
  assert.equal(Object.keys(entries).length,3);
  assert.ok(!Object.keys(entries).some(k=>k.startsWith('undo_')));
});

test('Deleting all shifts on a day clears stale zero rental/tax snapshots so re-logging deducts new installment and tax', async t => {
  const pastDay = '2026-12-10';
  const {page, errors} = await openFixture(t, {
    storage: {
      vroomi_cfg_v1: { rentalOn: false, rentalAmt: 0, rentalMonthlyAmt: 0, taxInsOn: false, taxPrbYr: 0, taxRegYr: 0, taxInsYr: 0 },
      vroomi_logs_v1: [record(701, { isoDate: pastDay, payout: 1000, net: 895, cashFlow: 895 })],
      vroomi_daily_fixed_v1: { [pastDay]: 250 },
      vroomi_daily_tax_v1: { [pastDay]: 20 }
    }
  });

  // 1. Log a shift on today with rental & tax OFF
  await page.fill('#inp-payout', '1000');
  await page.fill('#inp-km', '10');
  await page.click('#btn-save-today');
  if (await page.isVisible('#btn-confirm-ok')) await page.click('#btn-confirm-ok');
  await page.waitForFunction((d) => JSON.parse(localStorage.vroomi_logs_v1 || '[]').some(r => r.isoDate === d), day);

  const afterFirst = await page.evaluate(() => ({
    fixed: JSON.parse(localStorage.vroomi_daily_fixed_v1 || '{}'),
    tax: JSON.parse(localStorage.vroomi_daily_tax_v1 || '{}'),
    logs: JSON.parse(localStorage.vroomi_logs_v1 || '[]')
  }));
  assert.equal(afterFirst.fixed[day], 0);
  assert.equal(afterFirst.tax[day], 0);
  const firstId = afterFirst.logs.find(r => r.isoDate === day).id;

  // 2. Delete today's shift and verify orphan snapshots for today are removed while pastDay stays intact
  await page.click('#tab-btn-history');
  await page.click(`[data-del="${firstId}"]`);
  await page.click('#btn-confirm-ok');
  await page.waitForFunction((d) => !JSON.parse(localStorage.vroomi_logs_v1 || '[]').some(r => r.isoDate === d), day);

  const afterDelete = await page.evaluate(() => ({
    fixed: JSON.parse(localStorage.vroomi_daily_fixed_v1 || '{}'),
    tax: JSON.parse(localStorage.vroomi_daily_tax_v1 || '{}')
  }));
  assert.equal(Object.prototype.hasOwnProperty.call(afterDelete.fixed, day), false);
  assert.equal(Object.prototype.hasOwnProperty.call(afterDelete.tax, day), false);
  assert.equal(afterDelete.fixed[pastDay], 250);
  assert.equal(afterDelete.tax[pastDay], 20);

  // 3. Enable monthly installment (9,000/mo => 300/day) and tax/insurance (3,650/yr => 10/day) in Settings
  await page.click('#btn-open-vehicle');
  await page.check('#cfg-rental-on');
  await page.click('#cfg-rental-mode-monthly');
  await page.fill('#cfg-rental-monthly-amt', '9000');
  await page.check('#cfg-tax-on');
  await page.fill('#cfg-tax-prb', '0');
  await page.fill('#cfg-tax-reg', '0');
  await page.fill('#cfg-tax-ins', '3650');
  await page.click('#btn-save-vehicle');
  await page.waitForSelector('#modal-vehicle', { state: 'hidden' });

  // 4. Re-log a new shift on the same day and confirm installment & tax are freshly captured and deducted
  await page.click('#tab-btn-today');
  await page.fill('#inp-payout', '1000');
  await page.fill('#inp-km', '10');
  await page.click('#btn-save-today');
  if (await page.isVisible('#btn-confirm-ok')) await page.click('#btn-confirm-ok');
  await page.waitForFunction((d) => JSON.parse(localStorage.vroomi_logs_v1 || '[]').some(r => r.isoDate === d), day);

  const afterRelog = await page.evaluate(() => ({
    fixed: JSON.parse(localStorage.vroomi_daily_fixed_v1 || '{}'),
    tax: JSON.parse(localStorage.vroomi_daily_tax_v1 || '{}'),
    logs: JSON.parse(localStorage.vroomi_logs_v1 || '[]')
  }));
  assert.equal(afterRelog.fixed[day], 300);
  assert.equal(afterRelog.tax[day], 10);
  assert.equal(afterRelog.logs.find(r => r.isoDate === day).fixedKind, 'monthly');
  // Past day with saved shift must remain completely untouched
  assert.equal(afterRelog.fixed[pastDay], 250);
  assert.equal(afterRelog.tax[pastDay], 20);
  assert.deepEqual(errors, []);
});

test('QA-001 Staging hostname hides migration banner and shows compact STAGING badge, legacy workers.dev keeps notice', async t => {
  const staging = await openFixture(t, { origin: 'https://vroomi-app-staging.peet2208.workers.dev' });
  assert.equal(await staging.page.isVisible('#vroomi-domain-notice'), false);
  assert.equal(await staging.page.isVisible('#vroomi-staging-badge'), true);
  assert.match(await staging.page.textContent('#vroomi-staging-badge'), /STAGING/);
  assert.deepEqual(staging.errors, []);

  const legacy = await openFixture(t, { origin: 'https://vroomi-app.peet2208.workers.dev' });
  assert.equal(await legacy.page.isVisible('#vroomi-domain-notice'), true);
  assert.equal(await legacy.page.isVisible('#vroomi-staging-badge'), false);
  assert.deepEqual(legacy.errors, []);
});

test('QA-002 & QA-004 edit-date moves snapshots cleanly without altering other days and clear-all rolls back on storage failure', async t => {
  const dayA = '2026-12-11';
  const dayB = '2026-12-09';
  const dayC = '2026-12-08';
  const { page, errors } = await openFixture(t, {
    storage: {
      vroomi_cfg_v1: { rentalOn: true, rentalMode: 'monthly', rentalMonthlyAmt: 9000, rentalAmt: 300, taxInsOn: true, taxPrbYr: 0, taxRegYr: 0, taxInsYr: 3650 },
      vroomi_logs_v1: [
        record(711, { isoDate: dayA, payout: 1000, fixedKind: 'monthly' }),
        record(712, { isoDate: dayC, payout: 1200, fixedKind: 'monthly' })
      ],
      vroomi_daily_fixed_v1: { [dayA]: 180, [dayC]: 250 },
      vroomi_daily_tax_v1: { [dayA]: 15, [dayC]: 20 }
    }
  });

  // 1. Edit shift 711 from Day A (only shift on Day A) to empty Day B
  await page.click('#tab-btn-history');
  await page.click('[data-edit="711"]');
  await page.evaluate((d) => {
    const inp = document.getElementById('inp-date');
    inp.value = d;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }, dayB);
  await page.click('#btn-save-today');
  if (await page.isVisible('#btn-confirm-ok')) await page.click('#btn-confirm-ok');
  await page.waitForFunction((d) => JSON.parse(localStorage.vroomi_logs_v1 || '[]').some(r => r.id === 711 && r.isoDate === d), dayB);

  const afterMoveToEmpty = await page.evaluate(() => ({
    fixed: JSON.parse(localStorage.vroomi_daily_fixed_v1 || '{}'),
    tax: JSON.parse(localStorage.vroomi_daily_tax_v1 || '{}')
  }));
  assert.equal(Object.prototype.hasOwnProperty.call(afterMoveToEmpty.fixed, dayA), false);
  assert.equal(Object.prototype.hasOwnProperty.call(afterMoveToEmpty.tax, dayA), false);
  assert.equal(afterMoveToEmpty.fixed[dayB], 300);
  assert.equal(afterMoveToEmpty.tax[dayB], 10);
  assert.equal(afterMoveToEmpty.fixed[dayC], 250);
  assert.equal(afterMoveToEmpty.tax[dayC], 20);

  // 2. Edit shift 711 from Day B onto Day C (already has shift 712 with 250/20 snapshot)
  await page.click('#tab-btn-history');
  await page.click('[data-edit="711"]');
  await page.evaluate((d) => {
    const inp = document.getElementById('inp-date');
    inp.value = d;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }, dayC);
  await page.click('#btn-save-today');
  if (await page.isVisible('#btn-confirm-ok')) await page.click('#btn-confirm-ok');
  await page.waitForFunction((d) => JSON.parse(localStorage.vroomi_logs_v1 || '[]').filter(r => r.isoDate === d).length === 2, dayC);

  const afterMoveToExisting = await page.evaluate(() => ({
    fixed: JSON.parse(localStorage.vroomi_daily_fixed_v1 || '{}'),
    tax: JSON.parse(localStorage.vroomi_daily_tax_v1 || '{}')
  }));
  assert.equal(Object.prototype.hasOwnProperty.call(afterMoveToExisting.fixed, dayB), false);
  assert.equal(Object.prototype.hasOwnProperty.call(afterMoveToExisting.tax, dayB), false);
  assert.equal(afterMoveToExisting.fixed[dayC], 250);
  assert.equal(afterMoveToExisting.tax[dayC], 20);

  // 3. Simulate storage-full failure during btnClearAll and verify atomic rollback
  await page.click('#tab-btn-history');
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__origSetItem = orig;
    Storage.prototype.setItem = function (k, v) {
      if (String(k).includes('vroomi_logs_v1')) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      return orig.call(this, k, v);
    };
  });
  await page.click('#btn-clear-all');
  await page.click('#btn-confirm-ok');
  await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });

  const afterFailedClear = await page.evaluate(() => ({
    logs: JSON.parse(localStorage.vroomi_logs_v1 || '[]'),
    fixed: JSON.parse(localStorage.vroomi_daily_fixed_v1 || '{}'),
    tax: JSON.parse(localStorage.vroomi_daily_tax_v1 || '{}')
  }));
  assert.equal(afterFailedClear.logs.length, 2);
  assert.equal(afterFailedClear.fixed[dayC], 250);
  assert.equal(afterFailedClear.tax[dayC], 20);
  assert.deepEqual(errors, []);
});

test('Energy Insights: 7 petrol & 7 EV brands, 5 rolling periods, unit separation, Top 3 + others, legacy EA / Elex preserved', async t => {
  const energyCardReqs = [];
  const { page, errors } = await openFixture(t, {
    storage: {
      vroomi_cfg_v1: { vehicleType: 'car', fuelId: 'g95' },
      vroomi_fuel_logs_v1: [
        // Within 7d (2026-12-05..2026-12-11)
        { id: 1, isoDate: '2026-12-10', brand: 'ปตท.', fuelId: 'g95', unit: 'ลิตร', baht: 1000, price: 40, liters: 25, odo: 10100, fullTank: true },
        { id: 2, isoDate: '2026-12-08', brand: 'บางจาก', fuelId: 'g95', unit: 'ลิตร', baht: 600, price: 40, liters: 15, odo: 10200, fullTank: true },
        // Within 1m (2026-11-12..2026-12-11) — adds 3rd & 4th brand + kg unit (must never sum with L)
        { id: 3, isoDate: '2026-11-25', brand: 'เชลล์', fuelId: 'g95', unit: 'ลิตร', baht: 400, price: 40, liters: 10, odo: 10300, fullTank: true },
        { id: 4, isoDate: '2026-11-20', brand: 'ซัสโก้', fuelId: 'ngv', unit: 'กก.', baht: 200, price: 20, liters: 10, odo: 10350, fullTank: true },
        // Within 3m (2026-09-12..2026-12-11)
        { id: 5, isoDate: '2026-10-05', brand: 'PT', fuelId: 'g95', unit: 'ลิตร', baht: 800, price: 40, liters: 20, odo: 10400, fullTank: true },
        // Within 6m (2026-06-12..2026-12-11) — legacy EV brand EA / Elex with kWh unit
        { id: 6, isoDate: '2026-07-15', brand: 'EA / Elex', fuelId: 'ev_dc', unit: 'หน่วย', baht: 500, price: 5, liters: 100, odo: 10500, fullTank: true },
        // Within 1y (2025-12-12..2026-12-11)
        { id: 7, isoDate: '2026-01-10', brand: 'คาลเท็กซ์', fuelId: 'g95', unit: 'ลิตร', baht: 900, price: 40, liters: 22.5, odo: 10600, fullTank: true },
        // Outside 1y (must be excluded)
        { id: 8, isoDate: '2025-12-01', brand: 'คาลเท็กซ์', fuelId: 'g95', unit: 'ลิตร', baht: 5000, price: 40, liters: 125, odo: 9000, fullTank: true }
      ]
    },
    beforeGoto: async (p) => {
      p.on('request', (r) => {
        if (r.url().includes('/illustrations/energy-cards/')) energyCardReqs.push(r.url());
      });
    }
  });

  // Open Tools -> Vehicle -> Fuel Logbook
  await page.click('#tab-btn-tools');
  await page.click('#driver-vehicle-open');
  await page.click('#sub-btn-fuellog');

  // Verify 0 energy-card WebP requests before opening share modal (lazy-load only)
  assert.deepEqual(energyCardReqs, []);

  // Verify Petrol brand list (7)
  await page.click('#btn-fl-toggle-form');
  const petrolBrands = await page.locator('#fl-brand-chips [data-fl-brand]').allTextContents();
  assert.deepEqual(petrolBrands, ['ปตท.', 'บางจาก', 'เชลล์', 'คาลเท็กซ์', 'PT', 'ซัสโก้', 'อื่น ๆ']);

  // Default this_month period (2026-12-01..2026-12-11): ids 1..2 = 1600 baht, 2 fills, 40 L
  assert.match(await page.textContent('#fl-ins-summary-sub'), /เดือนนี้ • ธ\.ค\. 2569/);
  assert.equal(await page.textContent('#fl-ins-total'), '฿1,600');
  assert.equal(await page.textContent('#fl-ins-count'), '2 ครั้ง');
  assert.equal(await page.textContent('#fl-ins-vol'), '≈40 ล.');

  // last_month period (2026-11-01..2026-11-30): ids 3..4 = 600 baht, 10 L + 10 kg separated
  await page.click('#fl-period-insights [data-fl-period="last_month"]');
  assert.match(await page.textContent('#fl-ins-summary-sub'), /เดือนก่อน • พ\.ย\. 2569/);
  assert.equal(await page.textContent('#fl-ins-total'), '฿600');
  assert.equal(await page.textContent('#fl-ins-count'), '2 ครั้ง');
  const volLastMonth = await page.textContent('#fl-ins-vol');
  assert.match(volLastMonth, /≈10 ล\./);
  assert.match(volLastMonth, /≈10 กก\./);

  // 7d period: ids 1..2 = 1600 baht, 2 fills, 40 L
  await page.click('#fl-period-insights [data-fl-period="7d"]');
  assert.equal(await page.textContent('#fl-ins-total'), '฿1,600');
  assert.equal(await page.textContent('#fl-ins-count'), '2 ครั้ง');
  assert.equal(await page.textContent('#fl-ins-vol'), '≈40 ล.');

  // 3m calendar period (2026-10-01..2026-12-11): ids 1..5 = 3000 baht (ปตท. 1000, PT 800, บางจาก 600, others 600)
  await page.click('#fl-period-insights [data-fl-period="3m"]');
  assert.equal(await page.textContent('#fl-ins-total'), '฿3,000');
  assert.equal(await page.textContent('#fl-ins-count'), '5 ครั้ง');
  const top3m = await page.textContent('#fl-ins-top3');
  assert.match(top3m, /ปตท\..*PT.*บางจาก/);
  assert.match(top3m, /รายการอื่นรวม.*฿600/);

  // this_year period (2026-01-01..2026-12-11): ids 1..7 = 4400 baht, preserves L + kg + kWh separated, excludes id 8 (2025)
  await page.click('#fl-period-insights [data-fl-period="this_year"]');
  assert.match(await page.textContent('#fl-ins-summary-sub'), /ปีนี้ • 2569/);
  assert.equal(await page.textContent('#fl-ins-total'), '฿4,400');
  assert.equal(await page.textContent('#fl-ins-count'), '7 ครั้ง');
  const volYear = await page.textContent('#fl-ins-vol');
  assert.match(volYear, /≈92\.5 ล\./);
  assert.match(volYear, /≈10 กก\./);
  assert.match(volYear, /≈100 หน่วย/);

  // Verify EV brand list (7) + legacy EA / Elex intact in storage & EV Top 3
  const evFixture = await openFixture(t, {
    storage: {
      vroomi_cfg_v1: { vehicleType: 'car', fuelId: 'ev_dc' },
      vroomi_fuel_logs_v1: [
        { id: 11, isoDate: '2026-12-10', brand: 'EA / Elex', fuelId: 'ev_dc', unit: 'หน่วย', baht: 450, price: 7.5, liters: 60, odo: 20100, fullTank: true },
        { id: 12, isoDate: '2026-12-09', brand: 'EV Station PluZ', fuelId: 'ev_dc', unit: 'หน่วย', baht: 300, price: 7.5, liters: 40, odo: 20200, fullTank: true },
        { id: 13, isoDate: '2026-12-07', brand: 'ชาร์จบ้าน', fuelId: 'ev_home', unit: 'หน่วย', baht: 150, price: 4.5, liters: 33.3, odo: 20300, fullTank: true }
      ]
    }
  });
  await evFixture.page.click('#tab-btn-tools');
  await evFixture.page.click('#driver-vehicle-open');
  await evFixture.page.click('#sub-btn-fuellog');
  await evFixture.page.click('#btn-fl-toggle-form');
  const evBrands = await evFixture.page.locator('#fl-brand-chips [data-fl-brand]').allTextContents();
  assert.deepEqual(evBrands, ['ชาร์จบ้าน', 'EV Station PluZ', 'PEA VOLTA', 'EA Anywhere', 'EleX by EGAT', 'MEA EV', 'อื่น ๆ']);
  assert.match(await evFixture.page.textContent('#fl-ins-top3'), /EA \/ Elex.*EV Station PluZ.*ชาร์จบ้าน/);
  assert.equal(await evFixture.page.evaluate(() => JSON.parse(localStorage.vroomi_fuel_logs_v1)[0].brand), 'EA / Elex');
  assert.match(await evFixture.page.textContent('#fl-ins-top3-title'), /เทียบค่าชาร์จ EV/);
  assert.match(await evFixture.page.textContent('#fl-brand-insight-title'), /เทียบค่าชาร์จ EV/);
  await evFixture.page.evaluate(()=>{
    window.cardLines=[];
    const proto=CanvasRenderingContext2D.prototype,draw=proto.fillText;
    proto.fillText=function(text,...args){
      if(this.canvas.width===1080) window.cardLines.push(String(text));
      return draw.call(this,text,...args);
    };
  });
  await evFixture.page.click('#btn-open-energy-card');
  await evFixture.page.waitForSelector('#vec-preview-img:visible');
  const card=await evFixture.page.evaluate(()=>window.cardLines.join(' '));
  assert.match(card,/เทียบค่าชาร์จ EV/);
  assert.doesNotMatch(card,/เทียบปั๊ม|เทียบค่าน้ำมัน|ปั๊ม\/จุดชาร์จ/);
  assert.deepEqual(evFixture.errors, []);
  assert.deepEqual(errors, []);
});

test('Energy Share Card: lazy-loaded 4 themes render 1080x1350 PNG and 2-source auto-fallback switches cleanly', async t => {
  const loadedBgs = [];
  const { page, errors } = await openFixture(t, {
    storage: {
      vroomi_cfg_v1: { vehicleType: 'car', fuelId: 'g95' },
      vroomi_fuel_logs_v1: [
        { id: 21, isoDate: '2026-11-28', brand: 'ปตท.', fuelId: 'g95', unit: 'ลิตร', baht: 1200, price: 40, liters: 30, odo: 11000, fullTank: true },
        { id: 22, isoDate: '2026-11-20', brand: 'บางจาก', fuelId: 'g95', unit: 'ลิตร', baht: 800, price: 40, liters: 20, odo: 11300, fullTank: true }
      ],
      vroomi_logs_v1: [
        record(901, { isoDate: '2026-12-10', km: 120, energyCost: 300 }),
        record(902, { isoDate: '2026-12-09', km: 80, energyCost: 200 })
      ]
    },
    beforeGoto: async (p) => {
      p.on('request', (r) => {
        if (r.url().includes('/illustrations/energy-cards/')) loadedBgs.push(new URL(r.url()).pathname);
      });
    }
  });

  page.setDefaultTimeout(20000); // Allow software canvas encoding in headless Chromium.
  // Zero lazy background fetches on initial load
  assert.deepEqual(loadedBgs, []);

  // Open Energy Share Card from Summary tab (default this_month has shifts only -> Auto-Fallback to shifts!)
  await page.click('#tab-btn-history');
  await page.click('#btn-open-energy-card-summary');
  await page.waitForSelector('#vroomi-energy-backdrop.open');
  await page.waitForSelector('#vec-preview-img:visible');

  const checkPng1080x1350 = async () => {
    await page.waitForSelector('#vec-preview-img:visible');
    const dims = await page.locator('#vec-preview-img').evaluate((img) => [img.naturalWidth, img.naturalHeight]);
    assert.deepEqual(dims, [1080, 1350]);
    assert.equal(await page.isDisabled('#vec-btn-download'), false);
  };

  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-period'), 'this_month');
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-source'), 'shifts');
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-auto-fallback'), 'true');
  assert.match(await page.textContent('#vec-source-note'), /อัตโนมัติ/);
  await checkPng1080x1350();

  // Switch to last_month (2026-11 has fuelLogs -> fuellog source!)
  await page.click('#vroomi-energy-backdrop [data-vec-period="last_month"]');
  await checkPng1080x1350();
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-source'), 'fuellog');
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-auto-fallback'), 'false');

  // Switch across all 4 themes: Light, Dark (pure canvas), NY2027 Green, NY2027 Red
  for (const [themeId, expectedBg] of [
    ['light', '/illustrations/energy-cards/energy-bg-light.webp'],
    ['dark', null],
    ['ny2027-green', '/illustrations/energy-cards/energy-ny2027-green.webp'],
    ['ny2027-red', '/illustrations/energy-cards/energy-ny2027-red.webp']
  ]) {
    await page.click(`[data-vec-theme="${themeId}"]`);
    await checkPng1080x1350();
    assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-theme'), themeId);
    if (expectedBg) assert.ok(loadedBgs.includes(expectedBg), `Expected ${expectedBg} to be lazy-loaded`);
  }

  // Switch period to 7d (no fuelLogs in 7d, shifts exist -> Auto-Fallback to shifts!)
  await page.click('#vroomi-energy-backdrop [data-vec-period="7d"]');
  await checkPng1080x1350();
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-source'), 'shifts');
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-auto-fallback'), 'true');

  // Manual toggle back to fuellog and then shifts works cleanly
  await page.click('#vec-src-fuellog');
  await checkPng1080x1350();
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-source'), 'fuellog');

  await page.click('#vec-src-shifts');
  await checkPng1080x1350();
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop', 'data-source'), 'shifts');

  await page.click('#vec-close');
  assert.equal(await page.locator('#vroomi-energy-backdrop.open').count(), 0);
  assert.deepEqual(errors, []);
});

test('Hotspots Live Weather + PM2.5 + Events: city persistence, rain warning, moto tip, and honest timeNote', async t => {
  const weatherHits = [];
  const api = (req, url) => {
    if (url.pathname === '/api/weather') {
      const city = url.searchParams.get('city') || 'bkk';
      weatherHits.push(city);
      if (city === 'cnx') {
        return { json: { ok: true, city: 'cnx', cityLabel: 'เชียงใหม่', tempC: 26.5, weatherIcon: '🌧️', weatherTh: 'ฝนตก', rainProbNow: 50, peakRainProb6h: 65, peakRainHour: '18:00', pm25: 55.2, pm25LevelTh: 'เริ่มมีผลกระทบ', source: 'Open-Meteo', updatedAt: '2026-12-11T15:00:00Z' } };
      }
      return { json: { ok: true, city: 'bkk', cityLabel: 'กรุงเทพฯ', tempC: 31.0, weatherIcon: '⛅', weatherTh: 'มีเมฆบางส่วน', rainProbNow: 10, peakRainProb6h: 60, peakRainHour: '19:00', pm25: 28.4, pm25LevelTh: 'ปานกลาง', source: 'Open-Meteo', updatedAt: '2026-12-11T15:00:00Z' } };
    }
    if (url.pathname === '/api/hotspots') {
      return {
        json: {
          ok: true,
          today: day,
          tomorrow: '2026-12-12',
          airports: [
            { id: 'BKK', name: 'สุวรรณภูมิ', peaks: ['07:00–10:00'], location: 'Suvarnabhumi Airport', liveFlightUrl: 'https://suvarnabhumi.airportthai.co.th/flight' },
            { id: 'DMK', name: 'ดอนเมือง', peaks: ['06:00–09:00'], location: 'Don Mueang Airport', liveFlightUrl: 'https://donmueang.airportthai.co.th/flight' }
          ],
          events: [
            { title: 'งานใหญ่ไม่มีเวลาปิด', venue: 'อิมแพ็ค เมืองทองธานี', hall: 'ชาเลนเจอร์', date: day, dayTag: 'วันนี้', dateLabel: '11 ธันวาคม 2569', endTime: null, timeNote: 'จัดวันนี้ • ตรวจเวลาที่เว็บผู้จัด', sourceName: 'IMPACT', sourceUrl: 'https://www.impact.co.th/th/visitors/event-calendar', mapsUrl: 'https://www.google.com/maps/dir/?api=1&destination=IMPACT&travelmode=driving&dir_action=navigate', verified: true },
            { title: 'งานไบเทคมีเวลาปิด', venue: 'ไบเทค บางนา (BITEC)', hall: 'EH 101', date: day, dayTag: 'วันนี้', dateLabel: '2026-12-11', endTime: '22:30', timeNote: 'ปิดประมาณ 22:30 น. (ตามเว็บผู้จัด)', sourceName: 'BITEC', sourceUrl: 'https://www.bitec.co.th/th/event/demo', mapsUrl: 'https://www.google.com/maps/dir/?api=1&destination=BITEC&travelmode=driving&dir_action=navigate', verified: true }
          ],
          sourcesStatus: { IMPACT: { ok: true, count: 1 }, QSNCC: { ok: false, count: 0, error: 'timeout' }, BITEC: { ok: true, count: 1 } },
          updatedAt: '2026-12-11T15:00:00Z'
        }
      };
    }
  };

  // Moto mode: weather rain warning + moto safety tip + hidden airport tab + opens directly to live events
  const { page, errors } = await openFixture(t, { storage: { vroomi_cfg_v1: { vehicleType: 'moto' } }, api });
  await page.click('#tab-btn-tools');
  await page.click('#driver-hotspots-open');
  await page.waitForFunction(() => document.querySelector('#driver-weather-main')?.textContent.includes('31°C'));
  assert.match(await page.textContent('#driver-weather-card'), /โอกาสฝน 60% ช่วง 19:00/);
  assert.match(await page.textContent('#driver-weather-card'), /PM2\.5 28\.4/);
  assert.match(await page.textContent('#driver-weather-card'), /Open-Meteo/);
  assert.equal(await page.isVisible('#driver-weather-moto-tip'), true);
  assert.match(await page.textContent('#driver-weather-moto-tip'), /เตรียมเสื้อกันฝน/);

  assert.equal(await page.isVisible('#driver-hotspots-air-tab'), false);
  await page.waitForSelector('#driver-hotspots-events article');
  assert.equal(await page.locator('#driver-hotspots-events article').count(), 2);
  const eventsText = await page.textContent('#driver-hotspots-events');
  assert.match(eventsText, /งานใหญ่ไม่มีเวลาปิด/);
  assert.match(eventsText, /เช็กเวลา ↗/);
  assert.match(eventsText, /งานไบเทคมีเวลาปิด/);
  assert.match(eventsText, /⏰ ~22:30 น\./);
  assert.match(eventsText, /ที่มา: IMPACT ↗/);
  assert.match(eventsText, /📍 นำทาง/);
  assert.doesNotMatch(eventsText, /11 ธันวาคม 2569/);
  assert.match(await page.textContent('#driver-hotspots-source'), /IMPACT • BITEC \(2 งานวันนี้–พรุ่งนี้\)/);

  // Switch weather city to Chiang Mai and verify localStorage persistence
  await page.selectOption('#driver-weather-city', 'cnx');
  await page.waitForFunction(() => document.querySelector('#driver-weather-main')?.textContent.includes('26.5°C'));
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_weather_city_v1')), 'cnx');
  assert.match(await page.textContent('#driver-weather-card'), /เชียงใหม่.*Open-Meteo/);
  assert.deepEqual(weatherHits, ['bkk', 'cnx']);
  assert.deepEqual(errors, []);
});

test('Hotspots Events: hides ended events >45m past close, sorts 3 groups, updates count, and handles empty state', async t => {
  const tomorrow = '2026-12-12';
  let eventList = [
    { title: 'งานพรุ่งนี้เช้า', venue: 'ไบเทค บางนา (BITEC)', date: tomorrow, dayTag: 'พรุ่งนี้', endTime: '17:00', timeNote: 'ปิดประมาณ 17:00 น. (ตามเว็บผู้จัด)', sourceName: 'BITEC', verified: true },
    { title: 'งานวันนี้ไม่มีเวลา', venue: 'อิมแพ็ค เมืองทองธานี', date: day, dayTag: 'วันนี้', endTime: null, timeNote: 'จัดวันนี้ • ตรวจเวลาที่เว็บผู้จัด', sourceName: 'IMPACT', verified: true },
    { title: 'งานเลิกแล้วเกิน45นาที', venue: 'ศูนย์ฯ สิริกิติ์ (QSNCC)', date: day, dayTag: 'วันนี้', endTime: '18:00', timeNote: 'ปิดประมาณ 18:00 น. (ตามเว็บผู้จัด)', sourceName: 'QSNCC', verified: true },
    { title: 'งานเลิกจากtimeNote', venue: 'ศูนย์ฯ สิริกิติ์ (QSNCC)', date: day, dayTag: 'วันนี้', endTime: null, timeNote: 'ปิดประมาณ 18:10 น. (ตามเว็บผู้จัด)', sourceName: 'QSNCC', verified: true },
    { title: 'งานดึก2130', venue: 'ไบเทค บางนา (BITEC)', date: day, dayTag: 'วันนี้', endTime: '21:30', timeNote: 'ปิดประมาณ 21:30 น. (ตามเว็บผู้จัด)', sourceName: 'BITEC', verified: true },
    { title: 'งานใกล้เลิก2000', venue: 'ไบเทค บางนา (BITEC)', date: day, dayTag: 'วันนี้', endTime: '20:00', timeNote: 'ปิดประมาณ 20:00 น. (ตามเว็บผู้จัด)', sourceName: 'BITEC', verified: true },
    { title: 'งานพอดี45นาที', venue: 'ศูนย์ฯ สิริกิติ์ (QSNCC)', date: day, dayTag: 'วันนี้', endTime: '18:15', timeNote: 'ปิดประมาณ 18:15 น. (ตามเว็บผู้จัด)', sourceName: 'QSNCC', verified: true }
  ];
  const api = (req, url) => {
    if (url.pathname === '/api/weather') {
      return { json: { ok: true, city: 'bkk', cityLabel: 'กรุงเทพฯ', tempC: 30, weatherIcon: '⛅', weatherTh: 'มีเมฆบางส่วน', rainProbNow: 10, peakRainProb6h: 20, peakRainHour: '20:00', pm25: 25, pm25LevelTh: 'ดี', source: 'Open-Meteo', updatedAt: '2026-12-11T12:00:00Z' } };
    }
    if (url.pathname === '/api/hotspots') {
      return {
        json: {
          ok: true,
          airports: [],
          events: eventList,
          sourcesStatus: { IMPACT: { ok: true, count: 1 }, QSNCC: { ok: true, count: 3 }, BITEC: { ok: true, count: 3 } },
          updatedAt: '2026-12-11T12:00:00Z'
        }
      };
    }
  };

  const { page, errors } = await openFixture(t, { api });
  // Set Bangkok time to 19:00 (12:00 UTC)
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  await page.click('#tab-btn-tools');
  await page.click('#driver-hotspots-open');
  await page.click('#driver-hotspots-events-tab');
  await page.waitForSelector('#driver-hotspots-events article');

  // At 19:00 BKK: 18:00 (+45m=18:45) and timeNote 18:10 (+45m=18:55) are hidden; 18:15 (+45m=19:00) stays.
  const titlesAt1900 = await page.locator('#driver-hotspots-events article h3').allTextContents();
  assert.deepEqual(titlesAt1900, [
    'งานพอดี45นาที',
    'งานใกล้เลิก2000',
    'งานดึก2130',
    'งานวันนี้ไม่มีเวลา',
    'งานพรุ่งนี้เช้า'
  ]);
  assert.match(await page.textContent('#driver-hotspots-source'), /\(5 งานวันนี้–พรุ่งนี้\)/);

  // Advance Bangkok time to 22:30 (15:30 UTC) and switch back to events tab -> all 3 timed today events hidden
  await page.clock.setFixedTime(new Date('2026-12-11T15:30:00Z'));
  await page.click('#driver-hotspots-air-tab');
  await page.click('#driver-hotspots-events-tab');
  const titlesAt2230 = await page.locator('#driver-hotspots-events article h3').allTextContents();
  assert.deepEqual(titlesAt2230, ['งานวันนี้ไม่มีเวลา', 'งานพรุ่งนี้เช้า']);
  assert.match(await page.textContent('#driver-hotspots-source'), /\(2 งานวันนี้–พรุ่งนี้\)/);

  // When all events are filtered out -> shows empty state and (0 งานวันนี้–พรุ่งนี้)
  eventList = [
    { title: 'งานจบไปแล้ว', venue: 'ไบเทค บางนา (BITEC)', date: day, dayTag: 'วันนี้', endTime: '17:00', timeNote: 'ปิดประมาณ 17:00 น. (ตามเว็บผู้จัด)', sourceName: 'BITEC', verified: true }
  ];
  await page.keyboard.press('Escape');
  await page.click('#driver-hotspots-open');
  await page.click('#driver-hotspots-events-tab');
  await page.waitForFunction(() => document.querySelector('#driver-hotspots-source')?.textContent.includes('(0 งานวันนี้–พรุ่งนี้)'));
  assert.equal(await page.locator('#driver-hotspots-events article').count(), 0);
  assert.match(await page.textContent('#driver-hotspots-events'), /ยังไม่มีงานวันนี้หรือพรุ่งนี้ที่ตรวจสอบข้อมูลได้/);
  assert.deepEqual(errors, []);
});

test('TASK 01 Vehicle Alert Deep Navigation: 1-tap to care docs, smooth/reduced scroll, highlight lifecycle, no date input focus', async t => {
  // Fixture clock is 2026-12-11 (BKK); 2026-12-26 is 15 days away (<= 30 urgent -> shows home banner)
  const { page, errors } = await openFixture(t, {
    storage: { vroomi_carcare_v1: { prbDate: '2026-12-26', taxDate: '', insDate: '' } }
  });
  await page.waitForSelector('#care-home-banner:not(.hidden)');
  assert.match(await page.textContent('#care-home-title'), /เอกสารรถใกล้ครบกำหนด/);

  // Instrument scrollIntoView to verify exact options and target without flaky timing
  await page.evaluate(() => {
    window.__scrollCalls = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function(arg) {
      window.__scrollCalls.push({ id: this.id, arg });
      return orig.call(this, arg);
    };
  });

  await page.click('#btn-care-home-view');
  // Immediately opens vehicle group + care panel without stopping on #driver-tools-home
  assert.equal(await page.isVisible('#view-tools'), true);
  assert.equal(await page.isVisible('#driver-tools-home'), false);
  assert.equal(await page.isVisible('#driver-vehicle-legacy'), true);
  assert.equal(await page.isVisible('#sub-panel-care'), true);
  await page.waitForFunction(() => document.getElementById('care-docs-section')?.classList.contains('care-doc-highlight'));
  const calls = await page.evaluate(() => window.__scrollCalls);
  assert.ok(calls.some(c => c.id === 'care-prb-row' && c.arg?.behavior === 'smooth' && c.arg?.block === 'center'));
  // Must NOT auto-focus any date input (no keyboard/date picker popup)
  assert.equal(await page.evaluate(() => document.activeElement?.tagName === 'INPUT'), false);
  // Highlight clears automatically after ~1.8s
  await page.waitForFunction(() => !document.getElementById('care-docs-section')?.classList.contains('care-doc-highlight'), { timeout: 4000 });

  // Verify prefers-reduced-motion switches to instant scroll ('auto') and static highlight, and repeated rapid clicks don't break
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.click('#tab-btn-today');
  await page.evaluate(() => {
    window.__scrollCalls = [];
    const btn = document.getElementById('btn-care-home-view');
    btn.click();
    btn.click();
  });
  await page.waitForFunction(() => document.getElementById('care-docs-section')?.classList.contains('care-doc-highlight'));
  const reducedCalls = await page.evaluate(() => window.__scrollCalls);
  assert.ok(reducedCalls.some(c => c.id === 'care-prb-row' && c.arg?.behavior === 'auto' && c.arg?.block === 'center'));
  assert.equal(await page.locator('#care-docs-section').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  assert.deepEqual(errors, []);
});

test('TASK 02 Unified Multi-Level Notification Badges: none/warning/urgent sync across 3 locations, boundaries, edits, reload, and Cloud Sync', async t => {
  const readDots = (page) => page.evaluate(() => ['dot-tab-tools', 'dot-card-vehicle', 'dot-sub-care'].map(id => {
    const el = document.getElementById(id);
    return { id, hidden: el.classList.contains('hidden'), sev: el.dataset.severity, label: el.getAttribute('aria-label') };
  }));
  const setCareDate = (page, id, iso) => page.evaluate(({ id, iso }) => {
    const el = document.getElementById(id);
    el.value = iso;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, { id, iso });

  // 1) None: all 3 hidden (doc > 90 days away: 2027-06-01)
  {
    const { page, errors } = await openFixture(t, {
      storage: { vroomi_carcare_v1: { prbDate: '2027-06-01', taxDate: '2027-06-01', insDate: '2027-06-01' } }
    });
    const dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, true); assert.equal(d.sev, 'none'); }
    assert.deepEqual(errors, []);
  }

  // 2) Boundary warning (day = 2026-12-11 -> +31 days = 2027-01-11 is warning, NOT urgent)
  {
    const { page, errors } = await openFixture(t, {
      storage: { vroomi_carcare_v1: { prbDate: '2027-01-11', taxDate: '', insDate: '' } }
    });
    const dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, false); assert.equal(d.sev, 'warning'); assert.match(d.label, /ล่วงหน้า/); }
    // Opening care panel without fixing MUST NOT clear badges
    await page.click('#tab-btn-tools');
    await page.click('#driver-vehicle-open');
    await page.click('#sub-btn-care');
    const afterView = await readDots(page);
    for (const d of afterView) { assert.equal(d.hidden, false); assert.equal(d.sev, 'warning'); }
    assert.deepEqual(errors, []);
  }

  // 3) Urgent + Warning -> urgent on all 3 -> fix urgent -> downgrades to warning -> fix warning -> none (no reload) + persists on reload
  {
    // 2027-01-10 is +30 days (urgent boundary); 2027-02-05 is +56 days (warning)
    const { page, errors } = await openFixture(t, {
      storage: { vroomi_carcare_v1: { prbDate: '2027-01-10', taxDate: '2027-02-05', insDate: '' } }
    });
    let dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, false); assert.equal(d.sev, 'urgent'); assert.match(d.label, /เร่งด่วน/); }

    // Open Care panel and update urgent PRB to 2027-12-01 -> all 3 downgrade to warning (amber) immediately
    await page.click('#btn-care-home-view');
    await setCareDate(page, 'care-prb-date', '2027-12-01');
    dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, false); assert.equal(d.sev, 'warning'); }

    // Reload page -> warning persists
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#dot-tab-tools');
    dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, false); assert.equal(d.sev, 'warning'); }

    // Now fix warning Tax date -> all 3 hidden immediately
    await page.click('#tab-btn-tools');
    await page.click('#driver-vehicle-open');
    await page.click('#sub-btn-care');
    await page.click('#sc-tab-docs');
    await setCareDate(page, 'care-tax-date', '2027-12-01');
    dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, true); assert.equal(d.sev, 'none'); }
    assert.deepEqual(errors, []);
  }

  // 4) Cloud Sync payload with urgent carCare updates all 3 badges without reload
  {
    const syncApi = (req, url) => {
      if (url.pathname === '/api/me') {
        return { json: { configured: true, loggedIn: true, user: { id: 'sub-badge-sync', sub: 'sub-badge-sync', email: 'sync@example.test', name: 'Sync Test' } } };
      }
      if (url.pathname === '/api/sync' && req.method() === 'GET') {
        return {
          json: {
            ok: true,
            accountId: 'sub-badge-sync',
            owner: 'sub-badge-sync',
            updatedAt: 9999999999999,
            payload: {
              logs: [],
              config: { vehicleType: 'car', fuelId: 'g95' },
              carCare: { prbDate: '2026-12-20', taxDate: '', insDate: '' }
            }
          }
        };
      }
    };
    const { page, errors } = await openFixture(t, { api: syncApi });
    await page.waitForFunction(() => document.getElementById('dot-card-vehicle')?.dataset.severity === 'urgent');
    const dots = await readDots(page);
    for (const d of dots) { assert.equal(d.hidden, false); assert.equal(d.sev, 'urgent'); }
    assert.deepEqual(errors, []);
  }
});

test('TASK 03 Global One-Tap SOS: opens from all tabs/sub-tabs, preserves draft & active timer, no auto-dial', async t => {
  const { page, errors } = await openFixture(t);
  let dialTriggered = false;
  await page.evaluate(() => {
    document.addEventListener('click', (e) => {
      if (e.target.closest('a[href^="tel:"]')) window.__telClicked = true;
    }, true);
  });

  // Enter draft values and start Shift Timer on Today tab
  await page.fill('#inp-payout', '777');
  await page.fill('#inp-km', '42');
  await page.click('#btn-timer-start');
  await page.waitForSelector('#btn-timer-pause:not(.hidden)');

  // 1) One-tap SOS from Today tab
  await page.click('#btn-header-sos');
  assert.equal(await page.isVisible('#view-tools'), true);
  assert.equal(await page.isVisible('#driver-tools-home'), false);
  assert.equal(await page.isVisible('#sub-panel-sos'), true);
  assert.match(await page.textContent('#sub-panel-sos'), /เบอร์ฉุกเฉิน/);
  dialTriggered = await page.evaluate(() => Boolean(window.__telClicked));
  assert.equal(dialTriggered, false);

  // Repeated SOS tap is idempotent
  await page.click('#btn-header-sos');
  assert.equal(await page.isVisible('#sub-panel-sos'), true);

  // Return to Today tab -> draft and running Shift Timer are completely intact
  await page.click('#tab-btn-today');
  assert.equal(await page.inputValue('#inp-payout'), '777');
  assert.equal(await page.inputValue('#inp-km'), '42');
  assert.equal(await page.isVisible('#btn-timer-pause'), true);

  // 2) One-tap SOS from Summary tab
  await page.click('#tab-btn-history');
  await page.click('#btn-header-sos');
  assert.equal(await page.isVisible('#sub-panel-sos'), true);

  // 3) Back to Tools grid -> One-tap SOS from Tools grid
  await page.click('#driver-vehicle-back');
  assert.equal(await page.isVisible('#driver-tools-home'), true);
  await page.click('#btn-header-sos');
  assert.equal(await page.isVisible('#sub-panel-sos'), true);

  // 4) Switch to Care sub-tab -> One-tap SOS from another vehicle sub-tab
  await page.click('#sub-btn-care');
  assert.equal(await page.isVisible('#sub-panel-care'), true);
  await page.click('#btn-header-sos');
  assert.equal(await page.isVisible('#sub-panel-sos'), true);
  assert.equal(await page.evaluate(() => Boolean(window.__telClicked)), false);
  assert.deepEqual(errors, []);
});

test('TASK 04 & 05D Responsive + Visual: vehicle card copy, 44px SOS touch target, zero overflow across 360-414px Light/Dark/Reduced Motion', async t => {
  const { page, errors } = await openFixture(t, {
    storage: { vroomi_carcare_v1: { prbDate: '2026-12-20', taxDate: '', insDate: '' } }
  });
  for (const width of [360, 375, 390, 414]) {
    await page.setViewportSize({ width, height: 800 });
    for (const dark of [false, true]) {
      await page.evaluate((d) => document.body.classList.toggle('dark-mode', d), dark);
      await page.emulateMedia({ reducedMotion: dark ? 'reduce' : 'no-preference' });

      // Check global utility bar & SOS touch target
      const barMetrics = await page.evaluate(() => {
        const bar = document.getElementById('global-utility-bar');
        const sos = document.getElementById('btn-header-sos');
        const veh = document.getElementById('btn-open-vehicle');
        const sync = document.getElementById('btn-header-sync');
        const theme = document.getElementById('btn-dark-toggle');
        const bSos = sos.getBoundingClientRect();
        const bVeh = veh.getBoundingClientRect();
        const bSync = sync.getBoundingClientRect();
        const bTheme = theme.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          barWrap: Math.max(bVeh.top, bSos.top, bSync.top, bTheme.top) - Math.min(bVeh.top, bSos.top, bSync.top, bTheme.top) > 6,
          sosW: bSos.width,
          sosH: bSos.height,
          noOverlap: bVeh.right <= bSos.left + 1 && bSos.right <= bSync.left + 1 && bSync.right <= bTheme.left + 1 && bTheme.right <= bar.getBoundingClientRect().right + 1
        };
      });
      assert.equal(barMetrics.overflow, false, `horizontal overflow at ${width}px dark=${dark}`);
      assert.equal(barMetrics.barWrap, false, `header wrapped at ${width}px dark=${dark}`);
      assert.ok(barMetrics.sosW >= 44 && barMetrics.sosH >= 44, `SOS touch target ${barMetrics.sosW}x${barMetrics.sosH} at ${width}px`);
      assert.equal(barMetrics.noOverlap, true, `header buttons overlapped at ${width}px dark=${dark}`);
    }
  }

  // Verify Task 04 vehicle card copy at 360px
  await page.setViewportSize({ width: 360, height: 800 });
  await page.click('#tab-btn-tools');
  const noteEl = page.locator('#driver-vehicle-open .tool-note');
  assert.equal((await noteEl.innerText()).trim(), 'เช็กระยะ • วารันตี • เอกสารรถ • พลังงาน');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false);
  assert.equal(await page.locator('#dot-card-vehicle').getAttribute('data-severity'), 'urgent');
  assert.deepEqual(errors, []);
});

test('UX Polish: Poster Studio hide-money hustle mode shows non-financial stats across themes/ratios with zero ฿ leak and meta[name="theme-color"] syncs Light/Dark', async t => {
  const { page, errors } = await openFixture(t, {
    storage: {
      vroomi_cfg_v1: { vehicleType: 'car', fuelId: 'e20' },
      vroomi_logs_v1: [record(950, { payout: 2450, tip: 120, km: 132, hours: 6.5, fuelId: 'e20' })]
    },
    init: () => {
      const proto = CanvasRenderingContext2D.prototype;
      const origFillText = proto.fillText;
      window.__posterTexts = [];
      proto.fillText = function(text, ...args) {
        if (this.canvas.width === 1080) window.__posterTexts.push(String(text));
        return origFillText.call(this, text, ...args);
      };
    }
  });

  // 1. Verify meta[name="theme-color"] matches Light (#F8F6F0) / Dark (#0D1411) on load and on toggle
  const readThemeState = () => page.evaluate(() => ({
    isDark: document.body.classList.contains('dark-mode'),
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content')
  }));
  const initialTheme = await readThemeState();
  assert.equal(initialTheme.themeColor, initialTheme.isDark ? '#0D1411' : '#F8F6F0');

  await page.click('#btn-dark-toggle');
  const toggledOnce = await readThemeState();
  assert.equal(toggledOnce.isDark, !initialTheme.isDark);
  assert.equal(toggledOnce.themeColor, toggledOnce.isDark ? '#0D1411' : '#F8F6F0');

  await page.click('#btn-dark-toggle');
  const toggledTwice = await readThemeState();
  assert.equal(toggledTwice.isDark, initialTheme.isDark);
  assert.equal(toggledTwice.themeColor, toggledTwice.isDark ? '#0D1411' : '#F8F6F0');

  // 2. Verify Poster Studio full mode remains intact and hide-money mode switches to hustle-sharing mode
  const ready = () => page.waitForSelector('#vps-btn-download:enabled');
  await page.click('#btn-share-card');
  await ready();
  const fullText = await page.evaluate(() => window.__posterTexts.join(' | '));
  assert.match(fullText, /กำไรสุทธิเข้ากระเป๋าจริง/);
  assert.match(fullText, /฿/);

  const privacyToggle = page.getByRole('switch', { name: 'ซ่อนยอดเงินก่อนแชร์' });
  await page.evaluate(() => { window.__posterTexts = []; });
  await privacyToggle.click();
  await ready();
  assert.equal(await privacyToggle.getAttribute('aria-checked'), 'true');

  for (const theme of ['dark', 'light', 'special']) {
    for (const toggleRatio of [false, true]) {
      await page.evaluate(() => { window.__posterTexts = []; });
      if (toggleRatio) {
        await page.click('#vps-tog-ratio');
      } else {
        await page.click(`[data-vps-theme="${theme}"]`);
      }
      await ready();
      const text = await page.evaluate(() => window.__posterTexts.join(' | '));
      assert.match(text, /สรุปความขยันรอบนี้/, `missing hustle hero header for ${theme} ratioToggle=${toggleRatio}`);
      assert.match(text, /132 กม\./, `missing distance for ${theme}`);
      assert.match(text, /6\.5 ชม\./, `missing hours for ${theme}`);
      assert.match(text, /1 กะ/, `missing shift count for ${theme}`);
      assert.match(text, /รถยนต์ • E20/, `missing vehicle/energy summary for ${theme}`);
      assert.match(text, /จดบันทึกครบทุกต้นทุน/, `missing cost-recorded status for ${theme}`);
      assert.match(text, /โหมดซ่อนยอดเงินสำหรับแชร์/, `missing privacy mode footer for ${theme}`);
      assert.doesNotMatch(text, /฿|••••|2,450|2,570/, `leaked money or dots for ${theme}`);
    }
    // Reset ratio back to 4:5 for next theme
    await page.click('#vps-tog-ratio');
    await ready();
  }

  // 3. Fallback when km = 0 and hours = 0 shows shift count in Hero, never ฿ or ••••
  await page.click('#vps-close');
  await page.fill('#inp-payout', '1800');
  await page.fill('#inp-km', '0');
  if (await page.locator('#duration-drawer').isHidden()) await page.click('#btn-toggle-duration');
  await page.fill('#inp-hours', '0');
  await page.evaluate(() => { window.__posterTexts = []; });
  await page.click('#btn-share-card');
  await ready();
  const zeroKmText = await page.evaluate(() => window.__posterTexts.join(' | '));
  assert.match(zeroKmText, /สรุปความขยันรอบนี้/);
  assert.match(zeroKmText, /1 กะ/);
  assert.doesNotMatch(zeroKmText, /฿|••••|1,800/);

  assert.deepEqual(errors, []);
});

test('UX Polish: 7-day rating modal buttons have solid high-contrast backgrounds in Light and Dark Mode', async t => {
  const { page, errors } = await openFixture(t, {});

  // Open 7-day rating modal directly and test both 1-3 star (#vrate-branch-improve) and 4-5 star (#vrate-branch-happy)
  await page.evaluate(() => {
    document.getElementById('modal-rate-7d')?.classList.remove('hidden');
  });

  const inspectButton = (selector) => page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const parseRgb = (str) => {
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
    };
    const relLum = ({ r, g, b }) => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const bg = parseRgb(cs.backgroundColor);
    const fg = parseRgb(cs.color);
    let contrast = 0;
    if (bg && fg && bg.a > 0) {
      const l1 = Math.max(relLum(bg), relLum(fg));
      const l2 = Math.min(relLum(bg), relLum(fg));
      contrast = (l1 + 0.05) / (l2 + 0.05);
    }
    return {
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
      color: cs.color,
      alpha: bg ? bg.a : 0,
      contrast
    };
  }, selector);

  // Trigger 2-star branch (#vrate-branch-improve)
  await page.click('#vrate-stars-row button[data-star="2"]');
  assert.equal(await page.isVisible('#vrate-branch-improve'), true);

  for (const dark of [false, true]) {
    await page.evaluate((d) => document.body.classList.toggle('dark-mode', d), dark);

    const fb = await inspectButton('#btn-rate-to-feedback');
    assert.ok(fb && fb.alpha === 1, `feedback button transparent in dark=${dark}`);
    assert.equal(fb.backgroundColor, dark ? 'rgb(74, 64, 54)' : 'rgb(56, 49, 42)');
    assert.equal(fb.color, 'rgb(255, 255, 255)');
    assert.ok(fb.contrast >= 7, `feedback button contrast ${fb.contrast.toFixed(2)} < 7 in dark=${dark}`);

    const line = await inspectButton('#btn-rate-to-line');
    assert.ok(line && line.alpha === 1, `LINE button transparent in dark=${dark}`);
    assert.equal(line.backgroundColor, 'rgb(4, 133, 56)');
    assert.equal(line.color, 'rgb(255, 255, 255)');
    assert.ok(line.contrast >= 4.5, `LINE button contrast ${line.contrast.toFixed(2)} < 4.5 in dark=${dark}`);
  }

  // Trigger 5-star branch (#vrate-branch-happy) and verify #btn-rate-to-coffee also has non-transparent fill
  await page.click('#vrate-stars-row button[data-star="5"]');
  assert.equal(await page.isVisible('#vrate-branch-happy'), true);
  for (const dark of [false, true]) {
    await page.evaluate((d) => document.body.classList.toggle('dark-mode', d), dark);
    const coffee = await inspectButton('#btn-rate-to-coffee');
    assert.ok(coffee && (coffee.alpha === 1 || coffee.backgroundImage !== 'none'), `coffee button missing background in dark=${dark}`);
  }

  assert.deepEqual(errors, []);
});

test('WK-001..WK-010, WK-013, WK-017: Calendar Week navigation, Mon-Sun UTC+7 SSOT, 7-day chart, cross-month and tab state preservation', async t => {
  const seedLogs = [
    // Current week (2026-12-07..2026-12-13): net = 600 + 400 = 1000, km = 100, hrs = 5
    record(1001, { isoDate: '2026-12-07', payout: 700, km: 60, hours: 3, energyCost: 100, extra: 0, cashFlow: 600, net: 600, platform: 'Grab' }),
    record(1002, { isoDate: '2026-12-13', payout: 500, km: 40, hours: 2, energyCost: 100, extra: 0, cashFlow: 400, net: 400, platform: 'Bolt' }),
    // Previous week cross-month (2026-11-30..2026-12-06): net = 900 + 300 = 1200, km = 150, hrs = 6
    record(1003, { isoDate: '2026-11-30', payout: 1050, km: 90, hours: 4, energyCost: 150, extra: 0, cashFlow: 900, net: 900, platform: 'Grab' }),
    record(1004, { isoDate: '2026-12-06', payout: 400, km: 60, hours: 2, energyCost: 100, extra: 0, cashFlow: 300, net: 300, platform: 'LINE MAN' }),
    // 2 weeks ago (2026-11-23..2026-11-29): net = 250, km = 25, hrs = 1
    record(1005, { isoDate: '2026-11-25', payout: 300, km: 25, hours: 1, energyCost: 50, extra: 0, cashFlow: 250, net: 250, platform: 'Grab' })
  ];
  const { page, errors } = await openFixture(t, {
    storage: { vroomi_logs_v1: seedLogs },
    beforeGoto: async (p) => {
      await p.clock.setFixedTime(new Date('2026-12-13T05:00:00Z')); // 2026-12-13T12:00:00+07:00 (Sunday)
    }
  });

  await page.click('#tab-btn-history');
  const weekTab = page.locator('[data-filter="7d"]');
  assert.equal((await weekTab.textContent()).trim(), 'รายสัปดาห์');

  // WK-001 & WK-002: Default current week Mon-Sun
  await weekTab.click();
  assert.equal(await page.isVisible('#week-nav-bar'), true);
  assert.equal((await page.textContent('#week-nav-range')).trim(), '7–13 ธ.ค. 2569');
  assert.equal(await page.isVisible('#week-nav-badge'), true);
  assert.equal((await page.textContent('#week-nav-badge')).trim(), 'สัปดาห์นี้');
  assert.equal(await page.isVisible('#btn-week-today'), false);
  assert.equal(await page.isDisabled('#btn-week-next'), true);

  // WK-005: Logic-level guard blocks future week even if called directly
  assert.equal(await page.evaluate(() => window.__VROOMI_WEEK_CTRL__.shiftSelectedWeek(1)), false);
  assert.equal(await page.evaluate(() => window.__VROOMI_WEEK_CTRL__.getState().selectedWeekStart), '2026-12-07');

  // WK-009: Summary totals & Insight match current week (net 1,000, 2 shifts, 2 days, avg 500, 100 km, 200/hr)
  assert.equal((await page.textContent('#sum-total-net')).trim(), '฿1,000');
  assert.equal((await page.textContent('#sum-count')).trim(), '2 กะ');
  assert.equal((await page.textContent('#sum-avg')).trim(), '฿500');
  assert.equal((await page.textContent('#sum-km')).trim(), '100 กม.');
  assert.equal((await page.textContent('#sum-kpi3-val')).trim(), '฿200');
  assert.match(await page.textContent('#insight-list'), /7 ธ\.ค\. 2569 \(\+฿600\)/);

  // WK-003 & WK-007: Navigate to previous cross-month week (30 พ.ย. – 6 ธ.ค. 2569)
  await page.click('#btn-week-prev');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '30 พ.ย. – 6 ธ.ค. 2569');
  assert.equal(await page.isVisible('#week-nav-badge'), false);
  assert.equal(await page.isVisible('#btn-week-today'), true);
  assert.equal(await page.isDisabled('#btn-week-next'), false);
  assert.equal((await page.textContent('#sum-total-net')).trim(), '฿1,200');
  assert.equal((await page.textContent('#sum-km')).trim(), '150 กม.');
  assert.equal((await page.textContent('#sum-avg')).trim(), '฿600');
  assert.equal((await page.textContent('#sum-kpi3-val')).trim(), '฿200');
  assert.match(await page.textContent('#insight-list'), /30 พ\.ย\. 2569 \(\+฿900\)/);

  // WK-010: Chart shows all 7 Mon-Sun days with 0 on empty days
  await page.click('#viz-btn-chart');
  const chartDays = await page.evaluate(() => Array.from(document.querySelectorAll('#trend-chart [data-week-day]')).map((el) => ({
    iso: el.getAttribute('data-week-day'),
    net: Number(el.getAttribute('data-net'))
  })));
  assert.deepEqual(chartDays, [
    { iso: '2026-11-30', net: 900 },
    { iso: '2026-12-01', net: 0 },
    { iso: '2026-12-02', net: 0 },
    { iso: '2026-12-03', net: 0 },
    { iso: '2026-12-04', net: 0 },
    { iso: '2026-12-05', net: 0 },
    { iso: '2026-12-06', net: 300 }
  ]);

  // WK-017 & WK-013: Switching sub-tabs, period filters (month/all) and main tabs preserves selected week and keeps month/all intact
  await page.click('#viz-btn-time');
  assert.match(await page.textContent('#time-care-desc'), /30 พ\.ย\. – 6 ธ\.ค\. 2569/);
  await page.click('[data-filter="month"]');
  assert.equal(await page.isVisible('#week-nav-bar'), false);
  // December logs: 1001 (600) + 1002 (400) + 1004 (300) = 1,300
  assert.equal((await page.textContent('#sum-total-net')).trim(), '฿1,300');
  await page.click('[data-filter="all"]');
  assert.equal(await page.isVisible('#week-nav-bar'), false);
  assert.equal((await page.textContent('#sum-total-net')).trim(), '฿2,450');
  await page.click('[data-filter="7d"]');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '30 พ.ย. – 6 ธ.ค. 2569');
  await page.click('#tab-btn-today');
  await page.click('#tab-btn-history');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '30 พ.ย. – 6 ธ.ค. 2569');

  // WK-003 (multi-step back), WK-004 (next), WK-006 (back to current week button)
  await page.click('#btn-week-prev');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '23–29 พ.ย. 2569');
  assert.equal((await page.textContent('#sum-total-net')).trim(), '฿250');
  await page.click('#btn-week-next');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '30 พ.ย. – 6 ธ.ค. 2569');
  await page.click('#btn-week-today');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '7–13 ธ.ค. 2569');
  assert.equal(await page.isDisabled('#btn-week-next'), true);
  assert.deepEqual(errors, []);
});

test('WK-011, WK-012, WK-014, WK-015, WK-016, WK-018: Empty/negative week, Save Card snapshot & race guard, Light/Dark 320-390px, rollover & data integrity', async t => {
  const seedLogs = [
    // Cross-year week (2026-12-28..2027-01-03): net = 1,450
    record(2001, { isoDate: '2026-12-28', payout: 1600, km: 110, hours: 5, energyCost: 150, extra: 0, cashFlow: 1450, net: 1450, platform: 'Grab' }),
    // Negative profit week (2026-12-21..2026-12-27): net = -200
    record(2002, { isoDate: '2026-12-22', payout: 200, km: 80, hours: 2, energyCost: 400, extra: 0, cashFlow: -200, net: -200, platform: 'Bolt' })
    // Empty week (2026-12-14..2026-12-20): no records
  ];
  const { page, errors } = await openFixture(t, {
    // This cross-year date is inside the NY2570 dialog window, covered by ny2570.browser.py.
    storage: { vroomi_logs_v1: seedLogs, vroomi_ny2570_seen_v1: '1' },
    beforeGoto: async (p) => {
      await p.clock.setFixedTime(new Date('2027-01-03T16:59:00Z')); // 2027-01-03T23:59:00+07:00 (Sunday night of cross-year week)
    },
    init: () => {
      window.__summaryCardTexts = [];
      const proto = CanvasRenderingContext2D.prototype;
      const origFill = proto.fillText;
      proto.fillText = function(text, ...args) {
        if (this.canvas.width === 720) window.__summaryCardTexts.push(String(text));
        return origFill.call(this, text, ...args);
      };
      window.__savedDownloads = [];
      const origAnchorClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() {
        if (this.download) {
          window.__savedDownloads.push({ download: this.download, href: this.href });
          return;
        }
        return origAnchorClick.call(this);
      };
    }
  });

  const beforeLogsRaw = await page.evaluate(() => localStorage.getItem('vroomi_logs_v1'));
  await page.click('#tab-btn-history');
  await page.click('[data-filter="7d"]');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '28 ธ.ค. 2569 – 3 ม.ค. 2570');

  // WK-011: Save Card PNG across 3 themes has weekly heading, cross-year range, and exact net profit
  for (let themeRun = 0; themeRun < 3; themeRun++) {
    await page.evaluate(() => { window.__summaryCardTexts = []; });
    const prevCount = await page.evaluate(() => window.__savedDownloads.length);
    await page.click('#btn-share-summary');
    await page.waitForFunction((n) => window.__savedDownloads.length > n, prevCount);
    const cardText = await page.evaluate(() => window.__summaryCardTexts.join(' | '));
    assert.match(cardText, /สรุปยอดรายสัปดาห์/);
    assert.match(cardText, /28 ธ\.ค\. 2569 – 3 ม\.ค\. 2570/);
    assert.match(cardText, /฿1,450/);
  }

  // WK-018: Race condition guard — navigate week while card image is still loading; PNG must keep clicked-week snapshot
  await page.evaluate(() => {
    window.__summaryCardTexts = [];
    const OrigImage = window.Image;
    window.__releaseImg = null;
    window.Image = class DelayedImage extends OrigImage {
      set src(val) {
        window.__releaseImg = () => { super.src = val; };
      }
    };
  });
  const dlBeforeRace = await page.evaluate(() => window.__savedDownloads.length);
  await page.click('#btn-share-summary');
  await page.waitForFunction(() => typeof window.__releaseImg === 'function');
  // User switches to previous (negative) week while PNG is mid-render
  await page.click('#btn-week-prev');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '21–27 ธ.ค. 2569');
  await page.evaluate(() => window.__releaseImg());
  await page.waitForFunction((n) => window.__savedDownloads.length > n, dlBeforeRace);
  const raceCardText = await page.evaluate(() => window.__summaryCardTexts.join(' | '));
  const raceDownload = await page.evaluate(() => window.__savedDownloads.at(-1).download);
  assert.match(raceCardText, /28 ธ\.ค\. 2569 – 3 ม\.ค\. 2570/);
  assert.match(raceCardText, /฿1,450/);
  assert.doesNotMatch(raceCardText, /-฿200/);
  assert.match(raceDownload, /week-2026-12-28/);

  // WK-012: Negative profit week and Empty week (zero data, no NaN/Infinity, no fallback)
  assert.equal((await page.textContent('#sum-total-net')).trim(), '-฿200');
  assert.equal((await page.textContent('#sum-kpi3-val')).trim(), '-฿100');
  await page.click('#btn-week-prev');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '14–20 ธ.ค. 2569');
  assert.equal((await page.textContent('#sum-total-net')).trim(), '฿0');
  assert.equal((await page.textContent('#sum-avg')).trim(), '฿0');
  assert.doesNotMatch(await page.textContent('#view-history'), /NaN|Infinity/);
  assert.match(await page.textContent('#history-list'), /ช่วง “รายสัปดาห์ · 14–20 ธ\.ค\. 2569” ยังไม่มีรายการบันทึก/);

  // WK-014: Light & Dark Mode across 320px / 360px / 390px — zero horizontal overflow & >=44px touch targets
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const dark of [false, true]) {
      await page.evaluate((d) => document.body.classList.toggle('dark-mode', d), dark);
      const metrics = await page.evaluate(() => {
        const prev = document.getElementById('btn-week-prev').getBoundingClientRect();
        const next = document.getElementById('btn-week-next').getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          prevW: prev.width, prevH: prev.height,
          nextW: next.width, nextH: next.height
        };
      });
      assert.equal(metrics.overflow, false, `horizontal overflow at ${width}px dark=${dark}`);
      assert.ok(metrics.prevW >= 44 && metrics.prevH >= 44, `prev touch target ${metrics.prevW}x${metrics.prevH} at ${width}px`);
      assert.ok(metrics.nextW >= 44 && metrics.nextH >= 44, `next touch target ${metrics.nextW}x${metrics.nextH} at ${width}px`);
    }
  }

  // WK-016: Midnight Monday rollover advances current week, but preserves historical week
  await page.click('#btn-week-today');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '28 ธ.ค. 2569 – 3 ม.ค. 2570');
  await page.clock.setFixedTime(new Date('2027-01-03T17:02:00Z')); // 2027-01-04T00:02:00+07:00 (Monday BKK)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal((await page.textContent('#week-nav-range')).trim(), '4–10 ม.ค. 2570');
  // Now go back to historical week, roll over another week -> must stay on historical week
  await page.click('#btn-week-prev');
  assert.equal((await page.textContent('#week-nav-range')).trim(), '28 ธ.ค. 2569 – 3 ม.ค. 2570');
  await page.clock.setFixedTime(new Date('2027-01-10T17:05:00Z')); // 2027-01-11T00:05:00+07:00 (next Monday BKK)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal((await page.textContent('#week-nav-range')).trim(), '28 ธ.ค. 2569 – 3 ม.ค. 2570');

  // WK-015: Existing stored logs untouched
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_logs_v1')), beforeLogsRaw);
  assert.deepEqual(errors, []);
});









// Driver costs. Reuse the isolated app, fixed clock and real controls above.
async function costShot(page,name,selector) {
  if (!process.env.COST_SHOTS) return;
  const target = selector ? page.locator(selector) : page;
  await target.screenshot({path:`${process.env.COST_SHOTS}/${name}.png`,animations:'disabled'});
}
const costStored = (page,key) => page.evaluate(k=>JSON.parse(localStorage.getItem('vroomi_'+k+'_v1')),key);
const costFuel = (id,isoDate,odo,liters,fullTank=true)=>({
  id,isoDate,odo,liters,baht:liters*30,price:30,brand:'ปตท.',fullTank,fuelId:'g95',unit:'ลิตร',fuelKind:'main',extraMeta:'keep'
});
const fuelEnds=[costFuel(81,'2026-12-01',10000,45),costFuel(83,'2026-12-03',10300,20)];
async function openCostTool(t,width,dark,storage={},api,tab='fuellog') {
  const fixture=await openFixture(t,{storage:{vroomi_cfg_v1:{fuelId:'g95',manualPrice:true,price:30,eff:14},
    vroomi_logs_v1:[record(121,{shortDate:'11 ธ.ค.'})],vroomi_dark_mode_v1:dark,vroomi_theme_override_v1:{periodKey:'2026-12-11-night',isDark:dark},...storage},
    api,viewport:{width,height:850}});
  const {page}=fixture;
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-12-11T17:03:00Z'));
  await page.click('#tab-btn-tools');
  await page.click('#driver-vehicle-open');
  await page.click('#sub-btn-'+tab);
  assert.equal(await page.evaluate(()=>document.body.classList.contains('dark-mode')),dark);
  return fixture;
}
async function checkCostLayout(page,selector) {
  const bad=await page.locator(selector).evaluate(el=>[...el.querySelectorAll('input,button')].filter(b=>{
    const r=b.getBoundingClientRect();
    return r.width && (r.width<43.99 || r.height<43.99 || r.left < -1 || r.right > innerWidth+1);
  }).map(b=>b.id||b.outerHTML.slice(0,70)));
  assert.deepEqual(bad,[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}
for (const width of [320,360,390]) for (const dark of [false,true]) {
  test(`Fuel Thai picker uses the shared sheet, Bangkok limit and original edit ID ${width} dark=${dark}`,async t=>{
    const {page:p,errors}=await openCostTool(t,width,dark,{vroomi_fuel_logs_v1:fuelEnds});
    const trigger=p.getByRole('button',{name:/^วันที่เติม/});
    const sheet=p.locator('#vroomi-dp-backdrop.open');
    const date=()=>p.inputValue('#inp-fl-date');
    const shiftDate=await p.inputValue('#inp-date');
    await p.click('#btn-fl-toggle-form');
    assert.equal(await p.locator('#inp-fl-date').evaluate(e=>e.inert),true);
    await trigger.click();
    assert.equal(await sheet.locator('#vdp-subtitle').innerText(),'เลือกวันที่เติมน้ำมัน');
    assert.equal(await sheet.locator('#vdp-month-label').innerText(),'ธันวาคม 2569');
    assert.equal(await sheet.locator('.today.selected').getAttribute('data-vdp-iso'),'2026-12-12');
    assert.equal(await sheet.locator('.vdp-day:disabled').count(),19);
    for (const id of ['vdp-next-mo','vdp-next-yr']) assert.ok(await p.isDisabled('#'+id));
    assert.ok(await p.isHidden('#vdp-btn-clear'));
    await checkCostLayout(p,'#vroomi-dp-sheet');
    await costShot(p,`fuel-picker-${width}-${dark}`,'#vroomi-dp-sheet');
    await sheet.getByText('เมื่อวาน',{exact:true}).click();
    assert.equal(await date(),'2026-12-12');
    await p.click('#vdp-btn-confirm');
    assert.equal(await date(),'2026-12-11');
    assert.match(await trigger.innerText(),/11 ธ.ค. 2569/);
    assert.ok(await trigger.evaluate(e=>e===document.activeElement));
    await trigger.click();
    await sheet.getByText('วันนี้',{exact:true}).click();
    await p.click('#vdp-btn-confirm');
    assert.equal(await date(),'2026-12-12');
    await p.click('#btn-fl-cancel');
    await p.click('[data-fl-edit="83"]');
    await trigger.click();
    assert.equal(await sheet.locator('.selected').getAttribute('data-vdp-iso'),'2026-12-03');
    await p.click('#vdp-prev-mo');
    await p.click('[data-vdp-iso="2026-11-30"]');
    await p.click('#vdp-btn-cancel');
    assert.equal(await date(),'2026-12-03');
    await trigger.click();
    await p.click('[data-vdp-iso="2026-12-04"]');
    await p.click('#vdp-btn-confirm');
    await p.click('#btn-fl-save');
    await p.waitForSelector('#fl-form-wrap',{state:'hidden'});
    assert.deepEqual(await costStored(p,'fuel_logs'),[fuelEnds[0],{
      ...fuelEnds[1],dualFuel:false,isoDate:'2026-12-04',updatedAt:Date.parse('2026-12-11T17:03:00Z')
    }]);
    assert.equal(await p.inputValue('#inp-date'),shiftDate);
    await p.click('#sub-btn-care');
    await p.click('#sc-tab-docs');
    await p.click('#care-prb-date + button');
    assert.ok(await p.isEnabled('#vdp-next-yr'));
    assert.ok(await p.isEnabled('[data-vdp-iso="2026-12-13"]'));
    assert.deepEqual(errors,[]);
  });

  test(`FUEL-A01 A02 A03 A04 A05 A06 A07 A08 A11 A15 A16 ${width} dark=${dark}`,async t=>{
    const {page:p,errors}=await openCostTool(t,width,dark,{vroomi_fuel_logs_v1:fuelEnds});
    const read=()=>costStored(p,'fuel_logs');
    const avg=()=>p.innerText('#fl-kpi-eff');
    assert.match(await avg(),/^15\.0 /);
    await p.click('#btn-fl-toggle-form');
    const date=p.locator('#inp-fl-date');
    assert.equal(await date.inputValue(),'2026-12-12');
    assert.equal(await date.getAttribute('max'),'2026-12-12');
    // Inject an impossible future value to exercise the save guard behind the Thai picker.
    await date.evaluate(input => { input.value = '2026-12-13'; input.dispatchEvent(new Event('input')); });
    assert.equal(await date.evaluate(e=>e.validity.rangeOverflow),true);
    await p.fill('#inp-fl-baht','300');
    await p.fill('#inp-fl-odo','10100');
    await p.click('#btn-fl-part');
    await p.click('#btn-fl-save');
    assert.deepEqual(await read(),fuelEnds);
    await p.click('#fl-date-trigger');
    await p.click('[data-vdp-iso="2026-12-02"]');
    await p.click('#vdp-btn-confirm');
    assert.match(await p.innerText('#fl-date-label'),/2569/);
    await checkCostLayout(p,'#fl-form-wrap');
    await checkCostLayout(p,'#fl-history-list');
    if(width===390) await costShot(p,'A-backdate-'+dark,'#fl-form-wrap');
    await p.click('#btn-fl-save');
    await p.waitForSelector('#fl-form-wrap',{state:'hidden'});
    const rows=await read();
    assert.equal(rows.length,3);
    assert.match(await avg(),/^10\.0 /);
    const id=rows.find(r=>r.isoDate==='2026-12-02').id;
    assert.deepEqual(await p.locator('[data-fl-edit]').evaluateAll(bs=>bs.map(b=>+b.dataset.flEdit)),[83,id,81]);
    await p.click('[data-fl-edit="83"]');
    assert.equal(await p.inputValue('#inp-fl-baht'),'600');
    await p.fill('#inp-fl-baht','900');
    await p.click('#btn-fl-cancel');
    assert.deepEqual(await read(),rows);
    await p.click('[data-fl-edit="83"]');
    assert.equal(await p.innerText('#btn-fl-save'),'บันทึกการแก้ไข');
    if(width===390) await costShot(p,'A-edit-'+dark,'#fl-form-wrap');
    await p.fill('#inp-fl-baht','900');
    await p.click('#btn-fl-save');
    await p.waitForSelector('#fl-form-wrap',{state:'hidden'});
    assert.match(await avg(),/^7\.5 /);
    assert.equal((await read()).length,3);
    assert.equal((await read()).find(r=>r.id===83).extraMeta,'keep');
    await p.click(`[data-fl-del="${id}"]`);
    await p.click('#btn-confirm-ok');
    await p.waitForSelector('#vroomi-undo-bar.show');
    assert.match(await p.innerText('#vroomi-undo-msg'),/ลบรายการเติมน้ำมันแล้ว/);
    assert.match(await avg(),/^10\.0 /);
    if(width===390) await costShot(p,'A-undo-'+dark,'#vroomi-undo-bar');
    await p.click('#btn-vroomi-undo');
    await p.waitForFunction(()=>JSON.parse(localStorage.vroomi_fuel_logs_v1).length===3);
    assert.match(await avg(),/^7\.5 /);
    const meta=await costStored(p,'meta');
    assert.ok(meta.restoredIds['fuel_'+id] && !meta.deletedIds['fuel_'+id]);
    assert.equal((await read()).filter(r=>r.id===id).length,1);
    assert.equal((await costStored(p,'cfg')).eff,14);
    assert.deepEqual(await costStored(p,'logs'),[record(121,{shortDate:'11 ธ.ค.'})]);
    assert.deepEqual(errors,[]);
  });
}
test('Fuel Thai picker keeps unknown dates blank and refreshes at Bangkok New Year',async t=>{
  const {page:p,errors}=await openCostTool(t,360,false,{vroomi_fuel_logs_v1:[costFuel(31,undefined,3500,4)]});
  await p.clock.setFixedTime(new Date('2026-12-31T16:59:59Z'));
  await p.click('[data-fl-edit="31"]');
  await p.click('#fl-date-trigger');
  assert.ok(await p.isDisabled('#vdp-btn-confirm'));
  assert.equal(await p.locator('.vdp-day.selected').count(),0);
  await p.keyboard.press('Escape');
  assert.equal(await p.inputValue('#inp-fl-date'),'');
  await p.clock.setFixedTime(new Date('2026-12-31T17:00:00Z'));
  await p.click('#fl-date-trigger');
  assert.equal(await p.getAttribute('#inp-fl-date','max'),'2027-01-01');
  assert.equal(await p.innerText('#vdp-month-label'),'มกราคม 2570');
  assert.ok(await p.isDisabled('[data-vdp-iso="2027-01-02"]'));
  await p.click('[data-vdp-add="-1"]');
  await p.click('#vdp-btn-confirm');
  assert.equal(await p.inputValue('#inp-fl-date'),'2026-12-31');
  assert.deepEqual(errors,[]);
});
test('FUEL-A09 A10 A12 A13 A17 reset, unknown date and failure preserve inputs',async t=>{
  const legacy=costFuel(31,undefined,3500,4);
  const {page:p,errors}=await openCostTool(t,360,false,{vroomi_fuel_logs_v1:[...fuelEnds,legacy]});
  assert.match(await p.innerText('#fl-history-list'),/ไม่ทราบวันที่/);
  await p.click('[data-fl-edit="31"]');
  assert.equal(await p.inputValue('#inp-fl-date'),'');
  await p.click('#btn-fl-cancel');
  await p.click('[data-fl-edit="83"]');
  await p.fill('#inp-fl-odo','10');
  await p.click('#btn-fl-save');
  await p.waitForSelector('#btn-confirm-ok');
  await p.click('#btn-confirm-cancel');
  await p.click('#btn-fl-save');
  await p.click('#btn-confirm-ok');
  await p.waitForSelector('#fl-form-wrap',{state:'hidden'});
  assert.equal(await p.innerText('#fl-kpi-eff'),'—');
  await p.click('[data-fl-edit="83"]');
  const before=await costStored(p,'fuel_logs');
  await p.fill('#inp-fl-price','-1');
  await p.click('#btn-fl-save');
  assert.deepEqual(await costStored(p,'fuel_logs'),before);
  await p.fill('#inp-fl-price','35');
  await p.fill('#inp-fl-odo','10400');
  await p.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='vroomi_fuel_logs_v1') throw new DOMException('full','QuotaExceededError');return set.call(this,k,v)};
  });
  await p.click('#btn-fl-save');
  await p.waitForSelector('#vroomi-undo-bar.show');
  assert.deepEqual(await costStored(p,'fuel_logs'),before);
  assert.equal(await p.inputValue('#inp-fl-odo'),'10400');
  assert.deepEqual(errors,[]);
});

test('FUEL-A11 expiry after 5 seconds cannot restore, including after reload',async t=>{
  const {page:p}=await openCostTool(t,320,false,{vroomi_fuel_logs_v1:fuelEnds});
  await p.click('[data-fl-del="83"]');
  await p.click('#btn-confirm-ok');
  await p.waitForSelector('#vroomi-undo-bar.show');
  await p.waitForSelector('#vroomi-undo-bar.show',{state:'detached',timeout:6500});
  await p.evaluate(()=>document.getElementById('btn-vroomi-undo').click());
  await p.reload();
  assert.deepEqual(await costStored(p,'fuel_logs'),[fuelEnds[0]]);
});

for (const width of [320,360,390]) for(const dark of [false,true]){
  test(`ENERGY-B01–B17 manual station, legacy cache only, feed rejection and failure ${width} dark=${dark}`,async t=>{
    let reply={status:503,json:{ok:false}};
    const fuelId=width===360?'g95':width===320?'lpg':'ngv';
    const {page:p,errors}=await openCostTool(t,width,dark,{vroomi_cfg_v1:{
      fuelId,manualPrice:true,price:23.45,eff:13
    }},(_req,url)=>url.pathname==='/api/oil-prices'?reply:undefined,'oil');
    const cfg=await costStored(p,'cfg'),daily=await costStored(p,'logs');
    const source=()=>p.innerText('#lpg-source'), value=()=>p.innerText('#lpg-value');
    const refresh=async()=>{
      await p.click('#btn-refresh-oil');
      await p.waitForSelector('#btn-refresh-oil:enabled');
    };
    assert.match(await p.innerText('#sub-panel-oil'),/ราคาพลังงานวันนี้/);
    assert.match(await p.innerText('#lpg-row'),/บาท\/ลิตร/);
    const empty=async()=>{
      assert.equal(await source(),'ยังไม่ได้ตั้งราคา LPG');
      assert.equal(await value(),'—');
      assert.equal(await p.innerText('#lpg-open'),'ตั้งราคาปั๊มประจำ');
      assert.ok(await p.isVisible('#lpg-open'));
    };
    await empty();
    if(width===390) await costShot(p,'B-empty-'+dark,'#lpg-row');
    const reference={provider:'EPPO',product:'automotive-lpg',area:'Bangkok',unit:'THB/L',date:'2026-12-12',price:15.25};
    const feed={schema:'v251',ok:true,live:true,prices:{ngv:19.55,g95:33.44},yesterdayDiff:{g95:1},
      priceMeta:{ngv:{live:true,provider:'PTT'},g95:{live:true,provider:'Bangchak'}}};
    for (const price of [30,15.25]){
      reply={json:{...feed,lpgReference:{...reference,live:true,price}}};
      await refresh();
      await empty();
      assert.equal(await costStored(p,'lpg_reference'),null);
      assert.equal(await p.evaluate(()=>Object.hasOwn(JSON.parse(localStorage.vroomi_oil_cache_v2).data,'lpgReference')),false);
    }
    assert.match(await p.innerText('[data-oil-fuel="ngv"]'),/19\.55/);
    assert.match(await p.innerText('[data-oil-fuel="g95"]'),/เทียบรอบก่อน/);
    await p.click('#lpg-open');
    await checkCostLayout(p,'#lpg-row');
    for(const raw of ['0','-2','NaN','Infinity','2x','1e3','1.005']){
      await p.fill('#lpg-price',raw);
      await p.click('#lpg-save');
      assert.match(await p.innerText('#lpg-error'),/มากกว่า 0/);
      await empty();
      assert.equal(await costStored(p,'lpg_station'),null);
    }
    await p.fill('#lpg-price','16.80');
    if(width===390) await costShot(p,'B-form-'+dark,'#lpg-row');
    await p.click('#lpg-save');
    assert.equal(await value(),'16.80');
    assert.match(await source(),/ราคาที่คุณตั้งเอง.*12 ธ.ค. 2569/);
    if(width===390) await costShot(p,'B-manual-'+dark,'#lpg-row');
    await p.click('#lpg-open');
    assert.equal(await p.inputValue('#lpg-price'),'16.80');
    await p.fill('#lpg-price','16.01');
    await p.click('#lpg-save');
    assert.deepEqual(await costStored(p,'lpg_station'),{price:16.01,date:reference.date});
    await refresh();
    assert.equal(await value(),'16.01');
    reply={status:503,json:{ok:false}};
    await p.clock.setFixedTime(new Date('2026-12-13T03:00:00Z'));
    const reopen=async()=>{
      await p.reload();
      await p.click('#tab-btn-tools');
      await p.click('#driver-vehicle-open');
      await p.click('#sub-btn-oil');
    };
    await reopen();
    assert.equal(await value(),'16.01');
    assert.match(await source(),/ราคาที่คุณตั้งเอง.*12 ธ.ค. 2569/);
    await p.click('#lpg-open');
    await p.click('#lpg-clear');
    await empty();
    assert.equal(await costStored(p,'lpg_station'),null);
    await reopen();
    await empty();
    const seed=quote=>p.evaluate(q=>localStorage.setItem('vroomi_lpg_reference_v1',JSON.stringify(q)),quote);
    for(const patch of [{price:30},{date:null},{provider:null},{unit:'THB/kg'}]){
      await seed({...reference,...patch});
      await refresh();
      await empty();
    }
    await seed(reference);
    await reopen();
    assert.equal(await value(),'15.25');
    await p.click('#lpg-open');
    await p.fill('#lpg-price','17.20');
    await p.click('#lpg-save');
    assert.equal(await value(),'17.20');
    assert.match(await source(),/ราคาที่คุณตั้งเอง.*13 ธ.ค. 2569/);
    assert.deepEqual(await costStored(p,'lpg_reference'),reference);
    await p.click('#lpg-open');
    await p.click('#lpg-clear');
    assert.match(await source(),/ราคาอ้างอิงล่าสุด.*สนพ.*12 ธ.ค. 2569/);
    assert.match(await p.innerText('#lpg-note'),/อาจไม่ใช่ราคาวันนี้/);
    assert.equal(await value(),'15.25');
    if(width===390) await costShot(p,'B-cache-'+dark,'#lpg-row');
    for(const invalid of [null,{...reference,price:0},{...reference,unit:'THB/kg',price:450},{...reference,live:true,price:30}]){
      reply={json:{...feed,lpgReference:invalid}};
      await refresh();
      assert.equal(await value(),'15.25');
      assert.deepEqual(await costStored(p,'lpg_reference'),reference);
    }
    assert.deepEqual(await costStored(p,'cfg'),cfg);
    assert.deepEqual(await costStored(p,'logs'),daily);
    assert.deepEqual(errors,[]);
  });
}

const wearSeed={
  vroomi_cfg_v1:{fuelId:'g95',includeWear:true,wearRate:3,manualPrice:true,price:35,
    monthlyFixedByMonth:{'2026-11':novemberTargets},pocketEntries:{
      x:{day,jar:'wear',at:1,satang:12345},y:{day,jar:'fixed',at:2,satang:500}}},
  vroomi_logs_v1:[
    record(701,{updatedAt:1,km:100,wearRate:3,wearCost:300,tip:5,tipItems:[5],cashFlow:400,net:100}),
    record(702,{updatedAt:2,km:200,wearRate:1,wearCost:200,net:195})],
  vroomi_daily_fixed_v1:{[day]:30},vroomi_daily_tax_v1:{[day]:10}
};
async function changeWear(p,rate='0.5'){
  await p.click('#btn-open-vehicle');
  await p.fill('#cfg-wear-rate',rate);
  await p.click('#btn-save-vehicle');
}
async function commitWear(p){
  await p.click('#wear-confirm');
  await p.waitForSelector('#modal-vehicle',{state:'hidden'});
}
for(const width of [320,360,390]) for(const dark of [false,true]){
  test(`DEPR-C01–03 C07–16 C20 C24 C25 C33 ${width} dark=${dark}`,async t=>{
    const {page:p,errors}=await openFixture(t,{storage:{...wearSeed,vroomi_theme_override_v1:{periodKey:'2026-12-11-night',isDark:dark}},viewport:{width,height:840}});
    await p.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await p.evaluate(()=>document.body.classList.contains('dark-mode')),dark);
    const initial=await costStored(p,'logs');
    const cfg=await costStored(p,'cfg');
    await changeWear(p);
    assert.deepEqual(await p.locator('#wear-options input').evaluateAll(nodes=>nodes.map(n=>n.value)),['new','month','all']);
    assert.equal(await p.locator('#wear-options :checked').inputValue(),'new');
    assert.equal(await p.locator('#wear-dialog [type=date]').count(),0);
    if(width===390) await costShot(p,'C-options-'+dark,'#wear-dialog');
    await p.click('#wear-cancel');
    assert.deepEqual(await costStored(p,'logs'),initial);
    assert.deepEqual(await costStored(p,'cfg'),cfg);
    await p.click('#btn-save-vehicle');
    await p.click('#wear-options [value=all]');
    assert.ok(await p.isDisabled('#wear-confirm'));
    const text=await p.innerText('#wear-preview');
    for(const detail of ['300 กม.','500 → 150','255 → 605','+350 บาท']) assert.ok(text.includes(detail),text);
    await p.check('#wear-ack');
    assert.ok(await p.locator('#wear-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth && [...d.querySelectorAll('button,label')].every(e=>e.offsetHeight>=44 && e.offsetWidth>=44)));
    if(width===390) await costShot(p,'C-preview-'+dark,'#wear-dialog');
    await p.evaluate(()=>{const b=document.querySelector('#wear-confirm');b.click();b.click()});
    await p.waitForSelector('#modal-vehicle',{state:'hidden'});
    const saved=await costStored(p,'logs');
    assert.equal(saved.length,initial.length);
    for(const [i,row] of saved.entries()){
      assert.equal(row.updatedAt,initial[i].updatedAt);
      assert.ok(Number.isSafeInteger(row.depreciationUpdatedAt) && row.depreciationUpdatedAt>0);
      const wearCost=initial[i].km*.5;
      assert.deepEqual(row,{...initial[i],wearRate:.5,wearCost,net:initial[i].cashFlow-wearCost,depreciationUpdatedAt:row.depreciationUpdatedAt});
    }
    const after=await costStored(p,'cfg');
    assert.deepEqual(after.pocketEntries,cfg.pocketEntries);
    assert.deepEqual(after.monthlyFixedByMonth,cfg.monthlyFixedByMonth);
    for(const field of ['daily_fixed','daily_tax']) assert.deepEqual(await costStored(p,field),wearSeed['vroomi_'+field+'_v1']);
    assert.equal((await costStored(p,'wear_recovery')).rows.length,2);
    await p.click('#tab-btn-history');
    assert.match(await p.innerText('#sum-total-net'),/605/);
    assert.match(await p.innerText('#sum-cash-sub'),/765/);
    if(width===390) await costShot(p,'C-after-'+dark,'#view-history > .cozy-card:first-child');
    await p.reload();
    await p.click('#btn-open-vehicle');
    await p.click('#wear-recover');
    if(width===390) await costShot(p,'C-recover-'+dark,'#wear-dialog');
    await commitWear(p);
    const restored=await costStored(p,'logs');
    for(const [i,r] of restored.entries()){
      const {depreciationUpdatedAt,...rest}=r;
      assert.ok(depreciationUpdatedAt>saved[i].depreciationUpdatedAt);
      assert.deepEqual(rest,initial[i]);
    }
    assert.deepEqual(await costStored(p,'cfg'),after);
    assert.deepEqual(errors,[]);
  });
}
test('DEPR-C04 C05 C28 C29 unchanged, invalid, empty and zero',async t=>{
  const {page:p}=await openFixture(t,{storage:wearSeed});
  const initial=await costStored(p,'logs');
  await changeWear(p,'3');
  assert.equal(await p.isVisible('#wear-dialog'),false);
  await changeWear(p,'-1');
  assert.ok(await p.isVisible('#modal-vehicle'));
  await p.fill('#cfg-wear-rate','');
  await p.click('#btn-save-vehicle');
  assert.ok(await p.isVisible('#modal-vehicle'));
  await p.fill('#cfg-wear-rate','0');
  await p.click('#btn-save-vehicle');
  await commitWear(p);
  assert.equal((await costStored(p,'cfg')).wearRate,0);
  assert.deepEqual(await costStored(p,'logs'),initial);
  const {page:empty}=await openFixture(t,{storage:{...wearSeed,vroomi_logs_v1:[]}});
  await changeWear(empty);
  await empty.click('#wear-options [value=month]');
  assert.ok(await empty.isDisabled('#wear-confirm'));
});
test('DEPR-C06 C19 C30 C32 Bangkok midnight, stale preview, mid-batch rollback',async t=>{
  const {page:p}=await openFixture(t,{storage:{...wearSeed,vroomi_logs_v1:[
    {...wearSeed.vroomi_logs_v1[0],isoDate:'2026-12-01'},{...wearSeed.vroomi_logs_v1[1],isoDate:'2026-11-30'}]},
    beforeGoto:p=>p.clock.setFixedTime(new Date('2026-11-30T17:01:00Z'))});
  const before=await costStored(p,'logs'),cfg=await costStored(p,'cfg');
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  assert.match(await p.innerText('#wear-preview'),/100 กม./);
  await p.clock.setFixedTime(new Date('2026-12-01T17:00:00Z'));
  await p.click('#wear-confirm');
  await p.waitForFunction(()=>document.querySelector('#wear-status').textContent.includes('ข้อมูลเปลี่ยน'));
  assert.deepEqual(await costStored(p,'logs'),before);
  await p.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='vroomi_logs_v1') throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v)};
  });
  await p.click('#wear-confirm');
  await p.waitForFunction(()=>document.querySelector('#wear-status').textContent.includes('บันทึกไม่ได้'));
  assert.deepEqual(await costStored(p,'logs'),before);
  assert.deepEqual(await costStored(p,'cfg'),cfg);
  assert.equal(await costStored(p,'wear_recovery'),null);
  await p.reload();
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  await commitWear(p);
  const after=await costStored(p,'logs');
  assert.equal(after[0].wearCost,50);
  assert.deepEqual(after[1],before[1]);
});

test('DEPR-C17 C18 later changes and deletes refuse recovery after reload',async t=>{
  const {page:p}=await openFixture(t,{storage:wearSeed});
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  await commitWear(p);
  const rows=await costStored(p,'logs');
  for(const changed of [[{...rows[0],updatedAt:rows[0].updatedAt+1,payout:1200},rows[1]],rows.slice(1)]){
    await p.evaluate(data=>{localStorage.vroomi_logs_v1=JSON.stringify(data)},changed);
    await p.reload();
    await p.click('#btn-open-vehicle');
    await p.click('#wear-recover');
    assert.ok(await p.isDisabled('#wear-confirm'));
    assert.deepEqual(await costStored(p,'logs'),changed);
  }
});
test('DEPR-C30 cloud read arriving during preview refreshes the amounts and clears acknowledgement', async t=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve});
  const storage=Object.fromEntries(Object.entries(wearSeed).map(([k,v])=>[accountPrefix+k,v]));
  const {page:p,errors}=await openFixture(t,{storage,api:async(req,url)=>{
    if(url.pathname==='/api/me') return {json:{configured:true,loggedIn:true,user:{sub:'A'}}};
    if(url.pathname==='/api/sync') {
      await pending;
      return {json:{ok:true,owner:'A',accountId:'A',updatedAt:100,payload:{
        logs:[{...wearSeed.vroomi_logs_v1[0],cashFlow:500,payout:600,net:200,updatedAt:100}]
      }}};
    }
  }});
  await changeWear(p);
  await p.click('#wear-options [value=all]');
  await p.check('#wear-ack');
  assert.match(await p.innerText('#wear-preview'),/255 → 605/);
  release();
  await p.waitForFunction(()=>document.getElementById('wear-preview').textContent.includes('355 → 705'));
  assert.equal(await p.isChecked('#wear-ack'),false);
  assert.ok(await p.isDisabled('#wear-confirm'));
  assert.deepEqual(errors,[]);
});
test('DEPR-C19 C30 another tab changed the ledger during preview, no partial write',async t=>{
  const {page:p}=await openFixture(t,{storage:wearSeed});
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  const before=await costStored(p,'cfg');
  const other=await p.context().newPage();
  await other.goto(origin+'/');
  await other.evaluate(()=>{
    const list=JSON.parse(localStorage.vroomi_logs_v1);
    list[0].payout=840;
    localStorage.vroomi_logs_v1=JSON.stringify(list);
  });
  await p.click('#wear-confirm');
  await p.waitForFunction(()=>document.getElementById('wear-status').textContent.length>0);
  assert.equal((await costStored(p,'logs'))[0].payout,840);
  assert.deepEqual(await costStored(p,'cfg'),before);
  assert.equal(await costStored(p,'wear_recovery'),null);
});

function wearServer() {
  const initial=record(701,{km:100,wearRate:3,wearCost:300,payout:1000,updatedAt:1,cashFlow:900,net:600,
    mode:'auto',unitPrice:14,effUsed:14,energyCost:100,extra:0,fuelId:'g95',tip:0,tipItems:[]});
  let state={logs:[initial],config:{...wearSeed.vroomi_cfg_v1,eff:14,price:14},dailyFixed:{[day]:0},dailyTax:{[day]:0}};
  let revision=10, retries=0;
  const posts=[];
  const api=(req,url)=>{
    if(url.pathname==='/api/me')return {json:{configured:true,loggedIn:true,user:{id:'A',sub:'A'}}};
    if(url.pathname!=='/api/sync')return;
    assert.equal(req.headers()['x-vroomi-owner'],'A');
    if(req.method()==='POST'){
      const input=readSyncInput(req.postDataJSON(),Date.now());
      assert.equal(input.accountId,'A');
      assert.ok(!JSON.stringify(input.payload).includes('wear_recovery'));
      posts.push(input);
      if(input.baseUpdatedAt!==revision){
        retries++;
        return {status:409,json:{ok:false,owner:'A',error:'stale_revision',updatedAt:revision,payload:state}};
      }
      const result=mergeSyncPayload(state,input,Date.now());
      state=result.payload;
      if(result.changed)revision++;
      return {json:{ok:true,owner:'A',updatedAt:revision,payload:state,conflicts:result.conflicts}};
    }
    return {json:{ok:true,accountId:'A',owner:'A',updatedAt:revision,payload:state}};
  };
  const storage={vroomi_trust_active_v1:'account:A',[accountPrefix+'vroomi_logs_v1']:state.logs,
    [accountPrefix+'vroomi_cfg_v1']:state.config,[accountPrefix+'vroomi_daily_fixed_v1']:state.dailyFixed,
    [accountPrefix+'vroomi_daily_tax_v1']:state.dailyTax};
  return {api,storage,posts,state:()=>state,retries:()=>retries};
}
const accountCost=(p,name)=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),accountPrefix+'vroomi_'+name+'_v1');
async function correctOnDevice(p) {
  await changeWear(p);
  await p.click('#wear-options [value=all]');
  await p.check('#wear-ack');
  assert.ok(await p.isEnabled('#wear-confirm'),await p.innerText('#wear-status'));
  await commitWear(p);
  const [row]=await accountCost(p,'logs');
  assert.equal(row.wearCost,50);
  assert.ok(row.depreciationUpdatedAt>0);
}
async function editDeviceIncome(p){
  await p.click('#tab-btn-history');
  await p.locator('#history-list [data-edit="701"]').first().evaluate(b=>b.click());
  await p.waitForSelector('#inp-payout');
  await p.fill('#inp-payout','1200');
  await p.click('#btn-save-today');
  if(await p.isVisible('#btn-confirm-ok'))await p.click('#btn-confirm-ok');
  await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k))[0].payout===1200,accountPrefix+'vroomi_logs_v1');
}
for(const offline of [false,true])test('DEPR-C21 C22 C23 two independent browsers: stale correction '+(offline?'offline upload':'409 retry'),async t=>{
  const cloud=wearServer();
  let connected=!offline;
  const {page:b,errors:eb}=await openFixture(t,{storage:cloud.storage,api:(req,url)=>connected?cloud.api(req,url):{status:503,json:{ok:false}}});
  const {page:a,errors:ea}=await openFixture(t,{api:cloud.api});
  const uploaded=a.waitForResponse(r=>r.url().endsWith('/api/sync')&&r.request().method()==='POST'&&r.ok()&&cloud.state().logs[0].payout===1200);
  await editDeviceIncome(a);
  await uploaded;
  const saved=b.waitForResponse(r=>r.url().endsWith('/api/sync')&&r.request().method()==='POST'&&r.ok()&&cloud.state().logs[0].wearCost===50);
  await correctOnDevice(b);
  assert.equal((await accountCost(b,'logs'))[0].payout,1000);
  if(offline){
    connected=true;
    await b.evaluate(()=>window.dispatchEvent(new Event('online')));
  }
  await saved;
  if(!offline)assert.ok(cloud.retries()>=1);
  assert.equal(cloud.state().config.wearRate,.5);
  assert.equal(cloud.state().logs.length,1);
  const [merged]=cloud.state().logs;
  assert.deepEqual([merged.id,merged.payout,merged.cashFlow,merged.wearCost,merged.net],[701,1200,1100,50,1050]);
  for(const page of [a,b]){
    await page.reload();
    await page.waitForFunction(k=>{const r=JSON.parse(localStorage.getItem(k))[0];return r.payout===1200&&r.wearCost===50&&r.net===1050},accountPrefix+'vroomi_logs_v1');
    assert.equal((await accountCost(page,'logs')).length,1);
  }
  await b.click('#btn-open-vehicle');
  await b.click('#wear-recover');
  assert.ok(await b.isDisabled('#wear-confirm')); // later income revision: no stale rollback
  assert.deepEqual([...ea,...eb],[]);
});
test('DEPR-C16 C21 Cloud recovery survives reload and wins over stale correction without changing shift clock',async t=>{
  const cloud=wearServer();
  const {page:p,errors}=await openFixture(t,{api:cloud.api});
  await p.waitForFunction(k=>!!localStorage.getItem(k),accountPrefix+'vroomi_logs_v1');
  const saved=p.waitForResponse(r=>r.url().endsWith('/api/sync')&&r.ok()&&cloud.state().logs[0].wearCost===50);
  await correctOnDevice(p);
  await saved;
  const before=cloud.state().logs[0];
  await p.reload();
  await p.click('#btn-open-vehicle');
  await p.click('#wear-recover');
  const restored=p.waitForResponse(r=>r.url().endsWith('/api/sync')&&r.ok()&&cloud.state().logs[0].wearCost===300);
  await commitWear(p);
  await restored;
  const [after]=cloud.state().logs;
  assert.equal(after.updatedAt,1);
  assert.ok(after.depreciationUpdatedAt>before.depreciationUpdatedAt);
  assert.deepEqual([after.payout,after.wearCost,after.net],[1000,300,600]);
  assert.equal(cloud.state().config.wearRate,.5);
  assert.equal(await accountCost(p,'wear_recovery'),null);
  assert.deepEqual(errors,[]);
});
test('DEPR-C21 offline account A correction never uploads into account B',async t=>{
  const cloud=wearServer();
  let connected=false;
  const requests=[];
  const {page:p}=await openFixture(t,{storage:cloud.storage,api:(req,u)=>{
    if(!connected)return {status:503,json:{ok:false}};
    if(u.pathname==='/api/me')return {json:{configured:true,loggedIn:true,user:{sub:'B'}}};
    if(u.pathname==='/api/sync'){
      requests.push([req.method(),req.headers()['x-vroomi-owner'],req.postData()]);
      return {json:{ok:true,accountId:'B',owner:'B',updatedAt:11,payload:{}}};
    }
    return {status:503,json:{ok:false}};
  }});
  await correctOnDevice(p);
  connected=true;
  const verified=p.waitForResponse(r=>r.url().endsWith('/api/me'));
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await verified;
  await p.waitForTimeout(1100);
  // Reconnection reloads the workspace. Only a clean read of the newly selected account is allowed.
  assert.deepEqual(requests,[['GET','B',null]]);
  assert.equal((await accountCost(p,'logs'))[0].wearCost,50);
  assert.equal(await p.evaluate(()=>localStorage.getItem('vroomi_trust_scope_v1:account:B:vroomi_wear_recovery_v1')),null);
});
test('DEPR-C19 account journal failure rolls back settings and recovery before ledger write',async t=>{
  const cloud=wearServer();
  const {page:p}=await openFixture(t,{storage:cloud.storage,api:()=>({status:503,json:{ok:false}})});
  const rows=await accountCost(p,'logs'),cfg=await accountCost(p,'cfg');
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  await p.evaluate(prefix=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(k===prefix+'vroomi_sync_settings_v2')throw new DOMException('quota','QuotaExceededError');
      return set.call(this,k,v);
    };
  },accountPrefix);
  await p.click('#wear-confirm');
  await p.waitForFunction(()=>document.querySelector('#wear-status').textContent.includes('บันทึกไม่ได้'));
  assert.deepEqual(await accountCost(p,'logs'),rows);
  assert.deepEqual(await accountCost(p,'cfg'),cfg);
  assert.equal(await accountCost(p,'wear_recovery'),null);
});
test('DEPR-C08 a shift just saved locally is eligible without reloading',async t=>{
  const {page:p}=await openFixture(t,{storage:{vroomi_cfg_v1:wearSeed.vroomi_cfg_v1}});
  await p.fill('#inp-km','100');
  await saveDriving(p,1200,2);
  await p.waitForFunction(()=>JSON.parse(localStorage.vroomi_logs_v1||'[]').length===1);
  const [before]=await costStored(p,'logs');
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  assert.ok(await p.isEnabled('#wear-confirm'),await p.innerText('#wear-status'));
  await commitWear(p);
  const [after]=await costStored(p,'logs');
  assert.equal(after.updatedAt,before.updatedAt);
  assert.equal(after.wearCost,50);
  assert.equal(after.net,before.cashFlow-50);
});
test('AUD-FIN-01 DEPR-C26 C27 corrected weekly/month/all, insight, chart, three PNGs, CSV, Coach and A4',async t=>{
  const {page:p,errors}=await openFixture(t,{query:'?plus=preview',storage:{...wearSeed,vroomi_logs_v1:[
    wearSeed.vroomi_logs_v1[0],{...wearSeed.vroomi_logs_v1[1],isoDate:'2026-12-10',date:'10 ธ.ค. 22:00'}]}});
  await changeWear(p);
  await p.click('#wear-options [value=month]');
  await commitWear(p);
  await p.click('#tab-btn-history');
  for (const mode of ['month','all','7d']) {
    await p.click(`[data-filter="${mode}"]`);
    assert.equal(await p.innerText('#sum-total-net'),'฿605');
    assert.equal(await p.innerText('#sum-avg'),'฿303');
    assert.equal(await p.innerText('#sum-kpi3-val'),'฿151');
    assert.match(await p.textContent('#history-list'),/310/);
    assert.match(await p.textContent('#insight-list'),/฿150/);
    assert.match(await p.textContent('#trend-chart'),/295/);
  }
  assert.equal(await p.getAttribute('[data-week-day="2026-12-11"]','data-net'),'310');
  await p.evaluate(()=>{
    const proto=CanvasRenderingContext2D.prototype,draw=proto.fillText;
    proto.fillText=function(text,...args){if(this.canvas.width===720)window.drawn?.push(String(text));return draw.call(this,text,...args)};
  });
  const files=new Set();
  for(let i=0;i<3;i++){
    await p.evaluate(()=>{window.drawn=[]});
    const download=p.waitForEvent('download');
    await p.click('#btn-share-summary');
    const image=await download;
    assert.match((await p.evaluate(()=>window.drawn)).join(' '),/฿605/);
    assert.ok((await readFile(await image.path())).length>1000);
    files.add(image.suggestedFilename());
  }
  assert.equal(files.size,3);
  const event=p.waitForEvent('download');
  await p.click('#btn-export-csv');
  const csv=await readFile(await (await event).path(),'utf8');
  assert.match(csv,/,50\.00,400\.00,350\.00,/);
  assert.match(csv,/,100\.00,395\.00,295\.00,/);
  await p.click('#plus-coach-open');
  const coach=await p.innerText('#plus-coach-metrics');
  await p.keyboard.press('Escape');
  await p.click('#plus-print-open');
  await p.evaluate(()=>{window.print=()=>{}});
  await p.click('#plus-print-button');
  const sheet=await p.textContent('#plus-print-sheet');
  assert.match(sheet,/ค่าเสื่อมรถที่กะไว้.{0,12}150/);
  const reportProfit=sheet.match(/กำไรจากที่จดไว้[^0-9]*([0-9.]+)/)?.[1];
  const pdf=await p.pdf({preferCSSPageSize:true});
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.ok(pdf.length>5000);
  assert.deepEqual(errors,[]);
  assert.match(coach,/กำไรรวม\s*฿605(?:\s|$)/);
  assert.match(sheet,/เงินกัน พ.ร.บ. ภาษีรถ และประกัน \(ต่อวันวิ่ง\)10\.00/);
  assert.equal((await costStored(p,'daily_tax'))[day],10);
  const coachHourly=coach.match(/กำไร \/ ชม\.\s*฿(\d+)/)?.[1];
  assert.deepEqual({coachHourly,reportProfit},{coachHourly:'151',reportProfit:'605.00'});
});

test('Coach verdict fits small screens in light, dark and Eye Shield', async t => {
  const {page,errors}=await openFixture(t,{query:'?plus=preview',storage:{vroomi_logs_v1:[
    record(800),record(801,{platform:'Bolt',hours:1})
  ]}});
  await page.click('#tab-btn-history');
  await page.click('#plus-coach-open');
  const verdict=page.locator('#plus-coach-verdict');
  assert.match(await verdict.innerText(),/Bolt คุ้มสุด ฿395/);
  for(const width of [320,360,390]){
    await page.setViewportSize({width,height:720});
    for(const mode of ['light','dark','shield']){
      await page.evaluate(mode=>{
        document.body.classList.toggle('dark-mode',mode!=='light');
        document.body.classList.toggle('eye-shield-on',mode==='shield');
      },mode);
      const evidence=await verdict.evaluate(el=>{
        const box=el.parentElement;
        return [box.scrollWidth<=box.clientWidth && box.getBoundingClientRect().right<=innerWidth,
          getComputedStyle(el.firstChild).color,getComputedStyle(box).backgroundColor];
      });
      t.diagnostic([width,mode,...evidence].join(' '));
      assert.ok(evidence[0]);
    }
  }
  assert.deepEqual(errors,[]);
});

test('PER: Thai Monday boundary, leap day, independent session ranges, tax, PDF and mobile layout', async t => {
  const dates = ['2024-02-25','2024-02-26','2024-02-29','2024-03-03','2024-03-04'];
  const {page,errors} = await openFixture(t, {
    query:'?shortcut=summary&plus=preview',
    beforeGoto:p=>p.clock.setFixedTime(new Date('2024-03-03T17:01:00Z')),
    storage:{vroomi_logs_v1:dates.map((isoDate,i)=>record(500+i,{isoDate,payout:500+i,net:395+i,cashFlow:395+i}))}
  });
  const summary = () => page.evaluate(()=>[window.__VROOMI_WEEK_CTRL__.getState(),
    document.querySelector('#sum-total-net').textContent,document.querySelector('#week-nav-range').textContent]);
  const layout = async (root) => {
    for (const width of [320,360,390,430]) {
      await page.setViewportSize({width,height:740});
      for (const mode of ['light','dark','shield']) {
        const result = await page.locator(root).evaluate(async (el,mode)=>{
          document.body.classList.toggle('dark-mode',mode!=='light');
          document.body.classList.toggle('eye-shield-on',mode==='shield');
          await document.fonts.ready;
          // Let ResizeObserver reposition the app's tab indicators after rotating.
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          return [document.documentElement,el,...el.querySelectorAll('.tool-range,.tool-period,.tool-range button,.vroomi-cozy-stepper')]
            .filter(n=>n.clientWidth && (n.scrollWidth>n.clientWidth+1 || n.getBoundingClientRect().right>innerWidth+1))
            .map(n=>n.id || n.className);
        },mode);
        assert.deepEqual(result,[],root+' '+width+' '+mode+' '+result);
      }
    }
  };
  const close = () => page.keyboard.press('Escape');
  const coach = () => page.click('#plus-coach-open');
  const profit = () => page.locator('#plus-coach-metrics .plus-metric-value').last().textContent();
  await page.click('[data-filter="7d"]');
  await page.click('#btn-week-prev');
  const initial = await summary();
  assert.equal(initial[0].selectedWeekStart,'2024-02-26');
  await coach();
  assert.equal(await profit(),'฿1,191');
  await layout('#plus-coach');
  await page.click('#plus-coach-range [data-mode="month"]');
  await page.click('#plus-coach-range [data-step="-1"]');
  assert.match(await page.textContent('#plus-coach-period'),/กุมภาพันธ์ 2567/);
  assert.equal(await profit(),'฿1,188');
  await close();
  await page.click('#tab-btn-tools');
  await page.click('#driver-ev-open');
  assert.equal(await page.textContent('#ev-current'),'฿225');
  await layout('#ev-comparison .wellness');
  await page.click('#ev-range [data-mode="month"]');
  assert.equal(await page.textContent('#ev-current'),'฿150');
  await close();
  await page.click('#tab-btn-history');
  for (let i=0;i<4;i++) {
    await coach();
    assert.match(await page.textContent('#plus-coach-period'),/กุมภาพันธ์ 2567/);
    await close();
  }
  await coach();
  await page.click('#plus-coach-range [data-step="-1"]');
  assert.match(await page.textContent('#plus-coach-period'),/มกราคม 2567/);
  assert.match(await page.textContent('#plus-coach-verdict'),/ยังไม่มียอด/);
  assert.doesNotMatch(await page.textContent('#plus-coach-metrics'),/1,188/);
  await page.click('#plus-coach-range [data-step="-1"]');
  assert.match(await page.textContent('#plus-coach-period'),/ธันวาคม 2566/);
  await page.click('#plus-coach-range [data-mode="7d"]');
  assert.equal(await profit(),'฿1,191');
  await close();
  await page.click('#plus-print-open');
  await layout('#plus-print-dialog');
  await page.click('[data-print-period="month"]');
  await page.click('#plus-print-month-prev');
  await page.evaluate(()=>{window.print=()=>{};});
  await page.click('#plus-print-button');
  const sheet = await page.textContent('#plus-print-sheet');
  assert.match(sheet,/1 ก.พ. 2567 – 29 ก.พ. 2567/);
  assert.match(sheet,/3 รายการ · 3 กะ/);
  assert.match(sheet,/1,188\.00/);
  const pdf = await page.pdf({preferCSSPageSize:true});
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  const parsed = spawnSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'});
  if (!parsed.error) assert.match(parsed.stdout,/1,188\.00/);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await close();
  await page.click('#plus-print-open');
  assert.equal(await page.inputValue('#plus-print-month'),'2024-02');
  await close();
  await page.click('#btn-open-energy-card-summary');
  await page.click('[data-vec-period="last_month"]');
  await page.waitForSelector('#vec-preview-img:visible');
  await layout('#vroomi-energy-backdrop');
  await page.click('#vec-close');
  await page.click('#btn-open-energy-card-summary');
  assert.equal(await page.getAttribute('#vroomi-energy-backdrop','data-period'),'last_month');
  await page.click('#vec-close');
  assert.deepEqual(await summary(),initial);
  await page.click('#tab-btn-tools');
  await page.click('#driver-ev-open');
  assert.equal(await page.textContent('#ev-current'),'฿150');
  assert.deepEqual(errors,[]);
});

test('Mini Pill syncs both directions, anchors scroll and preserves short shift money', async t => {
  const shift = (id,isoDate,hours,amount,platform) => record(id, {
    isoDate,hours,platform,payout:amount,cashFlow:amount,net:amount,energyCost:0,extra:0
  });
  const {page,errors} = await openFixture(t,{storage:{vroomi_logs_v1:[
    shift(1,day,0.1,400,'Grab'),shift(2,day,0.5,50,'Bolt'),
    shift(3,'2026-12-01',1,150,'LINE MAN'),shift(4,'2026-10-01',1,200,'Taxi')
  ]}});
  await page.click('#tab-btn-history');
  assert.ok((await page.locator('#cal-grid .cal-mini').allTextContents()).includes('+450'));
  await page.click('#viz-btn-time');
  const mini = page.locator('#time-period');
  let minContrast = Infinity;
  async function verify(mode,total) {
    for (const attr of ['data-filter','data-time-filter']) {
      assert.equal(await page.locator('['+attr+'].active[aria-pressed=true]').getAttribute(attr),mode);
    }
    assert.equal(await page.textContent('#sum-total-net'),'฿'+total);
    assert.equal(await page.textContent('#sum-gross-income'),'฿'+total);
    assert.equal(await page.isVisible('#week-nav-bar'),mode==='7d');
    const platforms = await page.textContent('#time-plat-grid');
    assert.equal(platforms.includes('Grab'),false);
    assert.equal(platforms.includes('LINE MAN'),mode!=='7d');
    assert.equal(platforms.includes('Taxi'),mode==='all');
    assert.match(await page.textContent('#time-rate-badge'),/฿133\/ชม/);
  }
  await verify('month',600);
  for (const width of [320,360,375,382,390,430]) {
    await page.setViewportSize({width,height:740});
    for (const theme of ['','dark-mode','dark-mode eye-shield-on']) {
      for (const scale of [100,110,118]) {
        await page.evaluate(([theme,scale])=>{
          document.body.classList.toggle('dark-mode',!!theme);
          document.body.classList.toggle('eye-shield-on',theme.includes('eye-shield'));
          document.documentElement.style.fontSize=scale+'%';
        },[theme,scale]);
        const contrast = await mini.evaluate(group=>{
          const rgb = color => color.match(/\d+/g).map(Number);
          function luminance(color) {
            const overlay = document.body.classList.contains('eye-shield-on');
            return .05 + rgb(color).reduce((sum,c,i)=>{
              const v = (overlay ? c*.84+[48,28,10][i]*.16 : c)/255;
              return sum + [.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
            },0);
          }
          const buttons = [...group.children];
          if(group.scrollWidth>group.clientWidth || buttons.some(b=>b.offsetTop!==buttons[0].offsetTop ||
              b.scrollWidth>b.clientWidth || b.offsetHeight<44 || b.getBoundingClientRect().right>innerWidth)) return 0;
          return Math.min(...buttons.map(b=>{
            const css=getComputedStyle(b);
            const fg=luminance(css.color);
            const bg=luminance(css.backgroundColor==='rgba(0, 0, 0, 0)'?getComputedStyle(group).backgroundColor:css.backgroundColor);
            return Math.max(fg,bg)/Math.min(fg,bg);
          }));
        });
        minContrast = Math.min(minContrast,contrast);
        assert.ok(contrast>=7,JSON.stringify({theme,width,scale,contrast}));
      }
      for (const [mode,total] of [['7d',450],['all',800],['month',600]]) {
        await mini.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
        const y=(await mini.boundingBox()).y;
        await page.click('[data-time-filter="'+mode+'"]');
        await verify(mode,total);
        assert.ok(Math.abs((await mini.boundingBox()).y-y)<3 && await page.evaluate(()=>scrollY>0),'scroll anchor '+mode);
      }
    }
  }
  await page.click('[data-filter="7d"]');
  await verify('7d',450);
  await page.click('#viz-btn-cal');
  assert.equal(await mini.isVisible(),false);
  t.diagnostic("Minimum pill contrast "+minContrast.toFixed(2)+":1");
  assert.deepEqual(errors,[]);
});

async function enterCare(p) {
  for (const id of ['tab-btn-tools','driver-vehicle-open']) await p.click('#'+id);
  await p.waitForSelector('#sub-panel-care');
}
const careBtn = (p,name) => p.locator('#sub-panel-care [role=tabpanel]:visible').getByRole('button',{name,exact:true}).first().click();
const careForm = p => p.locator('.sc-sheet[open]');
async function submitCare(p) {
  const d=careForm(p);
  await d.locator('button[type=submit]').click();
  assert.equal(await d.count(),0,await d.count()?await d.innerText():'');
}
async function addCare(p,name) {
  await careBtn(p,'เพิ่มรอบดูแล');
  const d=careForm(p);
  await d.locator('input[type=text]').fill(name);
  await d.locator('input[type=date]').fill('2026-12-18');
  await d.locator('input[type=number]').last().fill('1200');
  await submitCare(p);
}
test('SC two devices merge independent tasks with a stale revision, isolated guest',async t=>{
  const cloud=wearServer();
  const a=await openFixture(t,{api:cloud.api}), b=await openFixture(t,{api:cloud.api});
  for(const device of [a,b])await enterCare(device.page);
  for(const [p,name] of [[a.page,'ล้างแอร์'],[b.page,'น้ำมันเบรก']]){
    const posted=p.waitForResponse(r=>r.url().endsWith('/api/sync')&&r.request().method()==='POST'&&r.ok()&&JSON.stringify(cloud.state().carCare||{}).includes(name));
    await addCare(p,name);
    await posted;
  }
  assert.ok(cloud.retries()>0);
  assert.equal(Object.keys(cloud.state().carCare).filter(k=>k.startsWith('sc_task_')).length,2);
  await a.page.reload();
  await enterCare(a.page);
  await a.page.waitForFunction(()=>document.querySelector('#care-km-list').textContent.includes('น้ำมันเบรก'));
  assert.equal(await a.page.evaluate(()=>localStorage.getItem('vroomi_carcare_v1')),null);
  assert.deepEqual([...a.errors,...b.errors],[]);
});
test('SC mobile matrix, explicit migration, costs, warranty, backup and expiry',async t=>{
  const {page:p,errors}=await openFixture(t,{query:'?plus=preview',storage:{
    vroomi_logs_v1:[record(101)],vroomi_cfg_v1:{lastOdo:40000},vroomi_carcare_v1:{oilBaseKm:2,prbDate:'2027-02-01'}
  }});
  await enterCare(p);
  await p.click('#sc-tab-service');
  const root=p.locator('#care-km-list'),d=careForm(p);
  assert.match(await p.innerText('#care-total-km'),/^30 /);
  await careBtn(p,'ใช้เลขหน้าปัด');
  const readings=d.locator('input[type=number]');
  for(const [i,v] of ['40000','31000','29000'].entries())await readings.nth(i).fill(v);
  await submitCare(p);
  assert.match(await root.innerText(),/เหลืออีก 1,000 กม/);
  await addCare(p,'เช็ก <b>รถ</b>');
  assert.match(await root.innerText(),/฿1,200/);
  assert.equal(await root.locator('b').count(),0);
  await p.click('#sc-tab-docs');
  await careBtn(p,'เพิ่มวารันตี');
  await d.locator('input[type=text]').fill('ตัวรถ');
  await d.locator('input[type=number]').fill('40100');
  await submitCare(p);
  assert.match(await p.innerText('#sc-warranties'),/เหลือระยะรับประกัน\s*100 กม/);
  await p.click('#sc-tab-service');
  assert.doesNotMatch(await root.innerText(),/วารันตี/);
  await careBtn(p,'ทำแล้ว');
  await d.locator('input[type=number]').last().fill('350');
  await d.locator('input[type=text]').fill('ทดสอบ');
  await submitCare(p);
  await careBtn(p,'เพิ่มรอบดูแล');
  for(const width of [320,360,390,430])for(const mode of ['light','dark','shield'])for(const size of ['sm','md','lg']){
    await p.setViewportSize({width,height:700});
    const bad=await p.evaluate(({mode,size})=>{
      document.body.classList.toggle('dark-mode',mode!=='light');
      document.body.classList.toggle('eye-shield-on',mode==='shield');
      for(const s of ['sm','md','lg'])document.documentElement.classList.toggle('vroomi-font-'+s,s===size);
      return [...document.querySelectorAll('#care-km-list,.sc-card,.sc-sheet,.sc-sheet input,#care-km-list button,.sc-sheet button')].filter(e=>e.clientWidth&&(e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth+1||e.getBoundingClientRect().left< -1||e.matches('button,input')&&e.offsetHeight<44)).map(e=>e.outerHTML.slice(0,90));
    },{mode,size});
    assert.deepEqual(bad,[],[width,mode,size,JSON.stringify(bad)].join(' '));
  }
  await d.getByText('ยกเลิก').click();
  const backup=await p.evaluate(()=>JSON.parse(localStorage.vroomi_carcare_v1));
  assert.equal(backup.oilBaseKm,2);
  assert.equal(backup.prbDate,'2027-02-01');
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.vroomi_logs_v1)[0].net),395);
  await p.goto(origin+'/');
  await enterCare(p);
  assert.doesNotMatch(await root.innerText(),/เตรียมเงินดูแลรถ/);
  const free=await openFixture(t);
  await free.page.locator('#inp-restore-json').setInputFiles({name:'care.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({app:'Vroomi',logs:[],carCare:backup}))});
  await free.page.click('#btn-confirm-ok');
  await enterCare(free.page);
  await free.page.click('#sc-tab-history');
  const history=free.page.locator('#sc-history');
  assert.match(await history.innerText(),/฿350/);
  await history.getByText('แก้ไข').click();
  await careForm(free.page).locator('input[type=text]').fill('ตรวจแล้ว');
  await submitCare(free.page);
  assert.match(await history.innerText(),/ตรวจแล้ว/);
  await history.getByText('ลบ').click();
  await submitCare(free.page);
  assert.match(await history.innerText(),/\(0\)/);
  assert.deepEqual([...errors,...free.errors],[]);
});

test('SC trial expires during use, history remains editable and deletable, no balance changes',async t=>{
  const cloud=wearServer();
  cloud.state().carCare={sc_hist_77:{vehicle:'first',task:'oil',name:'น้ำมันเครื่อง',date:day,km:88,paid:99,time:1}};
  let tier='active';
  const {page:p,errors}=await openFixture(t,{api:(req,url)=>{
    if(url.pathname==='/api/me')return {json:{configured:true,loggedIn:true,user:{id:'A',sub:'A'},trial:{line:'',qr:''}}};
    if(url.pathname==='/api/plus-trial')return {json:{owner:'A',ok:true,tier,now:0,end:3000,remaining:5,limit:5,total:0}};
    return cloud.api(req,url);
  }});
  await enterCare(p);
  const root=p.locator('#care-km-list');
  await root.getByText('เตรียมเงินดูแลรถ · Plus').waitFor();
  const before=(await accountCost(p,'cfg')).pocketEntries;
  tier='expired';
  await p.context().setOffline(true);
  await root.getByText('เตรียมเงินดูแลรถ · Plus').waitFor({state:'detached'});
  await p.click('#sc-tab-history');
  const history=p.locator('#sc-history');
  await history.getByText('แก้ไข').click();
  await careForm(p).locator('input[type=text]').fill('ยังแก้ได้');
  await submitCare(p);
  assert.equal((await accountCost(p,'carcare')).sc_hist_77.note,'ยังแก้ได้');
  await history.getByText('ลบ').click();
  await submitCare(p);
  assert.equal((await accountCost(p,'carcare')).sc_hist_77.deleted,true);
  assert.deepEqual((await accountCost(p,'cfg')).pocketEntries,before);
  assert.deepEqual(errors,[]);
});

test('SC grouped panels keep warranties, documents, history and budget notices separate', async t => {
  const {page:p,errors} = await openFixture(t,{query:'?plus=preview',storage:{
    vroomi_cfg_v1:{fuelId:'lpg'},
    vroomi_carcare_v1:{
      oilInterval:500, tireInterval:1500, prbDate:'2026-12-21',
      sc_task_1:{vehicle:'first',name:'ตัวรถ',warranty:true,date:'2027-01-10'},
      sc_task_2:{vehicle:'first',name:'มอเตอร์',warranty:true,date:'2026-12-20'},
      sc_task_3:{vehicle:'first',name:'เช็กที่ศูนย์',date:'2027-01-28'},
      sc_hist_4:{vehicle:'first',name:'ยาง',km:0,date:day,note:'เปลี่ยนยางแล้ว'}
    }
  }});
  await enterCare(p);
  assert.ok(await p.isVisible('#sc-docs'));
  await p.click('#sc-tab-service');
  const tabs=p.locator('#sc-tabs [role=tab]');
  const service=p.locator('#care-km-list'), budget=service.locator('.sc-budget');
  assert.deepEqual(await tabs.allTextContents(),['เช็กระยะ','วารันตี & เอกสาร','ประวัติ & รถ']);
  assert.equal(await tabs.first().getAttribute('aria-selected'),'true');
  assert.doesNotMatch(await service.textContent(),/วารันตี|มอเตอร์|เปลี่ยนยางแล้ว/);
  assert.equal(await service.locator('[data-care-reset]').count(),3);
  assert.match(await service.innerText(),/เช็กที่ศูนย์/);
  assert.match(await budget.innerText(),/ยังไม่ทราบวัน 2 รายการ/);
  assert.doesNotMatch(await budget.innerText(),/ยังไม่ได้ใส่งบ|0 รายการ/);
  for(const days of [60,90]){
    await careBtn(p,days+' วัน');
    assert.match(await budget.innerText(),/ยังไม่ได้ใส่งบ 1 รายการ/);
    assert.ok(await budget.evaluate(e=>e.getBoundingClientRect().top-e.previousElementSibling.getBoundingClientRect().bottom>=12));
  }
  await tabs.first().press('ArrowRight');
  assert.ok(await p.isVisible('#care-docs-section'));
  assert.ok(await p.isVisible('#care-gas-row'));
  assert.equal(await p.locator('#sc-warranties .sc-card').count(),3);
  assert.doesNotMatch(await p.innerText('#care-alert-banner'),/มอเตอร์|น้ำมันเครื่อง/);
  await tabs.nth(1).press('ArrowRight');
  assert.ok(await p.getByText('เปลี่ยนยางแล้ว',{exact:true}).isVisible());
  await tabs.last().press('Home');
  for(const width of [320,360,375,382,390,430]) for(const mode of ['light','dark','shield']) for(const size of ['sm','md','lg']){
    await p.setViewportSize({width,height:700});
    await p.evaluate(({mode,size})=>{
      document.body.classList.toggle('dark-mode',mode!=='light');
      document.body.classList.toggle('eye-shield-on',mode==='shield');
      for(const s of ['sm','md','lg']) document.documentElement.classList.toggle('vroomi-font-'+s,s===size);
    },{mode,size});
    for(let i=0;i<3;i++){
      const layout=await tabs.nth(i).evaluate(tab=>{
        tab.click();
        if (tab.id==='sc-tab-docs') {
          const title=document.querySelector('#sc-docs-title');
          if (title.nextElementSibling.firstElementChild.getBoundingClientRect().top-title.getBoundingClientRect().bottom<10) return false;
        }
        for(const b of document.querySelectorAll('#care-km-list .sc-card button')) {
          if (b.offsetWidth && (b.offsetWidth<44 || b.offsetHeight<44 || b.scrollWidth>b.clientWidth+1)) return false;
        }
        const panels=document.querySelectorAll('#sub-panel-care [role=tabpanel]:not([hidden])');
        const fits=[...document.querySelectorAll('#sc-tabs,#sc-tabs button,#sub-panel-care [role=tabpanel]:not([hidden]),#sub-panel-care .sc-card,#care-docs-section')]
          .filter(e=>e.clientWidth).every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1&&(!e.matches('button')||e.offsetHeight>=44));
        return panels.length===1 && panels[0].id===tab.getAttribute('aria-controls') &&
          tab.getAttribute('aria-selected')==='true' && fits && document.documentElement.scrollWidth<=innerWidth;
      });
      assert.ok(layout,[width,mode,size,i].join(' '));
    }
  }
  assert.deepEqual(errors,[]);
});

test('SC42 missing anchors stay unknown through reload, actual zero, recovery, reset and deletion', async t => {
  const issues=[];
  const {page:p,errors}=await openFixture(t,{
    query:'?plus=preview',
    viewport:{width:320,height:700},
    api:(_,url)=>url.pathname==='/api/oil-prices'?{json:{live:false,prices:{g95:38}}}:null,
    beforeGoto:async page=>{
      await page.route('https://static.cloudflareinsights.com/beacon.min.js*', r=>r.fulfill({contentType:'application/javascript',body:'',headers:{'Access-Control-Allow-Origin':'*'}}));
      page.on('console',msg=>{if(msg.type()==='error')issues.push(msg.location().url+' '+msg.text())});
      await page.addInitScript(()=>window.addEventListener('securitypolicyviolation',e=>console.error(e.violatedDirective)));
    },
    storage:{
      vroomi_carcare_v1:{oilBaseKm:1200,tireBaseKm:1500,sc_task_1:{name:'กรองอากาศ',vehicle:'first',interval:5000,base:0,budget:800}},
      vroomi_logs_v1:Array.from({length:8},(_,i)=>record(300+i,{isoDate:new Date(Date.parse(day)-i*2*86400000).toISOString().slice(0,10),km:100}))
    }
  });
  await enterCare(p);
  await p.evaluate(()=>document.documentElement.classList.add('vroomi-font-lg'));
  const service=p.locator('#care-km-list'), form=careForm(p);
  const read=()=>p.evaluate(()=>JSON.parse(localStorage.vroomi_carcare_v1));
  await careBtn(p,'ใช้เลขหน้าปัด');
  assert.equal(await form.locator('input:required').count(),1);
  const nums=form.locator('input[type=number]');
  await nums.first().fill('45000');
  for(const i of [1,2,3])assert.equal(await nums.nth(i).inputValue(),'');
  await nums.nth(1).fill('2000');
  await form.locator('.sc-check').first().click();
  assert.ok(await nums.nth(1).isDisabled());
  await submitCare(p);
  const saved=await read();
  assert.equal(saved.oilBaseKm,1200);
  assert.equal(saved.tireBaseKm,1500);
  assert.deepEqual(saved.sc_profile_first.anchors,{oil:null,tire:null,sc_task_1:null});
  await p.reload();
  await enterCare(p);
  assert.equal(await service.getByText('ยังไม่มีข้อมูลครั้งล่าสุด',{exact:true}).count(),3);
  assert.equal(await p.evaluate(()=>window.__VROOMI_CARE_LEVEL__),'none');
  assert.doesNotMatch(await service.innerText(),/คาดว่าถึงกำหนด|ถึงรอบเช็กแล้ว/);
  assert.equal(await service.locator('.sc-budget .sc-amount').innerText(),'฿0');
  const oil=service.locator('.sc-card').filter({has:p.locator('#sc-options-oil')});
  await oil.getByText('ระบุระยะครั้งล่าสุด').click();
  await nums.first().fill('39000');
  await submitCare(p);
  assert.match(await oil.innerText(),/4,000 กม/);
  await oil.locator('.sc-more').click();
  await oil.locator('[data-care-reset]').click();
  await form.getByText('ยกเลิก').click();
  assert.match(await oil.innerText(),/4,000 กม/);
  await oil.locator('[data-care-reset]').click();
  await submitCare(p);
  assert.match(await oil.innerText(),/10,000 กม/);
  assert.ok(!Object.keys(await read()).some(k=>k.startsWith('sc_hist_')));
  const tire=service.locator('.sc-card').filter({has:p.locator('#sc-options-tire')});
  await tire.getByText('ทำแล้ว').click();
  await nums.last().fill('1500');
  await submitCare(p);
  assert.match(await tire.innerText(),/15,000 กม/);
  await p.click('#sc-tab-history');
  assert.match(await p.innerText('#sc-history'),/หน้าปัด 45,000 กม. · ฿1,500/);
  await p.click('#sc-tab-service');
  const custom=service.locator('.sc-card').filter({has:p.locator('#sc-options-sc_task_1')});
  await custom.getByText('ระบุระยะครั้งล่าสุด').click();
  await nums.first().fill('0');
  await submitCare(p);
  assert.match(await custom.innerText(),/เกิน 40,000 กม/);
  await custom.locator('.sc-more').click();
  await custom.getByText('ลบรายการ').click();
  await submitCare(p);
  assert.equal((await read()).sc_task_1.deleted,true);
  assert.deepEqual([...errors,...issues],[]);
});

test('SC42 two taps, highest urgency, first expired document, warranty progress and SVG controls', async t=>{
  for(const [km,prbDate,limit,docs] of [
    [500,'',100000,false], [9500,'',100000,false], [10500,'2026-12-20',100000,false],
    [9500,'2026-12-20',100000,true], [9500,'',9900,true], [9500,'',9000,true]
  ]){
    const {page:p,errors}=await openFixture(t,{storage:{vroomi_carcare_v1:{
      sc_profile_first:{km,time:2,anchors:{oil:0,tire:0}},prbDate,
      sc_task_1:{vehicle:'first',name:'ตัวรถ',warranty:true,limit,date:'2029-12-11'}
    }}});
    await enterCare(p);
    assert.equal(await p.isVisible('#sc-docs'),docs);
    assert.equal(await p.isVisible('#care-km-list'),!docs);
    assert.equal(await p.locator('.sc-plan').count(),0);
    await p.click('#sc-tab-docs');
    assert.equal(await p.locator('#sc-warranties progress').getAttribute('max'),String(limit));
    assert.match(await p.innerText('#sc-warranties'),/ครบกำหนด .*2572/);
    if(limit===9900)assert.match(await p.innerText('#sc-warranties'),/400 กม/);
    assert.deepEqual(errors,[]);
    await p.context().close();
  }
  const {page:p,errors}=await openFixture(t,{storage:{vroomi_carcare_v1:{prbDate:'2026-12-25',taxDate:'2026-11-28'}}});
  for(const id of ['btn-care-home-dismiss','btn-pwa-dismiss','btn-oil-tmr-dismiss','btn-close-inapp','first-log-dismiss','btn-dismiss-domain-notice']){
    assert.ok(await p.locator('#'+id).evaluate(b=>b.querySelector('svg')&&parseFloat(getComputedStyle(b).minHeight)>=44&&parseFloat(getComputedStyle(b).minWidth)>=44),id);
  }
  await p.click('#btn-care-home-view');
  await p.waitForSelector('#care-tax-row.sc-doc-target');
  assert.deepEqual(errors,[]);
});

test('SC42 vehicle-specific chips, optional warranty mileage and Plus money-first order',async t=>{
  for(const [vehicleType,fuelId,names] of [
    ['car','g95','ไส้กรองอากาศ,ผ้าเบรก,แบตเตอรี่ 12V,น้ำมันเกียร์,ยางรถ,ระบบปรับอากาศ'],
    ['car','ev_home','เช็กระยะศูนย์,ผ้าเบรก,แบตเตอรี่ 12V,ระบบปรับอากาศ,ยางรถ,ระบบหล่อเย็น'],
    ['moto','g95','น้ำมันเครื่อง,ผ้าเบรก,ยาง,สายพาน,โซ่และสเตอร์,แบตเตอรี่']
  ]){
    const {page:p,errors}=await openFixture(t,{query:'?plus=preview',viewport:{width:320,height:700},storage:{
      vroomi_cfg_v1:{vehicleType,fuelId},vroomi_carcare_v1:{sc_task_1:{name:'นัดศูนย์',vehicle:'first',date:'2026-12-21',budget:1500}}
    }});
    await enterCare(p);
    await p.evaluate(()=>document.documentElement.classList.add('vroomi-font-lg'));
    const plan=p.locator('.sc-plan');
    assert.match(await plan.innerText(),/90 วัน[\s\S]+ค่าใช้จ่ายที่คาดไว้\s*฿1,500[\s\S]+เงินในกระปุกดูแลรถ ฿0\s*ยังขาดอีก ฿1,500\s*ลองเก็บเพิ่มวันละ ฿150\s*รายการที่กำลังจะถึง[\s\S]+ดูกระปุกดูแลรถ/);
    await careBtn(p,'เพิ่มรอบดูแล');
    const d=careForm(p), chips=d.locator('.sc-row').first().locator('button');
    assert.deepEqual(await chips.allTextContents(),names.split(','));
    await chips.first().click();
    assert.equal(await d.getByPlaceholder('เช่น 10000').inputValue(),'');
    assert.equal(await d.locator('input[type=text]').inputValue(),names.split(',')[0]);
    await d.getByText('ยกเลิก').click();
    await p.click('#sc-tab-docs');
    await careBtn(p,'เพิ่มวารันตี');
    const label=d.locator('.sc-check');
    assert.ok(await label.evaluate(e=>e.firstChild.type==='checkbox'&&e.offsetHeight>=44));
    await label.click();
    assert.ok(await d.locator('input[type=number]').isDisabled());
    await d.locator('input[type=text]').fill('วารันตีพิเศษ');
    await d.locator('input[type=date]').fill('2030-01-01');
    await submitCare(p);
    assert.match(await p.innerText('#sc-warranties'),/ไม่จำกัดระยะทาง/);
    assert.equal(await p.locator('#sc-warranties progress').count(),0);
    assert.deepEqual(errors,[]);
  }
});
