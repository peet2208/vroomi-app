import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { extname } from 'node:path';
import test, { after } from 'node:test';

const { chromium } = await import(process.env.VROOMI_PLAYWRIGHT
  ? pathToFileURL(process.env.VROOMI_PLAYWRIGHT).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.VROOMI_CHROME });
after(() => browser.close());

for (const width of [320, 360, 390]) test('EV calculator at ' + width, async t => {
  const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.route('**/*', async route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== 'ev.invalid') return route.abort();
    if (pathname.startsWith('/api/')) return route.fulfill({ json: { configured:false, loggedIn:false } });
    const file = pathname === '/' ? '/index.html' : pathname;
    const type = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css' };
    const body = await readFile(new URL('../public' + file, import.meta.url)).catch(() => null);
    return body ? route.fulfill({ body, contentType:type[extname(file)] || 'application/octet-stream' })
      : route.fulfill({ status:404 });
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem('vroomi_cfg_v1')) localStorage.setItem('vroomi_cfg_v1', JSON.stringify({fuelId:'ev_dc',eff:6,price:7}));
  });
  await page.clock.setFixedTime(new Date('2026-12-17T03:00Z'));
  await page.goto('https://ev.invalid/');
  async function open() {
    for (const id of ['#tab-btn-tools','#driver-vehicle-open','#sub-btn-fuellog','#ev-prepaid summary'])
      await page.click(id);
  }
  await open();
  assert.equal(await page.locator('#ev-prepaid [id^="ev-"]').count(), 0, 'keep legacy EV comparison IDs isolated');
  const click = selector => page.click(selector);
  const fill = (id,value) => page.fill('#evcalc-'+id,value);
  const summary = () => page.innerText('#evcalc-summary');
  const inView = async () => {
    if (width !== 390) return;
    const box = await page.locator('#evcalc-send').boundingBox();
    const top = await page.locator('#evcalc-edit').boundingBox();
    assert.ok(top?.y >= 0 && box && box.y + box.height <= 844, JSON.stringify({top,box}));
  };
  assert.equal(await page.locator('#ev-prepaid select,#ev-prepaid datalist').count(),0);
  await click('#evcalc-edit');
  assert.equal(await page.locator('#evcalc-list button').count(),6);
  assert.notEqual(await page.evaluate(()=>document.activeElement.id),'evcalc-car');
  await fill('car','ดอลฟิน');
  await click('#evcalc-option-0');
  await click('#evcalc-edit');
  assert.equal(await page.inputValue('#evcalc-capacity'),'44.9');
  await fill('car','น้องโลมา');
  assert.equal(await page.inputValue('#evcalc-capacity'),'44.9');
  await fill('capacity','45.5');
  await click('#evcalc-done');
  await click('#evcalc-station');
  await click('[data-station="PEA VOLTA"]');
  assert.match(await summary(),/6[.]90/);
  await inView();
  await click('#evcalc-station');
  await fill('off','0');
  assert.ok(await page.isDisabled('#evcalc-done'));
  await fill('off','5.9');
  await fill('on','7');
  await click('[data-period="off"]');
  await click('#evcalc-done');
  assert.match(await page.innerText('#evcalc-breakdown'),/177[.]00/);
  await click('#evcalc-station');
  await click('[data-period="auto"]');
  await click('#evcalc-done');
  await click('[data-target="80"]');
  assert.match(await page.innerText('#evcalc-breakdown'),/210[.]00/);
  await click('[data-current="40"]');
  await click('[data-step="-1"]');
  assert.equal(await page.inputValue('#evcalc-slider'),'39');
  await page.press('#evcalc-slider','ArrowRight');
  assert.equal(await page.inputValue('#evcalc-current'),'40');
  await fill('current','20');
  assert.equal(await page.inputValue('#evcalc-slider'),'20');
  await page.clock.setFixedTime(new Date('2026-12-17T15:00Z'));
  await page.click('[data-target="90"]');
  assert.match(await page.innerText('#evcalc-rate'), /Off-Peak/);
  assert.match(await page.innerText('#evcalc-summary'), /5\.90/);
  await page.clock.setFixedTime(new Date('2026-12-18T02:00Z'));
  await page.click('[data-mode="budget"]');
  await page.click('[data-budget="500"]');
  assert.match(await page.innerText('#evcalc-warning'), /220\.00/);
  await click('[data-stop="80"]');
  assert.match(await page.innerText('#evcalc-warning'),/290[.]00/);
  await inView();
  await click('#evcalc-use');
  assert.equal(await page.inputValue('#evcalc-budget'),'210');
  assert.ok(await page.isHidden('#evcalc-warning'));
  await click('[data-stop="custom"]');
  await fill('stop','20');
  assert.ok(await page.isHidden('#evcalc-send'));
  await fill('stop','87');
  await click('[data-budget="500"]');
  await inView();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('vroomi_ev_calc_v1')).stop),87);
  await click('[data-stop="100"]');
  assert.equal(await page.locator('#evcalc-table tbody tr').count(), 4);
  for (const scale of ['lg','md','sm']) {
    await page.evaluate(scale=>{
      const html = document.documentElement;
      for(const s of ['lg','md','sm']) html.classList.toggle('vroomi-font-'+s,s===scale);
      document.querySelector('#ev-prepaid details').scrollIntoView({behavior:'instant',block:'start'});
    },scale);
    await inView();
    for (const theme of ['', 'dark-mode', 'eye-shield-on', 'dark-mode eye-shield-on']) {
      await page.evaluate(theme => {
        for (const c of ['dark-mode','eye-shield-on']) document.body.classList.toggle(c, theme.includes(c));
        return document.fonts.ready.then(() => true);
      }, theme);
      const overflow = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('#ev-prepaid, #ev-prepaid *')]
          .filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
          .map(e => e.id || e.tagName));
      assert.deepEqual(overflow, [], theme);
    }
  }
  const ledger = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => /fuel|logs/.test(k)));
  const before = await ledger();
  await page.click('#evcalc-send');
  assert.equal(await page.inputValue('#inp-fl-baht'), '280.00');
  assert.equal(await page.inputValue('#inp-fl-price'), '7.00');
  assert.equal(await page.inputValue('#inp-fl-odo'), '');
  assert.deepEqual(await ledger(), before);
  await page.click('#ev-prepaid summary');
  assert.equal(await page.isVisible('#evcalc-send'), false);
  assert.match(await page.innerText('#evcalc-note'), /รายการค้าง/);
  await page.reload();
  await open();
  assert.equal(await page.isVisible('#evcalc-edit'), true);
  assert.match(await page.innerText('#evcalc-model'),/น้องโลมา/);
  await click('#evcalc-edit');
  assert.match(await page.innerText('#evcalc-reference'),/Dolphin/);
  assert.equal(await page.inputValue('#evcalc-capacity'), '45.5');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#ev-prepaid dialog',{state:'hidden'});
  await click('#evcalc-station');
  assert.equal(await page.inputValue('#evcalc-on'), '7');
  assert.equal(await page.inputValue('#evcalc-off'), '5.9');
  await page.goBack();
  await page.waitForSelector('#ev-prepaid dialog',{state:'hidden'});
  await page.fill('#evcalc-current', '90');
  assert.equal(await page.isVisible('#evcalc-send'), false);
  await page.click('[data-target="100"]');
  assert.match(await page.innerText('#evcalc-breakdown'), /35\.00/);
  await page.click('#evcalc-send');
  assert.equal(await page.inputValue('#inp-fl-baht'), '35.00');
  if (width === 390) {
    for (const cat of ['gas','oil','ev']) {
      await click('#btn-open-vehicle');
      await click('#cfg-cat-'+cat);
      await click('#btn-save-vehicle');
      await click('#btn-cf-fuel-ok');
      assert.equal(await page.locator('#ev-prepaid').evaluate(n=>n.hidden),cat!=='ev');
    }
  }
  for (const fuelId of ['lpg','g95','ev_home']) {
    await page.evaluate(fuelId => localStorage.setItem('vroomi_cfg_v1', JSON.stringify({fuelId,eff:6,price:7})),fuelId);
    await page.goto('https://ev.invalid/?shortcut=fuel');
    await page.waitForSelector('#sub-panel-fuellog');
    assert.equal(await page.isVisible('#ev-prepaid'),fuelId==='ev_home');
  }
  await click('#ev-prepaid summary');
  assert.match(await page.innerText('#evcalc-model'),/น้องโลมา/);
  await page.evaluate(()=>localStorage.setItem('vroomi_ev_calc_v1','{broken'));
  await page.reload();
  await click('#ev-prepaid summary');
  assert.ok(await page.isHidden('#evcalc-send'));
  await click('#evcalc-edit');
  await fill('car','Tesla Model Y');
  await click('#evcalc-option-0');
  assert.equal(await page.inputValue('#evcalc-capacity'),'');
  assert.ok(await page.isDisabled('#evcalc-done'));
  await fill('car','รถเช่า <b>ทดสอบ</b>');
  await fill('capacity','47.5');
  await click('#evcalc-done');
  assert.equal(await page.locator('#evcalc-model b').count(),0);
  await click('#evcalc-station');
  await fill('on','8.25');
  await click('[data-period="on"]');
  await click('#evcalc-done');
  assert.match(await page.innerText('#evcalc-rate'),/ราคาที่คุณตั้งไว้/);
  await click('#evcalc-edit');
  await page.mouse.click(10,10);
  assert.ok(await page.isHidden('#ev-prepaid dialog'));
  assert.deepEqual(errors, []);
});
