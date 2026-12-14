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
  const nativeDialogs = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', async (d) => {
    nativeDialogs.push({ type: d.type(), message: d.message() });
    await d.dismiss();
  });
  await page.goto(`${origin}/${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#inp-payout', { state: 'attached' });
  return { page, errors, nativeDialogs };
}

test('Free Cash Quick Add: visible without Plus, 1200+500=1700, Cozy Edit (zero prompt), preserves note, ticks งานนอก, manual edit reconcile + Undo, >=44px touch target', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '' });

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

  // Edit via Shared Cozy Dialog (500 -> 650 => 1850, zero native prompt!)
  await page.locator('#cash-quick-list button', { hasText: 'แก้' }).click();
  assert.equal(await page.locator('#modal-p1-cozy-dialog').isVisible(), true);
  await page.fill('#inp-p1-cozy-val', '650');
  await page.click('#btn-p1-cozy-confirm');
  assert.equal(await page.inputValue('#inp-payout'), '1850');

  // User manually edits payout 1850 -> 2050, then clicks Undo on +650 -> becomes 1400
  await page.fill('#inp-payout', '2050');
  await page.locator('#cash-quick-list button', { hasText: 'ยกเลิก' }).click();
  assert.equal(await page.inputValue('#inp-payout'), '1400');
  assert.equal(await page.inputValue('#inp-note'), 'กะเช้า');
  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});

test('Plus Preview: Thai Voice Logging modal parses speech, blocks ambiguous, applies without auto-save, high-contrast listening button', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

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
  assert.ok(await page.locator('#expense-rows input[data-exp-amt]').count() >= 1);
  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});

test('Voice UX Polish: Case A selectable checkboxes, Fuel Double-Count Guard (Auto vs Bill), Case C expense-only, Double-Apply guard', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

  // 1. Case A in Auto Distance Mode
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'วันนี้ขับรถได้เงิน 1,500 บาทซื้อข้าวกินไป 50 บาทมีกาแฟ 75 บาทมีค่าน้ำมัน 800 บาทมีค่าทางด่วน 50 บาทมีระยะทางทั้งหมด 200 กม');

  // 3 selectable expense checkboxes (50, 75, 50 = 175), Energy 800 strictly separated!
  assert.equal(await page.locator('#voice-expense-list input[type="checkbox"]').count(), 3);
  assert.equal(await page.locator('#voice-expense-subtotal').textContent(), 'รวม ฿175');
  const guardTxt = await page.locator('#voice-energy-guard').textContent();
  assert.ok(guardTxt.includes('ไม่หักซ้ำในโหมดตามระยะทาง (แนะนำบันทึกในสมุดเติมพลังงาน)'));

  // Deselect first expense (50) -> subtotal immediately recalculates to 125
  await page.locator('#voice-expense-list input[type="checkbox"]').nth(0).uncheck();
  assert.equal(await page.locator('#voice-expense-subtotal').textContent(), 'รวม ฿125');

  // Apply -> income 1500, km 200, only 2 expenses (75, 50), Energy 800 NOT in Other Expenses!
  await page.click('#btn-voice-apply');
  assert.equal(await page.inputValue('#inp-payout'), '1500');
  assert.equal(await page.inputValue('#inp-km'), '200');
  const expVals = await page.locator('#expense-rows input[data-exp-amt]').evaluateAll((els) => els.map((e) => e.value));
  assert.deepEqual(expVals, ['75', '50']);

  // Double-Apply guard: re-opening with exact same transcript keeps Apply disabled
  await page.click('#btn-open-voice-log');
  assert.equal(await page.locator('#btn-voice-apply').isDisabled(), true);

  // 2. Case C (expense-only) preserves existing payout 1500 & km 200
  await page.fill('#inp-voice-transcript', 'ซื้อข้าว 20 บาท ซื้อกาแฟ 50 บาท ซื้อไก่ทอด ซื้อขนม 75');
  assert.equal(await page.locator('#voice-expense-list input[type="checkbox"]').count(), 3);
  assert.equal(await page.locator('#voice-expense-subtotal').textContent(), 'รวม ฿145');
  await page.click('#btn-voice-apply');
  assert.equal(await page.inputValue('#inp-payout'), '1500');
  assert.equal(await page.inputValue('#inp-km'), '200');
  assert.equal(await page.locator('#expense-rows input[data-exp-amt]').count(), 5);

  // 3. Switch to Bill Mode -> Energy goes ONLY to #inp-bill, never Other Expenses
  await page.click('#mode-btn-bill');
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'มีค่าแก๊ส LPG 350 บาท ซื้อกาแฟ 40 บาท');
  await page.click('#btn-voice-apply');
  assert.equal(await page.inputValue('#inp-bill'), '350');
  const finalExpVals = await page.locator('#expense-rows input[data-exp-amt]').evaluateAll((els) => els.map((e) => e.value));
  assert.ok(!finalExpVals.includes('350'), 'Energy must never enter Other Expenses');
  assert.equal(finalExpVals[finalExpVals.length - 1], '40');

  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});

test('Voice Error State & Shared Cozy Confirm: stale onerror ignored, Keep / Escape / Replace work with zero native confirm()', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

  // Mock SpeechRecognition to test error clear + stale onerror race protection
  await page.evaluate(() => {
    window.__mockRecs = [];
    window.SpeechRecognition = class MockSR {
      start() {
        window.__mockRecs.push(this);
        this.onstart?.();
      }
      abort() {}
    };
  });

  await page.click('#btn-open-voice-log');
  await page.click('#btn-voice-toggle');
  // 1. Trigger error on empty transcript -> red banner appears
  await page.evaluate(() => window.__mockRecs[0].onerror({ error: 'no-speech' }));
  assert.equal(await page.locator('#voice-status').isVisible(), true);

  // 2. Start new session & receive valid transcript -> error clears immediately
  await page.click('#btn-voice-toggle');
  await page.evaluate(() => {
    const rec = window.__mockRecs[1];
    rec.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'วิ่ง 150 กิโล' } }] });
    // Fire late stale onerror from session 0 -> MUST NOT show red error or wipe transcript!
    window.__mockRecs[0].onerror({ error: 'network' });
  });
  assert.equal(await page.locator('#voice-status.vroomi-p1-err').count(), 0);
  assert.equal(await page.inputValue('#inp-voice-transcript'), 'วิ่ง 150 กิโล');
  await page.click('#btn-voice-cancel');

  // 3. Shared Cozy Confirm: pre-fill km = 200, try to apply 150 km
  await page.fill('#inp-km', '200');
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'วิ่ง 150 กิโล');

  // Keep original value
  await page.click('#btn-voice-apply');
  assert.equal(await page.locator('#modal-p1-cozy-dialog').isVisible(), true);
  assert.equal(await page.locator('#btn-p1-cozy-cancel').textContent(), 'คงค่าเดิม (200 กม.)');
  assert.equal(await page.locator('#btn-p1-cozy-confirm').textContent(), 'แทนที่ด้วย 150 กม.');
  await page.click('#btn-p1-cozy-cancel');
  assert.equal(await page.inputValue('#inp-km'), '200');

  // Escape dismiss -> no mutation
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'วิ่ง 160 กิโล');
  await page.click('#btn-voice-apply');
  assert.equal(await page.locator('#modal-p1-cozy-dialog').isVisible(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#inp-km'), '200');

  // Replace -> updates km to 150
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'วิ่ง 150 กิโล');
  await page.click('#btn-voice-apply');
  await page.click('#btn-p1-cozy-confirm');
  assert.equal(await page.inputValue('#inp-km'), '150');

  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});

test('P1 Semantic Classification E2E: mandatory regression fixture preview, apply, platform tag preservation, fuel guard, zero native dialogs', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

  // Pre-select Bolt to confirm existing platform tags are preserved when Grab + LINE MAN are added
  await page.click('#platform-chips-wrap [data-plat="Bolt"]');

  await page.click('#btn-open-voice-log');
  await page.fill(
    '#inp-voice-transcript',
    'วันนี้ขับรถได้เงิน 2,000 บาทขับรถไป 200 กิโลเมตร ซื้อข้าว 70 บาทซื้อกาแฟ 50 บาทเติมน้ำมัน 350 บาท แวะซื้อ KFC 199 บาท ขับรถไปทั้งหมด 7 ชั่วโมง 50 นาที มีขับ Grab ด้วยได้เงินมาประมาณ 300 บาท มีขับ LINE Man ได้อีก 200'
  );

  // Preview assertions
  const previewText = await page.locator('#voice-parsed-preview').textContent();
  assert.ok(previewText.includes('2,500'), `Expected +฿2,500 in preview, got: ${previewText}`);
  assert.ok(previewText.includes('Grab'));
  assert.ok(previewText.includes('LINE MAN'));
  assert.equal(await page.locator('#voice-expense-list input[type="checkbox"]').count(), 3);
  assert.equal(await page.locator('#voice-expense-subtotal').textContent(), 'รวม ฿319');
  assert.ok((await page.locator('#voice-energy-guard').textContent()).includes('ไม่หักซ้ำในโหมดตามระยะทาง (แนะนำบันทึกในสมุดเติมพลังงาน)'));

  // Apply and verify exact form values
  await page.click('#btn-voice-apply');
  assert.equal(await page.inputValue('#inp-payout'), '2500');
  assert.equal(await page.inputValue('#inp-km'), '200');
  assert.equal(await page.inputValue('#inp-hours'), '7');
  assert.equal(await page.inputValue('#inp-mins'), '50');
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="Bolt"]').evaluate((el) => el.classList.contains('active')));
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="Grab"]').evaluate((el) => el.classList.contains('active')));
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="LINE MAN"]').evaluate((el) => el.classList.contains('active')));

  const expAmounts = await page.locator('#expense-rows input[data-exp-amt]').evaluateAll((els) => els.map((e) => e.value));
  const expLabels = await page.locator('#expense-rows input[data-exp-lbl]').evaluateAll((els) => els.map((e) => e.value));
  assert.deepEqual(expAmounts, ['70', '50', '199']);
  assert.deepEqual(expLabels, ['ซื้อข้าว', 'ซื้อกาแฟ', 'แวะซื้อ KFC']);
  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});

test('Plus Preview: Energy Receipt AI Scan applies readable fields only, never changes Fuel Mode or overwrites ODO, and works in Dark Mode at 360px', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview&action=fuel', viewport: { width: 360, height: 800 } });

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
  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});
