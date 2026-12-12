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

async function openFixture(t, { query = '', storage = {}, api, viewport = {width:390,height:844} } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers:'block' });
  t.after(() => context.close());
  await context.addInitScript(data => {
    if (sessionStorage.getItem('fixture-initialized')) return;
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    sessionStorage.setItem('fixture-initialized', '1');
  }, storage);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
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
  await page.goto(origin + '/' + query, {waitUntil:'domcontentloaded'});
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
  const names = await readdir(new URL('illustrations/',publicRoot));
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
  assert.match(await page.locator('#driver-hotspots-air').innerText(), /ยังไม่มีข้อมูลสด/);
  await page.locator('#driver-hotspots-events-tab').click();
  assert.match(await page.locator('#driver-hotspots-events').innerText(), /ยังไม่มีงาน/);
  await page.locator('#driver-hotspots-dialog .driver-dialog-close').click();
  await page.locator('#driver-vehicle-open').click();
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
  assert.ok(await sheet.evaluate(el => el.scrollHeight > el.clientHeight));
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
  const oil = page.locator('#care-km-list > div').filter({has:page.locator('[data-care-reset="oil"]')});
  assert.match(await oil.innerText(),/ถึงรอบเช็กแล้ว/);
  await oil.locator('[data-care-reset="oil"]').click();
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
  const airport = code => page.locator('#driver-hotspots-air article').filter({hasText:code}).getByRole('link');
  await openMap(airport('BKK'),'สนามบินสุวรรณภูมิ');
  await openMap(airport('DMK'),'สนามบินดอนเมือง');
  await page.locator('#driver-hotspots-events-tab').click();
  const event = page.locator('#driver-hotspots-events article');
  await event.getByRole('heading',{name:'คอนเสิร์ตตัวอย่าง'}).waitFor();
  assert.equal(await event.count(),1);
  assert.match(await event.innerText(),/22:30/);
  await openMap(event.getByRole('link'),venue);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(),false);
  assert.equal(await page.locator('#driver-hotspots-open').evaluate(el => document.activeElement === el),true);
  assert.deepEqual(errors,[]);
});

test('Installed shortcuts open the requested panels without exposing Care or Plus', async t => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', publicRoot), 'utf8'));
  const panels = new Map([
    ['/?shortcut=today', '#view-today'],
    ['/?shortcut=summary', '#view-history [data-filter="month"].active'],
    ['/?shortcut=fuel', '#sub-panel-fuellog']
  ]);
  assert.deepEqual(manifest.shortcuts.map(s => s.url), [...panels.keys()]);
  for (const [url, panel] of panels) {
    const {page, errors} = await openFixture(t, {query:new URL(url, origin).search});
    await page.locator(panel).waitFor({state:'visible'});
    assert.equal(await page.locator('a[href="/care"], a[href*="vroomi-care"]').count(), 0);
    assert.equal(await page.locator('#plus-history-actions').isVisible(), false);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test('Plus Coach tracks calendar months and the all-time filter, including tax changes', async t => {
  const {page, errors} = await openFixture(t, {
    query:'?shortcut=summary&plus=preview',
    storage:{vroomi_logs_v1:[record(2), record(1, {
      isoDate:'2026-11-30', payout:600, net:495, cashFlow:495
    })]}
  });
  for (const [selector, amount] of [[null,395], ['#btn-cal-prev',495], ['[data-filter="all"]',890]]) {
    if (selector) await page.locator(selector).click();
    assert.equal(await page.locator('#sum-total-net').textContent(), '฿'+amount);
    await page.locator('#plus-coach-open').click();
    if (!await page.locator('#plus-tax-rate').isVisible()) {
      await page.locator('#plus-coach .plus-tax-box summary').click();
    }
    await page.locator('#plus-tax-rate').selectOption('50');
    assert.equal(await page.locator('#plus-coach-metrics .plus-metric-value').last().textContent(), '฿'+amount);
    await page.keyboard.press('Escape');
  }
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
      assert.ok(Math.abs(await font('#driver-fare-title') - 20 * scale) < .01);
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
