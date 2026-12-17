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
  const page = await browser.newPage({ viewport: { width, height: 800 }, serviceWorkers: 'block' });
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
  await page.selectOption('#evcalc-car', 'BYD Dolphin');
  assert.equal(await page.inputValue('#evcalc-capacity'), '44.9');
  await page.fill('#evcalc-capacity', '45.5');
  await page.click('[data-station="PEA VOLTA"]');
  assert.equal(await page.isVisible('#evcalc-settings'), false);
  assert.equal(await page.isVisible('#evcalc-current'), true);
  assert.match(await page.innerText('#evcalc-edit'), /BYD Dolphin.*45\.5 kWh.*6\.90/s);
  await page.click('#evcalc-edit');
  await page.fill('#evcalc-off', '0');
  assert.ok(await page.isDisabled('#evcalc-done'));
  await page.fill('#evcalc-off', '5.9');
  await page.fill('#evcalc-on', '7');
  await page.click('[data-target="80"]');
  assert.match(await page.innerText('#evcalc-answer'), /210\.00/);
  await page.selectOption('#evcalc-period','off');
  assert.match(await page.innerText('#evcalc-answer'), /177\.00/);
  await page.selectOption('#evcalc-period','auto');
  await page.click('#evcalc-done');
  await page.clock.setFixedTime(new Date('2026-12-17T15:00Z'));
  await page.click('[data-target="90"]');
  assert.match(await page.innerText('#evcalc-rate'), /Off-Peak/);
  assert.match(await page.innerText('#evcalc-summary'), /5\.90/);
  await page.clock.setFixedTime(new Date('2026-12-18T02:00Z'));
  await page.click('[data-mode="budget"]');
  await page.click('[data-budget="500"]');
  assert.match(await page.innerText('#evcalc-warning'), /220\.00/);
  assert.equal(await page.locator('#evcalc-table tbody tr').count(), 4);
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
  assert.equal(await page.isVisible('#evcalc-settings'), false);
  assert.equal(await page.inputValue('#evcalc-capacity'), '45.5');
  assert.equal(await page.inputValue('#evcalc-on'), '7');
  assert.equal(await page.inputValue('#evcalc-off'), '5.9');
  await page.fill('#evcalc-current', '90');
  assert.equal(await page.isVisible('#evcalc-send'), false);
  await page.click('[data-target="100"]');
  assert.match(await page.innerText('#evcalc-answer'), /35\.00/);
  await page.click('#evcalc-send');
  assert.equal(await page.inputValue('#inp-fl-baht'), '35.00');
  if (width === 320) {
    await page.evaluate(() => {
      localStorage.setItem('vroomi_cfg_v1', JSON.stringify({fuelId:'gasohol95',eff:12,price:35}));
      localStorage.setItem('vroomi_ev_calc_v1', '{broken');
    });
    await page.reload();
    await open();
    assert.equal(await page.inputValue('#evcalc-capacity'), '50');
    assert.equal(await page.isVisible('#evcalc-send'), false);
    assert.match(await page.innerText('#evcalc-note'), /เลือกพลังงานไฟฟ้า/);
  }
  assert.deepEqual(errors, []);
});
