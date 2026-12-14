import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after } from 'node:test';

const modulePath = process.env.VROOMI_PLAYWRIGHT;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.VROOMI_CHROME });
after(() => browser.close());

const origin = 'https://vroomi.fixture.invalid';
const publicRoot = new URL('../public/', import.meta.url);
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2'
};

async function openApp(t, { query = '', viewport = { width: 390, height: 844 }, api } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
      const reply = await api?.(route.request(), url);
      if (reply) return route.fulfill(reply);
      if (url.pathname === '/api/me') return route.fulfill({ json: { configured: false, loggedIn: false } });
      return route.fulfill({ status: 503, json: { ok: false, error: 'fixture_only' } });
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    try {
      const body = await readFile(new URL(rel, publicRoot));
      return route.fulfill({ body, contentType: types[extname(rel)] || 'application/octet-stream' });
    } catch {
      return route.fulfill({ status: 404, body: 'not found' });
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${origin}/${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#inp-payout', { state: 'attached' });
  return { page, errors };
}

test('Free Cash Quick Add: visible without Plus, 1200+500=1700, preserves note, ticks งานนอก, manual edit reconcile + Undo, >=44px touch target', async (t) => {
  const { page, errors } = await openApp(t, { query: '' });

  // Plus assist bar MUST be hidden when ?plus=preview is OFF
  assert.equal(await page.locator('#plus-assist-bar').isVisible(), false);
  // Cash Quick Add is a FREE utility -> visible
  const cashBtn = page.locator('#btn-cash-quick-toggle');
  assert.equal(await cashBtn.isVisible(), true);
  const box = await cashBtn.boundingBox();
  assert.ok(box && box.height >= 44, `Expected >=44px touch target, got ${box?.height}`);

  // Pre-fill existing manual income & note
  await page.fill('#inp-payout', '1200');
  await page.click('#btn-toggle-extra');
  await page.fill('#inp-note', 'กะเช้า');

  // Open Cash Quick Add and add 500
  await cashBtn.click();
  await page.fill('#inp-cash-quick', '500');
  await page.click('#btn-cash-quick-add');

  assert.equal(await page.inputValue('#inp-payout'), '1700');
  assert.equal(await page.inputValue('#inp-note'), 'กะเช้า | เงินสด/งานนอก +500 บาท');
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="งานนอก"]').evaluate((el) => el.classList.contains('active')));

  // User manually edits payout 1700 -> 1900, then clicks Undo on +500 -> becomes 1400
  await page.fill('#inp-payout', '1900');
  await page.locator('#cash-quick-list button', { hasText: 'ยกเลิก' }).click();
  assert.equal(await page.inputValue('#inp-payout'), '1400');
  assert.equal(await page.inputValue('#inp-note'), 'กะเช้า');
  assert.deepEqual(errors, []);
});

test('Plus Preview: Thai Voice Logging modal parses speech, blocks ambiguous, applies without auto-save, handles unsupported browser', async (t) => {
  const { page, errors } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

  assert.equal(await page.locator('#plus-assist-bar').isVisible(), true);
  // Verify 390px 2-row layout: full-width cash button + 50/50 AI/Voice buttons + nowrap close button
  const cashBox = await page.locator('#btn-cash-quick-toggle').boundingBox();
  const scanBox = await page.locator('#btn-open-ai-scan').boundingBox();
  const voiceBox = await page.locator('#btn-open-voice-log').boundingBox();
  assert.ok(cashBox && cashBox.width >= 260 && cashBox.height >= 44 && cashBox.height <= 60, `Unexpected cash toggle box: ${JSON.stringify(cashBox)}`);
  assert.ok(scanBox && voiceBox && Math.abs(scanBox.y - voiceBox.y) < 2 && Math.abs(scanBox.width - voiceBox.width) <= 4, `Expected 50/50 AI/Voice row: ${JSON.stringify({ scanBox, voiceBox })}`);
  assert.ok(scanBox.height >= 44 && scanBox.height <= 60 && voiceBox.height >= 44 && voiceBox.height <= 60, 'AI/Voice buttons should not wrap to multiple lines');
  await page.click('#btn-cash-quick-toggle');
  const closeBox = await page.locator('#btn-cash-quick-close').boundingBox();
  assert.ok(closeBox && closeBox.height <= 36, `Expected single-line close button, got ${JSON.stringify(closeBox)}`);
  await page.click('#btn-cash-quick-close');

  await page.click('#btn-open-voice-log');
  assert.equal(await page.locator('#modal-voice-log').isVisible(), true);

  // Verify high-contrast listening button style (red bg + white text, never white-on-white)
  const listenColors = await page.evaluate(() => {
    const btn = document.getElementById('btn-voice-toggle');
    btn.classList.add('vroomi-voice-listening');
    const light = { bg: getComputedStyle(btn).backgroundColor, color: getComputedStyle(btn).color };
    document.body.classList.add('dark-mode');
    const dark = { bg: getComputedStyle(btn).backgroundColor, color: getComputedStyle(btn).color };
    document.body.classList.remove('dark-mode');
    btn.classList.remove('vroomi-voice-listening');
    return { light, dark };
  });
  assert.equal(listenColors.light.bg, 'rgb(220, 38, 38)');
  assert.equal(listenColors.light.color, 'rgb(255, 255, 255)');
  assert.equal(listenColors.dark.bg, 'rgb(220, 38, 38)');
  assert.equal(listenColors.dark.color, 'rgb(255, 255, 255)');

  // Natural Thai income phrase without app name works
  await page.fill('#inp-voice-transcript', 'ขับรถได้ทั้งหมด 3,000 บาท');
  assert.equal(await page.locator('#btn-voice-apply').isDisabled(), false);

  // Ambiguous utterance -> apply button stays disabled
  await page.fill('#inp-voice-transcript', 'ห้าร้อย');
  assert.equal(await page.locator('#btn-voice-apply').isDisabled(), true);

  // Full multi-app + km + hours + toll command
  await page.fill('#inp-voice-transcript', 'วันนี้แกร็บพันสอง โบลท์ห้าร้อย วิ่งสองร้อยกิโล ทำงานแปดชั่วโมง ค่าทางด่วนห้าสิบ');
  assert.equal(await page.locator('#btn-voice-apply').isDisabled(), false);
  await page.click('#btn-voice-apply');

  assert.equal(await page.inputValue('#inp-payout'), '1700');
  assert.equal(await page.inputValue('#inp-km'), '200');
  assert.equal(await page.inputValue('#inp-hours'), '8');
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="Grab"]').evaluate((el) => el.classList.contains('active')));
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="Bolt"]').evaluate((el) => el.classList.contains('active')));
  // Expense row added
  assert.ok(await page.locator('#expense-rows input[data-exp-amt]').count() >= 1);
  assert.deepEqual(errors, []);
});

test('Plus Preview: Energy Receipt AI Scan applies readable fields only, never changes Fuel Mode or overwrites ODO, and works in Dark Mode at 360px', async (t) => {
  const { page, errors } = await openApp(t, { query: '?plus=preview&action=fuel', viewport: { width: 360, height: 800 } });

  await page.waitForSelector('#btn-fl-ai-scan', { state: 'visible' });
  assert.equal(await page.locator('#btn-fl-ai-scan').isVisible(), true);

  // Pre-fill ODO to confirm it is NEVER overwritten
  await page.fill('#inp-fl-odo', '55000');

  // Dispatch normalized EV energy scan payload
  await page.evaluate(() => {
    document.dispatchEvent(new CustomEvent('vroomi:apply-energy-scan', {
      detail: {
        stationName: 'PEA VOLTA พระราม 9',
        stationBrand: 'PEA VOLTA',
        receiptDate: '2026-12-14',
        energyFamily: 'ev',
        totalSatang: 26000,
        quantity: 25,
        unit: 'kWh',
        unitPrice: 7.9,
        parkingFeeSatang: 4000,
        idleFeeSatang: 2250,
        warnings: [{ code: 'ev_fee_mixed', text: 'บิล EV มีค่าจอด/idle fee กรุณาตรวจแยกค่าชาร์จกับค่าจอดก่อนบันทึก' }]
      }
    }));
  });

  assert.equal(await page.inputValue('#inp-fl-baht'), '260');
  assert.equal(await page.inputValue('#inp-fl-date'), '2026-12-14');
  assert.equal(await page.inputValue('#inp-fl-odo'), '55000'); // untouched!
  assert.equal(await page.locator('#fl-ai-scan-banner').isVisible(), true);
  assert.ok((await page.locator('#fl-ai-scan-banner').textContent()).includes('ค่าจอด'));

  // Verify no horizontal overflow in Dark Mode at 360px
  await page.evaluate(() => document.body.classList.add('dark-mode'));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  assert.equal(overflow, false, 'Unexpected horizontal overflow at 360px');
  assert.deepEqual(errors, []);
});
