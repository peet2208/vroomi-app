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

test('UI-DARK-01 voice expenses retain light styling and readable labels and amounts under Eye Shield', async t => {
  const { page, errors } = await openApp(t, { query: '?plus=preview', viewport: { width: 360, height: 800 } });
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'วันนี้ขับรถได้เงิน 1,500 บาทซื้อข้าวกินไป 50 บาทมีกาแฟ 75 บาทมีค่าทางด่วน 50 บาท');
  const rows = page.locator('#modal-voice-log #voice-expense-list label');
  assert.equal(await rows.count(), 3);
  await rows.first().locator('input').uncheck();
  for (const [dark, shield] of [[false, true], [true, false], [true, true], [false, false]]) {
    await page.evaluate(([dark, shield]) => {
      document.body.classList.toggle('dark-mode', dark);
      document.body.classList.toggle('eye-shield-on', shield);
    }, [dark, shield]);
    await page.waitForFunction(active => Number(getComputedStyle(document.querySelector('#vroomi-night-shield')).opacity) === Number(active), dark && shield);
    const result = await rows.evaluateAll(labels => {
      const overlay = getComputedStyle(document.querySelector('#vroomi-night-shield'));
      const rgba = css => css.match(/[\d.]+/g).map(Number);
      const [r,g,b,alpha] = rgba(overlay.backgroundColor);
      const tint = [r,g,b];
      const strength = alpha * Number(overlay.opacity);
      const luminance = css => rgba(css).slice(0,3).reduce((sum,c,i) => {
        const x = (c + (tint[i] - c) * strength) / 255;
        return sum + [0.2126,0.7152,0.0722][i] * (x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
      }, 0);
      return labels.map(row => {
        const {backgroundColor, borderTopColor} = getComputedStyle(row);
        const textNodes = [row.querySelector('.truncate'), row.querySelector('.tabular')];
        const ratios = textNodes.map(el => (luminance(getComputedStyle(el).color)+0.05)/(luminance(backgroundColor)+0.05));
        return {backgroundColor, borderTopColor, ratios};
      });
    });
    for (const row of result) {
      if (!dark) {
        assert.equal(row.backgroundColor, 'rgba(255, 255, 255, 0.8)');
        assert.equal(row.borderTopColor, 'rgb(231, 222, 208)');
      } else {
        assert.equal(row.backgroundColor, 'rgb(30, 27, 24)');
        assert.equal(row.borderTopColor, 'rgb(60, 52, 43)');
        assert.ok(Math.min(...row.ratios) >= 7);
      }
    }
    if (dark) t.diagnostic('Minimum voice contrast (shield=' + shield + '): ' + Math.min(...result.flatMap(r => r.ratios)).toFixed(2));
  }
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

test('AI Scan Polish: hard-block guard (tamper-proof), 100% Thai fallback, mixed batch, modal reset & stale response guard', async (t) => {
  const pngBuf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
    'base64'
  );

  const mockResponseQueue = [];
  let pendingResolve = null;

  const owner = 'sub-test-driver';
  const { page, errors, nativeDialogs } = await openApp(t, {
    query: '?plus=preview',
    viewport: { width: 390, height: 844 },
    api: async (_req, url) => {
      if (url.pathname === '/api/me') {
        return {
          json: {
            configured: true,
            loggedIn: true,
            user: { id: owner, sub: owner, email: 'driver@example.com', name: 'Test Driver' },
            accountGeneration: 1
          }
        };
      }
      if (url.pathname === '/api/sync') {
        return { json: { ok: true, accountId: owner, owner, updatedAt: 100, payload: {} } };
      }
      if (url.pathname === '/api/ai-scan') {
        const next = mockResponseQueue.shift();
        if (next && next.delayUntilResolved) {
          await new Promise((r) => { pendingResolve = r; });
        }
        return {
          status: next?.status || 200,
          json: next?.body || { ok: true, items: [], succeededCount: 0, failedCount: 0 }
        };
      }
      return null;
    }
  });

  // Wait for /api/me auth state to hydrate
  await page.waitForTimeout(200);

  // 1. Open Income Scan modal -> verify progressive disclosure & disabled confirm
  await page.click('#btn-open-ai-scan');
  assert.equal(await page.locator('#modal-ai-scan').isVisible(), true);
  assert.equal(await page.locator('#btn-ai-scan-more').isVisible(), false, '+ สแกนเพิ่ม must be hidden before scan');
  assert.equal(await page.locator('#btn-ai-scan-apply').isDisabled(), true, 'Confirm button must be disabled before scan');

  // 2. Upload mixed batch: valid Grab + PromptPay (needs_review) + 6 blocked items
  mockResponseQueue.push({
    body: {
      ok: true,
      succeededCount: 8,
      failedCount: 0,
      items: [
        {
          ok: true, eligibility: 'eligible', canSelect: true, includeByDefault: true, selected: true,
          documentType: 'app_summary', documentTypeLabel: 'สรุปยอดแอป', platform: 'Grab',
          periodStart: '2026-12-14', amountSatang: 120000, amountLabel: 'รายได้สุทธิ',
          confidence: 'high', confidenceLabel: 'มั่นใจสูง', warnings: [], imageHash: 'h-grab'
        },
        {
          ok: true, eligibility: 'needs_review', canSelect: true, includeByDefault: false, selected: false,
          documentType: 'promptpay_slip', documentTypeLabel: 'สลิปโอนเงิน', platform: 'งานนอก',
          periodStart: '2026-12-14', amountSatang: 45000, amountLabel: 'รับโอนเงิน',
          confidence: 'medium', confidenceLabel: 'ควรตรวจสอบ',
          warnings: [{ code: 'pp', text: 'Simulated English warning should fallback' }], imageHash: 'h-pp'
        },
        {
          ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
          documentType: 'unrelated', documentTypeLabel: 'ภาพไม่เกี่ยวข้อง',
          amountSatang: 99900, confidence: 'low', confidenceLabel: 'ไม่ชัดเจน',
          blockedReason: 'ภาพนี้ไม่เกี่ยวข้องหรือไม่ใช่เอกสารรายรับ', warnings: [], imageHash: 'h-unrel'
        },
        {
          ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
          documentType: 'vroomi_summary', documentTypeLabel: 'ภาพไม่เกี่ยวข้อง',
          amountSatang: 150000, confidence: 'high', confidenceLabel: 'มั่นใจสูง',
          blockedReason: 'ภาพหน้าจอสรุปยอดของ Vroomi เอง ไม่สามารถนำเข้าเป็นรายได้ซ้ำได้',
          warnings: [{ code: 'model', text: 'Simulated or custom Vroomi summary screen detected.' }], imageHash: 'h-vroomi'
        },
        {
          ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
          documentType: 'withdrawal', documentTypeLabel: 'สลิปถอนเงิน',
          amountSatang: 300000, confidence: 'high', confidenceLabel: 'มั่นใจสูง',
          blockedReason: 'สลิปถอนเงินไม่ใช่รายได้ใหม่ ไม่สามารถนำเข้าได้', warnings: [], imageHash: 'h-wd'
        },
        {
          ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
          documentType: 'credit_topup', documentTypeLabel: 'สลิปเติมเครดิต',
          amountSatang: 50000, confidence: 'high', confidenceLabel: 'มั่นใจสูง',
          blockedReason: 'สลิปเติมเครดิตไม่ใช่รายได้ ไม่สามารถนำเข้าได้', warnings: [], imageHash: 'h-topup'
        },
        {
          ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
          documentType: 'outgoing_transfer', documentTypeLabel: 'สลิปโอนออก',
          amountSatang: 20000, confidence: 'high', confidenceLabel: 'มั่นใจสูง',
          blockedReason: 'สลิปโอนเงินออกไม่ใช่รายได้ ไม่สามารถนำเข้าได้', warnings: [], imageHash: 'h-out'
        },
        {
          ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
          documentType: 'energy_receipt', documentTypeLabel: 'บิลเติมพลังงาน',
          amountSatang: 80000, confidence: 'high', confidenceLabel: 'มั่นใจสูง',
          blockedReason: 'ภาพนี้เป็นบิลเติมพลังงาน กรุณาใช้สแกนในสมุดเติมพลังงานแทน', warnings: [], imageHash: 'h-energy'
        }
      ]
    }
  });

  await page.setInputFiles('#inp-ai-scan-files', { name: 'grab.png', mimeType: 'image/png', buffer: pngBuf });
  await page.waitForSelector('#ai-scan-results [data-eligibility="eligible"]');

  // Progressive disclosure: + สแกนเพิ่ม is now visible
  assert.equal(await page.locator('#btn-ai-scan-more').isVisible(), true, '+ สแกนเพิ่ม should appear after scan');
  assert.equal(await page.locator('#btn-ai-scan-apply').isDisabled(), false);

  // 100% Thai fallback: zero raw English warning strings leaked into DOM
  const resultsText = await page.locator('#ai-scan-results').textContent();
  assert.ok(!resultsText.includes('Simulated or custom Vroomi'), 'English warning leaked into DOM');
  assert.ok(!resultsText.includes('Simulated English warning'), 'English warning leaked into DOM');
  assert.ok(resultsText.includes('สรุปยอดแอป'));
  assert.ok(resultsText.includes('สลิปถอนเงิน'));
  assert.ok(resultsText.includes('สลิปเติมเครดิต'));
  assert.ok(resultsText.includes('สลิปโอนออก'));
  assert.ok(resultsText.includes('ไม่สามารถนำเข้าได้'));

  // All 6 blocked checkboxes MUST be disabled and unchecked
  const blockedCheckboxes = await page.locator('#ai-scan-results [data-eligibility="blocked"] input[type="checkbox"]').evaluateAll(
    (els) => els.map((e) => ({ disabled: e.disabled, checked: e.checked }))
  );
  assert.equal(blockedCheckboxes.length, 6);
  for (const cb of blockedCheckboxes) {
    assert.equal(cb.disabled, true);
    assert.equal(cb.checked, false);
  }

  // Tamper test: force-enable & check all blocked checkboxes in DOM -> total & apply MUST still exclude them!
  await page.evaluate(() => {
    document.querySelectorAll('#ai-scan-results [data-eligibility="blocked"] input[type="checkbox"]').forEach((cb) => {
      cb.disabled = false;
      cb.checked = true;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  assert.equal(await page.locator('#ai-scan-total-lbl').textContent(), '+฿1,200');

  // Apply -> ONLY valid Grab 1,200 is applied
  await page.click('#btn-ai-scan-apply');
  assert.equal(await page.inputValue('#inp-payout'), '1200');
  assert.ok(await page.locator('#platform-chips-wrap [data-plat="Grab"]').evaluate((e) => e.classList.contains('active')));

  // 3. Stale response & modal reset guard: start slow scan, close & reopen modal -> stale response must be ignored
  mockResponseQueue.push({
    delayUntilResolved: true,
    body: {
      ok: true, succeededCount: 1, failedCount: 0,
      items: [{
        ok: true, eligibility: 'eligible', canSelect: true, includeByDefault: true, selected: true,
        documentType: 'app_summary', platform: 'Bolt', periodStart: '2026-12-14',
        amountSatang: 999900, confidence: 'high', warnings: [], imageHash: 'h-stale'
      }]
    }
  });
  await page.click('#btn-open-ai-scan');
  await page.setInputFiles('#inp-ai-scan-files', { name: 'slow.png', mimeType: 'image/png', buffer: pngBuf });
  await page.waitForTimeout(100);
  // Close modal while request is in-flight, then reopen cleanly
  await page.click('#btn-ai-scan-cancel');
  await page.click('#btn-open-ai-scan');
  if (pendingResolve) pendingResolve();
  await page.waitForTimeout(150);
  // Modal must still be empty (stale Bolt 9,999 ignored) and main form payout untouched (still 1200)
  assert.equal(await page.locator('#ai-scan-results > *').count(), 0);
  assert.equal(await page.inputValue('#inp-payout'), '1200');

  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});

test('AI Scan Breathable Modal Layout: Camera vs Gallery, 390px 1-line buttons, Energy wrong-mode block & 320/360/390/430px + enlarged text', async (t) => {
  const pngBuf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
    'base64'
  );
  const owner = 'sub-test-driver';
  const authApi = async (_req, url) => {
    if (url.pathname === '/api/me') {
      return {
        json: {
          configured: true, loggedIn: true,
          user: { id: owner, sub: owner, email: 'driver@example.com', name: 'Test Driver' },
          accountGeneration: 1
        }
      };
    }
    if (url.pathname === '/api/sync') {
      return { json: { ok: true, accountId: owner, owner, updatedAt: 100, payload: {} } };
    }
    if (url.pathname === '/api/ai-scan') {
      return {
        json: {
          ok: true, succeededCount: 1, failedCount: 0,
          items: [{
            ok: true, eligibility: 'blocked', canSelect: false, includeByDefault: false, selected: false,
            documentType: 'app_summary', documentTypeLabel: 'สรุปยอดแอป', confidence: 'high', confidenceLabel: 'มั่นใจสูง',
            blockedReason: 'ภาพนี้ไม่ใช่บิลเติมพลังงาน ไม่สามารถนำเข้าสมุดเติมพลังงานได้', warnings: []
          }]
        }
      };
    }
    return null;
  };

  // Part A: Income mode at 390px
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 }, api: authApi });

  // Separate Camera vs Gallery inputs
  const inputAttrs = await page.evaluate(() => {
    const cam = document.getElementById('inp-ai-scan-camera');
    const gal = document.getElementById('inp-ai-scan-files');
    return {
      camCapture: cam?.getAttribute('capture'),
      camMultiple: cam?.hasAttribute('multiple'),
      galCapture: gal?.getAttribute('capture'),
      galMultiple: gal?.hasAttribute('multiple')
    };
  });
  assert.equal(inputAttrs.camCapture, 'environment');
  assert.equal(inputAttrs.camMultiple, false);
  assert.equal(inputAttrs.galCapture, null);
  assert.equal(inputAttrs.galMultiple, true);

  await page.click('#btn-open-ai-scan');
  const incomeBtnBox = await page.locator('#btn-ai-scan-pick').boundingBox();
  assert.ok(incomeBtnBox.height >= 44 && incomeBtnBox.height <= 56, `Income pick button height=${incomeBtnBox.height}`);
  assert.ok(incomeBtnBox.width >= 300, `Income pick button should be full width, got ${incomeBtnBox.width}`);
  assert.equal(await page.locator('#ai-scan-energy-actions').isVisible(), false);
  assert.equal(await page.locator('#btn-ai-scan-more').isVisible(), false);
  assert.equal(await page.locator('#btn-ai-scan-apply').isDisabled(), true);
  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);

  // Part B: Energy mode at 390px + wrong-mode block + responsive 320/360/390/430 + enlarged text
  const { page: ePage, errors: eErrors, nativeDialogs: eDialogs } = await openApp(t, {
    query: '?plus=preview&action=fuel', viewport: { width: 390, height: 844 }, api: authApi
  });
  await ePage.waitForTimeout(150);
  await ePage.waitForSelector('#btn-fl-ai-scan', { state: 'visible' });
  await ePage.click('#btn-fl-ai-scan');
  assert.equal(await ePage.locator('#ai-scan-energy-actions').isVisible(), true);
  assert.equal(await ePage.locator('#ai-scan-income-actions').isVisible(), false);
  assert.equal(await ePage.locator('#btn-ai-scan-more').isVisible(), false);
  assert.equal(await ePage.locator('#btn-ai-scan-apply').isDisabled(), true);

  const camBox = await ePage.locator('#btn-ai-scan-camera').boundingBox();
  const galBox = await ePage.locator('#btn-ai-scan-gallery-energy').boundingBox();
  assert.ok(camBox.height >= 44 && camBox.height <= 56, `Camera button height=${camBox.height}`);
  assert.ok(galBox.height >= 44 && galBox.height <= 56, `Gallery button height=${galBox.height}`);
  assert.ok(Math.abs(camBox.y - galBox.y) < 4, `Energy buttons must be on same row: ${camBox.y} vs ${galBox.y}`);
  assert.ok(Math.abs(camBox.width - galBox.width) <= 4, `Energy buttons must be 50/50: ${camBox.width} vs ${galBox.width}`);

  // Wrong-mode scan in Energy mode: app_summary must be blocked & apply button stays disabled
  await ePage.setInputFiles('#inp-ai-scan-camera', { name: 'grab_summary.png', mimeType: 'image/png', buffer: pngBuf });
  await ePage.waitForSelector('#ai-scan-results [data-eligibility="blocked"]');
  assert.equal(await ePage.locator('#btn-ai-scan-apply').isDisabled(), true, 'Confirm button must stay disabled when only blocked items exist');

  // Responsive overflow check across 320, 360, 390, 430 + enlarged text (vroomi-font-lg)
  for (const width of [320, 360, 390, 430]) {
    await ePage.setViewportSize({ width, height: 844 });
    for (const enlarged of [false, true]) {
      await ePage.evaluate((lg) => {
        document.body.classList.toggle('vroomi-font-lg', lg);
        return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, enlarged);
      const ov = await ePage.evaluate(() => {
        const sheet = document.querySelector('#modal-ai-scan .vroomi-p1-modal-sheet');
        return {
          docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
          sheetOverflow: sheet ? sheet.scrollWidth > sheet.clientWidth + 2 : false,
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth
        };
      });
      assert.equal(ov.docOverflow, false, `Doc overflow at width=${width}, enlarged=${enlarged} (sw=${ov.sw}, cw=${ov.cw})`);
      assert.equal(ov.sheetOverflow, false, `Modal sheet overflow at width=${width}, enlarged=${enlarged}`);
    }
  }

  assert.deepEqual(eDialogs, []);
  assert.deepEqual(eErrors, []);
});

test('V3.0 Final UX Polish: Plus Visual Identity vs Free isolation, compact fuel hint disclosure, timer idle label, Daily Log Save & 320/360/390/430px', async (t) => {
  // 1. Free mode: zero Plus visuals, Cash Quick Add free & outside Plus bar, unfolded core inputs, compact fuel hint, timer idle label, Daily Log Save
  const { page: freePage, errors: freeErrors, nativeDialogs: freeDialogs } = await openApp(t, { query: '', viewport: { width: 390, height: 844 } });

  assert.equal(await freePage.locator('#vroomi-plus-header-badge').isVisible(), false, 'Free users must NOT see Plus badge');
  assert.equal(await freePage.evaluate(() => document.body.classList.contains('vroomi-plus-active')), false);
  assert.equal(await freePage.locator('#plus-assist-bar').isVisible(), false);
  assert.equal(await freePage.locator('#btn-cash-quick-toggle').isVisible(), true);
  assert.equal(await freePage.evaluate(() => document.getElementById('plus-assist-bar').contains(document.getElementById('btn-cash-quick-toggle'))), false, 'Cash Quick Add must remain outside Plus assist bar');

  // Core inputs unfolded & ready immediately
  assert.equal(await freePage.locator('#inp-payout').isVisible(), true);
  assert.equal(await freePage.locator('#inp-km').isVisible(), true);

  // Timer idle label uses monochrome SVG play icon + เริ่มจับเวลา
  assert.equal((await freePage.locator('#btn-timer-start').textContent()).trim(), 'เริ่มจับเวลา');

  // Compact fuel-mode-warning native <details> disclosure
  await freePage.fill('#inp-payout', '1350');
  await freePage.fill('#inp-km', '120');
  const warnDetails = freePage.locator('details#fuel-mode-warning');
  assert.equal(await warnDetails.isVisible(), true);
  assert.equal(await warnDetails.evaluate((el) => el.open), false, 'Fuel warning explanation must be collapsed by default');
  const sumBox = await warnDetails.locator('summary').boundingBox();
  assert.ok(sumBox && sumBox.height >= 44, `Fuel warning summary touch target must be >=44px, got ${sumBox?.height}`);
  assert.ok((await warnDetails.locator('summary').textContent()).includes('เลือกวิธีที่ถนัดไว้ใช้ประจำ จะได้ไม่เผลอนับค่าน้ำมันซ้ำ'));

  // Toggle open & close -> does NOT change Fuel Mode, inputs, or submit form
  await warnDetails.locator('summary').click();
  assert.equal(await warnDetails.evaluate((el) => el.open), true);
  assert.ok((await warnDetails.locator('.vroomi-fuel-hint-body').textContent()).includes('จะได้ไม่เผลอนับค่าน้ำมันซ้ำกัน'));
  assert.equal(await freePage.inputValue('#inp-payout'), '1350');
  assert.equal(await freePage.inputValue('#inp-km'), '120');
  assert.ok(await freePage.locator('#mode-btn-auto').evaluate((el) => el.classList.contains('active')));
  await warnDetails.locator('summary').click();
  assert.equal(await warnDetails.evaluate((el) => el.open), false);

  // Timer state machine still works intact (start -> pause -> stop)
  await freePage.click('#btn-timer-start');
  assert.equal(await freePage.locator('#timer-active-row').isVisible(), true);
  await freePage.click('#btn-timer-pause');
  await freePage.click('#btn-timer-stop');
  assert.equal(await freePage.locator('#btn-timer-start').isVisible(), true);

  // Daily Log Save regression
  await freePage.click('#btn-save-today');
  await freePage.waitForTimeout(150);
  const savedCount = await freePage.evaluate(() => {
    const raw = localStorage.getItem('vroomi_logs_v1');
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.length : 0;
  });
  assert.equal(savedCount, 1, 'Daily log save should persist 1 shift');
  assert.deepEqual(freeDialogs, []);
  assert.deepEqual(freeErrors, []);

  // 2. Plus Preview mode: Cozy Premium Identity (✦ PLUS ทดลอง, Hero gold highlight, ✦ ผู้ช่วย Plus frame) + responsive Light/Dark/Eye Shield/enlarged text
  const { page: plusPage, errors: plusErrors, nativeDialogs: plusDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

  assert.equal(await plusPage.locator('#vroomi-plus-header-badge').isVisible(), true);
  assert.equal((await plusPage.locator('#vroomi-plus-header-badge').textContent()).trim(), 'PLUS ทดลอง');
  assert.equal(await plusPage.evaluate(() => document.body.classList.contains('vroomi-plus-active')), true);
  assert.equal(await plusPage.locator('#plus-assist-bar').isVisible(), true);
  assert.ok((await plusPage.locator('#plus-assist-bar .vroomi-plus-assist-hdr').textContent()).includes('ผู้ช่วย Plus'));
  assert.equal(await plusPage.evaluate(() => document.getElementById('plus-assist-bar').contains(document.getElementById('btn-cash-quick-toggle'))), false);

  await plusPage.evaluate(() => {
    document.body.classList.remove('dark-mode', 'eye-shield-on');
  });
  const heroBorderLight = await plusPage.locator('#hero-mascot-card').evaluate((el) => getComputedStyle(el).borderTopColor);
  assert.equal(heroBorderLight, 'rgb(199, 167, 97)', `Expected Muted Gold #C7A761 border on Hero card (Light), got ${heroBorderLight}`);
  await plusPage.evaluate(() => {
    document.body.classList.add('dark-mode', 'eye-shield-on');
  });
  const heroBorderDark = await plusPage.locator('#hero-mascot-card').evaluate((el) => getComputedStyle(el).borderTopColor);
  assert.equal(heroBorderDark, 'rgba(199, 167, 97, 0.62)', `Expected Muted Gold border on Hero card (Dark/Eye Shield), got ${heroBorderDark}`);

  // Responsive zero-overflow check across 320, 360, 390, 430 × (Light, Dark+Eye Shield) × (normal, enlarged font)
  for (const width of [320, 360, 390, 430]) {
    await plusPage.setViewportSize({ width, height: 844 });
    for (const dark of [false, true]) {
      for (const enlarged of [false, true]) {
        await plusPage.evaluate(({ d, lg }) => {
          document.body.classList.toggle('dark-mode', d);
          document.body.classList.toggle('eye-shield-on', d);
          document.documentElement.classList.toggle('vroomi-font-lg', lg);
          document.body.classList.toggle('vroomi-font-lg', lg);
        }, { d: dark, lg: enlarged });
        const overflow = await plusPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
        assert.equal(overflow, false, `Horizontal overflow at width=${width}, dark=${dark}, enlarged=${enlarged}`);
      }
    }
  }
  assert.deepEqual(plusDialogs, []);
  assert.deepEqual(plusErrors, []);
});

test('P1 Cloud Sync Bugfix: stale remote dailyFixed/dailyTax never overwrite newer local shift after delete+save, and deleted-only days stay cleared', async (t) => {
  const owner = 'sub-sync-fix';
  const scopePrefix = `vroomi_trust_scope_v1:account:${owner}:`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  t.after(() => context.close());

  await context.addInitScript(({ ownerSub, prefix }) => {
    localStorage.setItem('vroomi_trust_active_v1', `account:${ownerSub}`);
    localStorage.setItem(prefix + 'vroomi_logs_v1', JSON.stringify([
      { id: 200, updatedAt: 2000, isoDate: '2026-12-14', payout: 1500, km: 100, energyCost: 200, net: 745, cashFlow: 745, platform: 'Grab', mode: 'auto' }
    ]));
    localStorage.setItem(prefix + 'vroomi_meta_v1', JSON.stringify({
      deletedIds: { '100': 1500, '101': 1600 },
      restoredIds: {}
    }));
    localStorage.setItem(prefix + 'vroomi_daily_fixed_v1', JSON.stringify({ '2026-12-14': 500 }));
    localStorage.setItem(prefix + 'vroomi_daily_tax_v1', JSON.stringify({ '2026-12-14': 55 }));
  }, { ownerSub: owner, prefix: scopePrefix });

  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/me') {
      return route.fulfill({
        json: { configured: true, loggedIn: true, user: { id: owner, sub: owner, email: 'sync@example.invalid' } }
      });
    }
    if (url.pathname === '/api/sync') {
      if (route.request().method() === 'GET') {
        return route.fulfill({
          json: {
            ok: true,
            accountId: owner,
            owner,
            updatedAt: 101,
            payload: {
              logs: [
                { id: 100, updatedAt: 1000, isoDate: '2026-12-14', payout: 1000, km: 80, energyCost: 150, net: 417, cashFlow: 417, platform: 'Grab', mode: 'auto' },
                { id: 101, updatedAt: 1100, isoDate: '2026-12-13', payout: 900, km: 70, energyCost: 140, net: 327, cashFlow: 327, platform: 'Bolt', mode: 'auto' }
              ],
              dailyFixed: { '2026-12-14': 400, '2026-12-13': 400 },
              dailyTax: { '2026-12-14': 33, '2026-12-13': 33 },
              deletedIds: {},
              restoredIds: {}
            }
          }
        });
      }
      const body = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true, owner, updatedAt: 102, payload: body.payload, conflicts: [] } });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, json: { ok: false } });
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
  await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#inp-payout');
  await page.waitForTimeout(350);

  const synced = await page.evaluate((prefix) => ({
    fixed: JSON.parse(localStorage.getItem(prefix + 'vroomi_daily_fixed_v1') || '{}'),
    tax: JSON.parse(localStorage.getItem(prefix + 'vroomi_daily_tax_v1') || '{}'),
    logs: JSON.parse(localStorage.getItem(prefix + 'vroomi_logs_v1') || '[]')
  }), scopePrefix);

  assert.equal(synced.fixed['2026-12-14'], 500, 'dailyFixed must keep new local 500 and NOT bounce back to stale remote 400');
  assert.equal(synced.tax['2026-12-14'], 55, 'dailyTax must keep new local 55 and NOT bounce back to stale remote 33');
  assert.equal(Object.prototype.hasOwnProperty.call(synced.fixed, '2026-12-13'), false, 'Deleted-only day must not resurrect dailyFixed');
  assert.equal(Object.prototype.hasOwnProperty.call(synced.tax, '2026-12-13'), false, 'Deleted-only day must not resurrect dailyTax');
  assert.deepEqual(synced.logs.map((r) => r.id), [200]);
  assert.deepEqual(errors, []);
});

test('Surgical UI Polish (UI-1..UI-5): wear presets & hint, Cozy Coach pills & folded tax note, Cozy PDF chips & steppers, Smart Pocket guidance & Life Goal copy', async (t) => {
  const { page, errors, nativeDialogs } = await openApp(t, { query: '?plus=preview', viewport: { width: 390, height: 844 } });

  // UI-1: Car settings depreciation unit, presets & dynamic 100 km hint
  await page.click('#btn-open-vehicle');
  await page.check('#cfg-wear');
  assert.equal(await page.locator('#cfg-wear-wrap').isVisible(), true);
  assert.ok((await page.locator('#cfg-wear-wrap').textContent()).includes('บ./กม.'));
  await page.click('.cfg-wear-preset[data-wear-preset="0.5"]');
  assert.equal(await page.inputValue('#cfg-wear-rate'), '0.5');
  assert.ok((await page.locator('#cfg-wear-hint').textContent()).includes('฿50'));
  await page.click('.cfg-wear-preset[data-wear-preset="1.5"]');
  assert.equal(await page.inputValue('#cfg-wear-rate'), '1.5');
  assert.ok((await page.locator('#cfg-wear-hint').textContent()).includes('฿150'));
  await page.click('#btn-close-vehicle');

  // Switch to History tab for UI-2, UI-3, UI-4, UI-5
  await page.click('#tab-btn-history');

  // UI-5: Life Goal Planner copy updated (no "กระปุกที่ 3")
  const lifeText = await page.locator('#life-goal').textContent();
  assert.ok(lifeText.includes('รวมถึงเป้ากำไรในหน้าแบ่งเงินหลังเลิกงาน'));
  assert.ok(!lifeText.includes('กระปุกที่ 3'));

  // UI-4: Smart Pocket clear jar-first guidance when no daily plan left
  await page.locator('#smart-pocket > summary').click();
  await page.waitForFunction(() => (document.getElementById('pocket-hint')?.textContent || '').trim().length > 0);
  assert.equal((await page.locator('#pocket-hint').textContent()).trim(), 'แตะเลือกกระปุกด้านบนก่อนใส่ยอดเก็บเพิ่ม/ถอน');
  assert.equal(await page.locator('#pocket-add').getAttribute('data-need-jar'), 'true');
  assert.equal((await page.locator('#pocket-add').textContent()).trim(), 'แตะเลือกกระปุกด้านบนก่อน');
  await page.click('#pocket-card-wear');
  assert.equal(await page.locator('#pocket-add').getAttribute('data-need-jar'), 'false');
  assert.equal((await page.locator('#pocket-add').textContent()).trim(), '+ ฉันแยกเงินจริงไว้แล้ว');

  // UI-2: Coach modal Cozy Pills + folded tax disclaimer
  await page.click('#plus-coach-open');
  await page.locator('#plus-coach .plus-tax-box > summary').click();
  assert.equal(await page.locator('#plus-tax-note-body').isVisible(), false, 'Long tax note must be collapsed by default');
  await page.click('#plus-tax-rate-pills [data-tax-rate="50"]');
  assert.equal(await page.inputValue('#plus-tax-rate'), '50');
  assert.equal(await page.locator('#plus-tax-rate-pills [data-tax-rate="50"]').getAttribute('aria-pressed'), 'true');
  await page.locator('#plus-coach form[method="dialog"] button').click();

  // UI-3: PDF Print modal Cozy Chips & < เดือน พ.ศ. > / < พ.ศ. > Steppers
  await page.click('#plus-print-open');
  const beforeMonth = await page.inputValue('#plus-print-month');
  await page.click('#plus-print-month-prev');
  const afterMonth = await page.inputValue('#plus-print-month');
  assert.notEqual(afterMonth, beforeMonth, 'Month stepper prev must change selected month');
  await page.click('#plus-print-period-chips [data-print-period="year"]');
  assert.equal(await page.inputValue('#plus-print-period'), 'year');
  assert.equal(await page.locator('#plus-print-year-wrap').isVisible(), true);
  assert.equal(await page.locator('#plus-print-month-wrap').isVisible(), false);
  const beforeYear = await page.inputValue('#plus-print-year');
  await page.click('#plus-print-year-prev');
  assert.equal(Number(await page.inputValue('#plus-print-year')), Number(beforeYear) - 1);
  await page.locator('#plus-print-dialog form[method="dialog"] button').click();

  // Cozy WebP icons on Today view (#btn-open-ai-scan, #btn-open-voice-log, #btn-cash-quick-toggle, #btn-today-fuel)
  await page.click('#tab-btn-today');
  const assertImgLoaded = async (p, selector, expectedPx) => {
    const info = await p.locator(selector).evaluate((img) => {
      const r = img.getBoundingClientRect();
      const cs = getComputedStyle(img);
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        alt: img.getAttribute('alt'),
        ariaHidden: img.getAttribute('aria-hidden'),
        csW: parseFloat(cs.width),
        csH: parseFloat(cs.height),
        w: r.width,
        h: r.height
      };
    });
    assert.equal(info.complete, true, `${selector} should finish loading`);
    assert.ok(info.naturalWidth > 0, `${selector} should have naturalWidth > 0, got ${info.naturalWidth}`);
    assert.equal(info.alt, '');
    assert.equal(info.ariaHidden, 'true');
    if (expectedPx) {
      assert.equal(info.csW, expectedPx, `${selector} CSS width expected ${expectedPx}px, got ${info.csW}px`);
      assert.equal(info.csH, expectedPx, `${selector} CSS height expected ${expectedPx}px, got ${info.csH}px`);
    }
  };
  await assertImgLoaded(page, '#btn-open-ai-scan img[src="/icons/icon-camera.webp"]', 40);
  await assertImgLoaded(page, '#btn-open-voice-log img[src="/icons/icon-mic.webp"]', 40);
  await assertImgLoaded(page, '#btn-cash-quick-toggle img[src="/icons/icon-cash.webp"]', 30);
  await assertImgLoaded(page, '#btn-today-fuel img[src="/icons/icon-fuel.webp"]', 28);

  // RC6: Compact centered fuel pill (not full-width 358px, min-width >= 176px, height >= 44px)
  const fuelBox = await page.locator('#btn-today-fuel').boundingBox();
  assert.ok(fuelBox.width >= 176 && fuelBox.width < 280, `Expected compact fuel pill width [176..279], got ${fuelBox.width}`);
  assert.ok(fuelBox.height >= 44, `Expected fuel pill height >= 44px, got ${fuelBox.height}`);

  // RC6: Plus Satin Glossy Sheen on #plus-assist-bar buttons (inset top highlight + 2.5px bottom border)
  const satin = await page.locator('#btn-open-ai-scan').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundImage, shadow: cs.boxShadow, borderBottom: cs.borderBottomWidth };
  });
  assert.ok(satin.bg.includes('linear-gradient'), `Expected satin gradient on Plus button, got ${satin.bg}`);
  assert.ok(satin.shadow.includes('inset'), `Expected inset sheen on Plus button, got ${satin.shadow}`);

  // Cozy WebP icons on 4 Tools Hub cards (60px at 390px)
  await page.click('#tab-btn-tools');
  await assertImgLoaded(page, '#driver-hotspots-open img[src="/icons/icon-hotspot.webp"]', 60);
  await assertImgLoaded(page, '#driver-fare-open img[src="/icons/icon-calc.webp"]', 60);
  await assertImgLoaded(page, '#driver-ev-open img[src="/icons/icon-ev.webp"]', 60);
  await assertImgLoaded(page, '#driver-vehicle-open img[src="/icons/icon-carcare.webp"]', 60);

  // Responsive <=359px icon scaling check at 320px + zero horizontal overflow
  await page.setViewportSize({ width: 320, height: 844 });
  await assertImgLoaded(page, '#driver-hotspots-open img[src="/icons/icon-hotspot.webp"]', 48);
  await page.click('#tab-btn-today');
  await assertImgLoaded(page, '#btn-open-ai-scan img[src="/icons/icon-camera.webp"]', 32);
  await assertImgLoaded(page, '#btn-cash-quick-toggle img[src="/icons/icon-cash.webp"]', 26);
  await assertImgLoaded(page, '#btn-today-fuel img[src="/icons/icon-fuel.webp"]', 24);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2), false, 'Zero overflow at 320px');
  await page.setViewportSize({ width: 390, height: 844 });

  // Plus mode: clicking #btn-today-fuel must NOT focus #inp-fl-baht (keeps mobile keyboard down for AI Scan button)
  await page.click('#btn-today-fuel');
  await page.waitForSelector('#btn-fl-ai-scan', { state: 'visible' });
  await assertImgLoaded(page, '#btn-fl-ai-scan img[src="/icons/icon-camera.webp"]', 28);
  assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'inp-fl-baht', 'Plus mode must NOT auto-focus #inp-fl-baht');

  // Free mode: clicking #btn-today-fuel MUST still focus #inp-fl-baht as before
  const { page: freeFuelPage, errors: freeFuelErrs } = await openApp(t, { query: '', viewport: { width: 390, height: 844 } });
  await freeFuelPage.click('#btn-today-fuel');
  assert.equal(await freeFuelPage.evaluate(() => document.activeElement?.id), 'inp-fl-baht', 'Free mode must keep auto-focusing #inp-fl-baht');
  assert.deepEqual(freeFuelErrs, []);

  assert.deepEqual(nativeDialogs, []);
  assert.deepEqual(errors, []);
});





test('Voice and scan add to one tip field, preserve distance and never count included amounts twice', async t => {
  const { page, errors } = await openApp(t, {
    query: '?plus=preview', viewport: { width: 320, height: 740 },
    api: async (_, url) => {
      if (url.pathname === '/api/me') return { json: { configured: true, loggedIn: true, user: { id: 'driver', sub: 'driver', name: 'Test' } } };
      if (url.pathname === '/api/ai-scan') return { json: { ok: true, succeededCount: 1, failedCount: 0, items: [{
        ok: true, eligibility: 'eligible', canSelect: true, includeByDefault: true, selected: true,
        documentType: 'app_summary', platform: 'Bolt', amountSatang: 100000, deductionsSatang: 12000,
        tipSatang: 5000, campaignSatang: 20000, tipIncluded: true, campaignIncluded: false
      }] } };
    }
  });
  page.setDefaultTimeout(5000);
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'Grab 900 ทิป 50 โบนัส 100 วิ่ง 85 โล กินน้ำมัน 14.5 กม.ต่อลิตร');
  await page.click('#btn-voice-apply');
  assert.equal(await page.inputValue('#inp-payout'), '900');
  assert.equal(await page.inputValue('#inp-tip'), '150');
  assert.equal(await page.inputValue('#inp-km'), '85');
  assert.equal(await page.inputValue('#inp-eff-override'), '14.5');
  await page.click('#btn-open-ai-scan');
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=', 'base64');
  await page.setInputFiles('#inp-ai-scan-files', { name: 'summary.png', mimeType: 'image/png', buffer });
  await page.getByLabel('แยกทิป/แคมเปญลงช่องทิป (ไม่นับซ้ำ)').check();
  assert.match(await page.innerText('#ai-scan-results'), /รายการหักเงินรวม ฿120/);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    assert.ok(await page.locator('#modal-ai-scan .vroomi-p1-modal-sheet').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await page.click('#btn-ai-scan-apply');
  assert.equal(await page.inputValue('#inp-payout'), '1850');
  assert.equal(await page.inputValue('#inp-tip'), '400');
  await page.click('#btn-save-today');
  await page.waitForFunction(() => Object.keys(localStorage).some(key => key.endsWith('vroomi_logs_v1') &&
    JSON.parse(localStorage.getItem(key))?.some(row => row.payout === 1850 && row.tip === 400)));
  assert.equal(await page.inputValue('#inp-eff-override'), '');
  assert.deepEqual(errors, []);
});

test('Mobile voice keeps InDrive payout separate and respects the vehicle efficiency unit', async t => {
  const { page, errors } = await openApp(t, {query:'?plus=preview',viewport:{width:360,height:800}});
  page.setDefaultTimeout(6000);
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript','กินไฟ 6.5 โลต่อหน่วย');
  assert.equal(await page.isDisabled('#btn-voice-apply'),true);
  await page.evaluate(() => localStorage.setItem('vroomi_cfg_v1',JSON.stringify({fuelId:'ev_dc',eff:6,price:7})));
  await page.reload();
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript','15 โลลิตร');
  assert.equal(await page.isDisabled('#btn-voice-apply'),true);
  await page.fill('#inp-voice-transcript','InDrive 300 ทริป 200 ติ๊บ 50 incentive 20 in 20 อิน 100 วิ่ง 87 โล กินไฟ 6.5 โลต่อหน่วย');
  assert.match(await page.innerText('#modal-voice-log'),/6\.5 กม\.\/หน่วย/);
  await page.click('#btn-voice-apply');
  for (const [key,value] of [['payout','300'],['tip','390'],['km','87'],['eff-override','6.5']]) {
    assert.equal(await page.inputValue('#inp-'+key),value,key);
  }
  await page.click('#btn-save-today');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('vroomi_logs_v1') || '[]').some(r =>
    r.payout === 300 && r.tip === 390 && Number(r.effOverride) === 6.5));
  assert.equal(await page.inputValue('#inp-eff-override'),'');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vroomi_cfg_v1')).eff),6);
  assert.deepEqual(errors,[]);
});

test('SSA-34–36: Smart Shift preserves voice, scan, campaign, efficiency and tip', async t => {
  const { page, errors } = await openApp(t, {
    query: '?plus=preview', viewport: { width: 320, height: 740 },
    api: async (_, url) => {
      if (url.pathname === '/api/me') return { json: { configured: true, loggedIn: true, user: { id: 'driver', sub: 'driver', name: 'Test' } } };
      if (url.pathname === '/api/ai-scan') return { json: { ok: true, succeededCount: 1, failedCount: 0, items: [{
        ok: true, eligibility: 'eligible', canSelect: true, includeByDefault: true, selected: true,
        documentType: 'app_summary', platform: 'Bolt', amountSatang: 100000, deductionsSatang: 12000,
        tipSatang: 5000, campaignSatang: 20000, tipIncluded: true, campaignIncluded: false
      }] } };
    }
  });
  page.setDefaultTimeout(5000);
  await page.click('#smart-action');
  await page.fill('#ss-input','50000');
  await page.click('#ss-primary');
  await page.click('#btn-open-voice-log');
  await page.fill('#inp-voice-transcript', 'Grab 900 ทิป 50 โบนัส 100 วิ่ง 85 โล กินน้ำมัน 14.5 กม.ต่อลิตร');
  await page.click('#btn-voice-apply');
  assert.equal(await page.inputValue('#inp-payout'), '900');
  assert.equal(await page.inputValue('#inp-tip'), '150');
  assert.equal(await page.inputValue('#inp-km'), '85');
  assert.equal(await page.inputValue('#inp-eff-override'), '14.5');
  await page.click('#btn-open-ai-scan');
  const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=', 'base64');
  await page.setInputFiles('#inp-ai-scan-files', { name: 'summary.png', mimeType: 'image/png', buffer });
  await page.getByLabel('แยกทิป/แคมเปญลงช่องทิป (ไม่นับซ้ำ)').check();
  assert.match(await page.innerText('#ai-scan-results'), /รายการหักเงินรวม ฿120/);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    assert.ok(await page.locator('#modal-ai-scan .vroomi-p1-modal-sheet').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await page.click('#btn-ai-scan-apply');
  assert.equal(await page.inputValue('#inp-payout'), '1850');
  assert.equal(await page.inputValue('#inp-tip'), '400');
  await page.click('#smart-action');
  await page.fill('#ss-input','50250');
  await page.click('#ss-primary');
  await page.waitForSelector('#smart-sheet',{state:'hidden'});
  assert.equal(await page.inputValue('#inp-payout'), '1850');
  assert.equal(await page.inputValue('#inp-tip'), '400');
  assert.equal(await page.inputValue('#inp-eff-override'), '14.5');
  assert.equal(await page.inputValue('#inp-km'), '250');
  await page.click('#btn-save-today');
  await page.waitForFunction(() => Object.keys(localStorage).some(key => key.endsWith('vroomi_logs_v1') &&
    JSON.parse(localStorage.getItem(key))?.some(row => row.payout === 1850 && row.tip === 400)));
  assert.equal(await page.inputValue('#inp-eff-override'), '');
  assert.deepEqual(errors, []);
});

test('Release B invitation, scoped dismissal, guest login, mobile art and controls (320-430px Light & Dark)', async t => {
  const { page, errors } = await openApp(t, { api: (_, url) => url.pathname === '/api/me' ?
    { json: { configured: true, loggedIn: false, trial: { line: 'https://lin.ee/759yQP1', qr: '' } } } : null });
  page.setDefaultTimeout(5000);
  await page.waitForSelector('#plus-assist-bar');
  assert.equal(await page.isVisible('#trial-menu'), false);
  assert.equal(await page.isVisible('#trial-sheet'), false);
  await page.click('#btn-open-voice-log');
  await page.waitForSelector('#trial-sheet[open]');
  assert.equal(await page.locator('#trial-art').count(), 0);
  assert.equal(await page.isVisible('#trial-free-promise'), true);
  assert.equal(await page.isVisible('#trial-benefits'), true);
  assert.equal(await page.isVisible('#btn-trial-compare'), true);
  assert.equal(await page.isVisible('#trial-close-x'), true);
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 680 });
    for (const dark of [true, false]) {
      await page.emulateMedia({ reducedMotion: dark ? 'reduce' : 'no-preference' });
      await page.evaluate(d => document.body.classList.toggle('dark-mode', d), dark);
      assert.ok(await page.locator('#trial-sheet').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        el.getBoundingClientRect().right <= innerWidth && el.offsetHeight <= innerHeight));
      assert.ok(await page.locator('#trial-primary').evaluate(el => el.offsetHeight >= 44));
    }
  }
  await page.click('#trial-close-x');
  assert.equal(await page.isVisible('#trial-sheet'), false);
  await page.reload();
  await page.waitForSelector('#plus-assist-bar');
  // V3.2.5 Phase 1: contextual AI/Voice bar remains accessible for Free users, header stays calm
  assert.equal(await page.isVisible('#trial-menu'), false);
  assert.equal(await page.isVisible('#plus-assist-bar'), true);
  await page.click('#tab-btn-tools');
  await page.waitForSelector('#tools-plus-card');
  await page.click('#btn-tools-open-plus');
  await page.waitForSelector('#trial-sheet[open]');
  await page.click('#trial-primary');
  await page.waitForSelector('#modal-sync');
  assert.deepEqual(errors, []);
});

test('Release B start, retry, reload, Smart Shift unlock, Supporter Upgrade LINE OA + QR fallback, Day-7 stats & switch user', async t => {
  let owner = 'driver-a', tier = 'free', starts = 0, unavailable = true, qrPath = '';
  const { page, errors } = await openApp(t, { api: (req, url) => {
    if (url.pathname === '/api/me') return { json: {
      configured: true, loggedIn: true,
      user: { id: owner, sub: owner, email: owner + '@example.com' },
      trial: { line: 'https://lin.ee/759yQP1', qr: qrPath }
    } };
    if (url.pathname === '/api/plus-trial') {
      if (req.method() === 'POST') {
        if (unavailable) return { status: 503, json: { ok: false } };
        starts++;
        tier = 'active';
      }
      return { json: { ok: true, owner, tier, now: 1000, end: 604801000, remaining: 3, limit: 5, total: 2 } };
    }
  } });
  page.setDefaultTimeout(6000);
  // Open trial sheet via contextual AI/Voice bar (header CTA hidden on free)
  await page.waitForSelector('#plus-assist-bar');
  assert.equal(await page.isVisible('#trial-menu'), false);
  await page.click('#btn-open-voice-log');
  await page.waitForSelector('#trial-sheet[open]');
  await page.click('#trial-primary');
  await page.waitForSelector('#trial-status:not(:empty)');
  unavailable = false;
  await page.click('#trial-primary');
  const active = () => page.waitForSelector('#trial-menu:has-text("เหลือ 7 วัน")');
  await active();
  assert.equal(starts, 1);
  // Smart Shift & Plus Coach unlock dynamically when trial activates
  assert.equal(await page.isVisible('#smart-action'), true);
  assert.equal(await page.isVisible('#plus-assist-bar'), true);

  // Device clock tampering & localStorage clear cannot break server-enforced trial
  await page.evaluate(() => { localStorage.clear(); Date.now = () => 9999999999999; });
  await page.reload();
  await active();
  await page.evaluate(() => { Date.now = () => 9999999999999; });
  await page.click('#trial-menu');
  await page.waitForSelector('#trial-sheet[open]');
  assert.match(await page.innerText('#trial-detail'), /อีก 3 ภาพ/);

  // Supporter Upgrade modal: 249 THB/yr copy, LINE OA button, graceful QR fallback when qr is empty
  await page.click('#trial-primary');
  assert.match(await page.innerText('#trial-title'), /ร่วมสนับสนุนผู้พัฒนา · รับ Plus 1 ปี \(249 บาท\/ปี\)/);
  assert.equal(await page.locator('#trial-line-oa').getAttribute('href'), 'https://lin.ee/759yQP1');
  assert.equal(await page.locator('.trial-qr-fallback').isVisible(), true);
  assert.match(await page.innerText('.trial-account-pill'), /driver-a@example\.com/);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 740 });
    for (const dark of [false, true]) {
      await page.evaluate(d => document.body.classList.toggle('dark-mode', d), dark);
      assert.ok(await page.locator('#trial-sheet').evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        el.getBoundingClientRect().right <= innerWidth));
    }
  }
  assert.equal(starts, 1);
  await page.click('#trial-close');

  // Configured QR path falls back cleanly when image is not yet uploaded (404)
  qrPath = '/assets/not-uploaded-qr.webp';
  await page.reload();
  await active();
  await page.click('#trial-menu');
  await page.click('#trial-primary');
  await page.waitForSelector('.trial-qr-fallback');

  // Configured existing QR asset renders inside scannable white frame
  qrPath = '/assets/plus-promptpay-qr.webp';
  await page.reload();
  await active();
  await page.click('#trial-menu');
  await page.click('#trial-primary');
  await page.waitForSelector('.trial-qr-frame img');
  assert.ok(await page.locator('.trial-qr-frame img').evaluate(async img => {
    await img.decode();
    return img.naturalWidth > 0 && img.naturalHeight > 0;
  }));
  await page.click('#trial-close');

  // Day-7 expiration shows real scan stats once per account and preserves free mode
  tier = 'expired';
  await page.reload();
  await page.waitForSelector('#trial-sheet[open]');
  assert.match(await page.innerText('#trial-detail'), /2 ภาพ/);
  assert.equal(await page.isVisible('#plus-finance-panel'), false);
  await page.click('#trial-close');
  await page.reload();
  await page.waitForTimeout(1900);
  assert.equal(await page.isVisible('#trial-sheet'), false);
  owner = 'driver-b';
  await page.reload();
  await page.waitForSelector('#trial-sheet[open]');
  assert.deepEqual(errors, []);
});

test('Release B first save, update guard and history invitation, offline keeps free logs', async t => {
  const { page, errors } = await openApp(t, { api: (_, url) => url.pathname === '/api/me' ?
    { json: { configured: true, loggedIn: false, trial: { line: 'https://lin.ee/759yQP1', qr: '' } } } : null });
  page.setDefaultTimeout(8000);
  await page.waitForSelector('#plus-assist-bar');
  await page.fill('#inp-payout', '723');
  await page.click('#btn-save-today');
  await page.evaluate(() => document.querySelector('#vroomi-update-banner').hidden = false);
  await page.waitForTimeout(5800);
  assert.equal(await page.isVisible('#trial-sheet'), false);
  await page.evaluate(() => document.querySelector('#vroomi-update-banner').hidden = true);
  await page.waitForSelector('#trial-sheet[open]');
  await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('plus-invite:')).forEach(k => localStorage.removeItem(k)));
  await page.reload();
  await page.click('#tab-btn-history');
  await page.waitForSelector('#trial-sheet[open]');
  await page.click('#trial-close');
  await page.context().setOffline(true);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.vroomi_logs_v1)[0].payout), 723);
  assert.deepEqual(errors, []);
});

test('Release B offline expiry closes Plus, online recovery shows actual server result once', async t => {
  let online = true, expired = false;
  const { page, errors } = await openApp(t, { api: (req, url) => {
    if (url.pathname === '/api/me') return { json: { configured: true, loggedIn: true, user: { id: 'u', sub: 'u' }, trial: { line: 'https://lin.ee/759yQP1', qr: '' } } };
    if (url.pathname === '/api/plus-trial') return online ?
      { json: { owner: 'u', ok: true, tier: expired ? 'expired' : 'active', now: expired ? 2000 : 0, end: 2000, total: 0, remaining: 5, limit: 5 } } :
      { status: 503, json: { ok: false } };
  } });
  page.setDefaultTimeout(7000);
  await page.waitForSelector('#trial-menu:has-text("เหลือ 1 วัน")');
  await page.click('#btn-open-voice-log');
  await page.waitForSelector('#modal-voice-log');
  online = false;
  await page.context().setOffline(true);
  await page.waitForSelector('#modal-voice-log', { state: 'hidden' });
  assert.equal(await page.isVisible('#plus-finance-panel'), false);
  assert.equal(await page.isVisible('#trial-sheet'), false);
  expired = true;
  online = true;
  await page.context().setOffline(false);
  await page.waitForSelector('#trial-sheet[open]');
  assert.match(await page.innerText('#trial-detail'), /จดยอดและดูกำไร/);
  assert.deepEqual(errors, []);
});

test('Release B Header CTA: guest hides header CTA (uses Tools card & contextual AI bar), preview link shows badge, flag off hides both', async t => {
  for (const [enabled, query, badgeLabel] of [
    [false, '', null], [false, '?plus=preview', 'PLUS ทดลอง'],
    [true, '?plus=preview', 'PLUS'], [true, '', null]
  ]) {
    const { page, errors } = await openApp(t, { query, api: (_, url) => url.pathname === '/api/me' ?
      { json: { configured: true, loggedIn: false, ...(enabled ? { trial: { line: 'https://lin.ee/759yQP1', qr: '' } } : {}) } } : null });
    page.setDefaultTimeout(6000);
    const menu = page.locator('#trial-menu');
    const badge = page.locator('#vroomi-plus-header-badge');
    await page.waitForFunction(() => localStorage.getItem('vroomi_trust_active_scope_v1') !== null ||
      document.querySelector('#inp-date').value);
    if (query) {
      await badge.waitFor();
      assert.equal((await badge.innerText()).trim(), badgeLabel);
      assert.equal(await menu.isVisible(), false);
    } else if (enabled) {
      // V3.2.5 Phase 1: Free guest has calm header (no gold CTA), opens Plus via Tools card or contextual AI/Voice bar
      assert.equal(await menu.isVisible(), false);
      assert.equal(await badge.isVisible(), false);
      await page.click('#tab-btn-tools');
      await page.waitForSelector('#tools-plus-card');
      await page.click('#btn-tools-open-plus');
      await page.waitForSelector('#trial-sheet[open]');
      await page.click('#trial-close');
      await page.reload();
      assert.equal(await menu.isVisible(), false);
      await page.click('#btn-open-voice-log');
      await page.waitForSelector('#trial-sheet[open]');
    } else {
      assert.equal(await menu.isVisible(), false);
      assert.equal(await badge.isVisible(), false);
    }
    assert.deepEqual(errors, []);
  }
});

test('Release B Header CTA: hidden on loading/free/expired/error/offline, clean SVG PLUS badge on paid/preview/active with stable mobile geometry (320-430px)', async t => {
  let tier = 'paid', release;
  const delay = new Promise(resolve => { release = resolve; });
  const { page, errors } = await openApp(t, { api: async (_, url) => {
    if (url.pathname === '/api/me') return { json: { configured: true, loggedIn: true, user: { id: 'driver', sub: 'driver' }, trial: { line: 'https://lin.ee/759yQP1', qr: '' } } };
    if (url.pathname === '/api/plus-trial') {
      await delay;
      return tier === 'error' ? { status: 503, json: { ok: false } } :
        { json: { owner: 'driver', ok: true, tier, now: 1000, end: 4.5 * 86400000 + 1000, remaining: 4, limit: 5, total: 1 } };
    }
  } });
  page.setDefaultTimeout(6000);
  const menu = page.locator('#trial-menu');
  // While loading, header stays clean (no flash of "ลองฟรี")
  assert.equal(await menu.isVisible(), false);
  await menu.evaluate(el => {
    window.labels = [];
    new MutationObserver(() => window.labels.push(el.textContent)).observe(el, { childList: true });
  });
  release();
  await page.waitForSelector('body.vroomi-plus-active');
  await menu.waitFor();
  assert.equal((await menu.innerText()).trim(), 'PLUS');
  assert(!await page.evaluate(() => window.labels.some(s => s.includes('ลองฟรี'))));
  const update = async (next, expectedLabel) => {
    tier = next;
    const response = page.waitForResponse(r => r.url().endsWith('/api/plus-trial'));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await response;
    if (expectedLabel === null) {
      await page.waitForFunction(() => document.querySelector('#trial-menu').hidden === true);
    } else {
      await page.waitForFunction(label => !document.querySelector('#trial-menu').hidden &&
        document.querySelector('#trial-menu').textContent.trim() === label, expectedLabel);
      assert.ok((await menu.getAttribute('aria-label')).includes(expectedLabel));
    }
  };
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 740 });
    for (const dark of [false, true]) {
      await page.emulateMedia({ reducedMotion: dark ? 'reduce' : 'no-preference' });
      await page.evaluate(d => document.body.classList.toggle('dark-mode', d), dark);
      for (const [next, label] of [['paid', 'PLUS'], ['preview', 'PLUS'], ['free', null], ['active', 'PLUS · เหลือ 5 วัน'], ['expired', null]]) {
        await update(next, label);
        if (label !== null) {
          const box = await menu.evaluate(el => {
            const rect = el.getBoundingClientRect();
            const safe = ['#header-veh-icon', 'header .brand-font', 'header nav', '#btn-header-sos'].every(sel => {
              const other = document.querySelector(sel).getBoundingClientRect();
              return other.right <= rect.left || other.left >= rect.right || other.bottom <= rect.top || other.top >= rect.bottom;
            });
            return [rect.x, rect.y, rect.width, rect.height, safe && rect.right <= innerWidth &&
              rect.height >= 34 && el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth];
          });
          assert.equal(box[4], true, width + ' ' + label);
        }
      }
      if (dark) {
        await update('paid', 'PLUS');
        assert.equal(await menu.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
      }
    }
  }
  await update('free', null);
  await update('error', null);
  await update('active', 'PLUS · เหลือ 5 วัน');
  await page.context().setOffline(true);
  await page.waitForFunction(() => document.querySelector('#trial-menu').hidden === true);
  assert.deepEqual(errors, []);
});

