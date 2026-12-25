import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFile, mkdir } from 'node:fs/promises';
import { previewServer } from '../scripts/life-preview.mjs';
import { entry, saveBill } from '../public/vroomi-life.js';

const { chromium } = await import(process.env.VROOMI_PLAYWRIGHT ? pathToFileURL(process.env.VROOMI_PLAYWRIGHT).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.VROOMI_CHROME });
after(() => browser.close());

async function launch(t, enabled = true, width = 360) {
  const server = previewServer(enabled);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({ viewport: { width, height: 810 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  t.after(async () => { await context.close(); server.close(); });
  if (!enabled) await context.addInitScript(() => { window.__VROOMI_LIFE_OFF__ = 1; });
  await context.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => { errors.push('dialog'); d.dismiss(); });
  page.on('console', msg => { if (msg.text().includes('violates the following Content Security Policy')) errors.push(msg.text()); });
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(url + '/?life=1');
  return page;
}

const lifeUI = page => {
  const root = page.locator('#vroomi-life');
  const openLife = () => page.locator('#tab-btn-life').click();
  const backDriver = () => page.locator('#tab-btn-today').click();
  const click = name => root.getByRole('button', { name, exact: true }).click();
  const subtab = name => root.getByRole('tab', { name, exact: true }).click();
  const fill = (label, value) => root.getByLabel(label, { exact: true }).fill(value);
  const balance = async text => {
    await page.waitForFunction(t => document.querySelector('#vroomi-life .life-amount')?.innerText === t, text);
    assert.equal(await root.locator('.life-amount').innerText(), text);
  };
  return { root, openLife, backDriver, click, subtab, fill, balance };
};

test('default driver, query cannot opt in, switch keeps draft and causes no Life writes', async t => {
  for (const enabled of [false, true]) {
    const page = await launch(t, enabled);
    await page.waitForFunction(() => localStorage.getItem('vroomi_trust_active_v1'));
    const life = page.locator('#vroomi-life');
    const tab = page.locator('#tab-btn-life');
    await page.locator('#view-today').waitFor();
    if (enabled) {
      assert.equal(await tab.textContent(), 'ชีวิต');
      await page.locator('#inp-payout').fill('12345');
      await tab.click();
      await life.getByText(/ยังไม่ได้ซิงก์/).waitFor();
      assert.equal(await page.locator('#view-today').isVisible(), false);
      await page.locator('#tab-btn-today').click();
      assert.equal(await page.locator('#inp-payout').inputValue(), '12345');
    } else {
      assert.equal(await life.count(), 0);
      assert.equal(await tab.count(), 0);
    }
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('vroomi_life'))), false);
  }
});

test('salary confirmation, edit, delete, undo, 1-tap idempotent bill, reload, cancel, no markup execution', async t => {
  const page = await launch(t, true, 320);
  const { root, openLife, click, subtab, fill, balance } = lifeUI(page);
  await openLife();
  await subtab('รายได้หลายทาง');
  await click('+ เพิ่มรายได้อื่น');
  await root.locator('select').selectOption('expected');
  await fill('จำนวนเงิน (บาท)', '18000');
  await click('บันทึก');
  await balance('฿0');
  await click('ยืนยันรับเงิน');
  await fill('จำนวนเงิน (บาท)', '17000');
  await click('ยืนยันรับเงิน');
  await balance('฿17,000');
  await click('แก้ไข');
  await fill('จำนวนเงิน (บาท)', '18000');
  await click('บันทึก');
  await balance('฿18,000');
  await click('ลบ');
  await balance('฿0');
  await click('ย้อนกลับ');
  await balance('฿18,000');

  await subtab('บิลจริง');
  await click('+ เพิ่มบิล');
  await fill('ชื่อบิล', '<img src=x onerror=alert(1)>');
  await fill('ยอดตามแผน (บาท)', '21000');
  await fill('ครบกำหนดวันที่ (1–31)', '31');
  await click('บันทึกบิล');
  // Unpaid bill reserves 21,000 against 18,000 cash -> -฿3,000 + shortfall alert
  await balance('-฿3,000');
  await root.getByText(/ขาดเงินสำรองอีก ฿3,000/).waitFor();
  // Custom payment with 20,000
  await click('จ่ายระบุยอด');
  await fill('ยอดจ่ายจริง (บาท)', '20000');
  await click('ยืนยันจ่ายแล้ว');
  await root.getByText('จ่ายแล้ว').first().waitFor();
  await page.reload();
  await openLife();
  await balance('-฿2,000');
  assert.equal(await root.locator('img').count(), 0);
  assert.equal(await root.getByText('<img src=x onerror=alert(1)>').count(), 1);
  assert.equal(await root.getByRole('button', { name: 'จ่ายระบุยอด', exact: true }).count(), 0);
  await click('ยกเลิกการจ่าย');
  await click('ยืนยันยกเลิกการจ่าย');
  // 1-tap idempotent paid toggle on bill checklist
  const payToggle = root.getByRole('button', { name: 'จ่ายบิล <img src=x onerror=alert(1)>', exact: true });
  await payToggle.click();
  await balance('-฿3,000');
  await click('ยกเลิกการจ่าย');
  await click('ยืนยันยกเลิกการจ่าย');
  await root.getByText('รอจ่าย').first().waitFor();
});

test('whole-month plan is read-only in Life, links to original Planner via ดูแผนเดิม > and tracks 4 budget bars', async t => {
  const page = await launch(t);
  const { openLife, click, subtab, fill, root, balance } = lifeUI(page);
  await openLife();
  await subtab('รายได้หลายทาง');
  await click('+ เพิ่มรายได้อื่น');
  await root.locator('select').selectOption('salary');
  await fill('จำนวนเงิน (บาท)', '18000');
  await click('บันทึก');
  await balance('฿18,000');
  const cfg = () => page.evaluate(() => localStorage.getItem('vroomi_cfg_v1'));
  const before = await cfg();
  assert.equal(await root.locator('form').count(), 0);
  assert.doesNotMatch(await root.innerText(), /NaN|Infinity|กันเงินจากงานขับรถ|วันที่วางแผนออกขับ/);
  await click('ดูแผนเดิม >');
  assert.equal(await cfg(), before);
  await page.locator('#life-form [name=home]').fill('14000');
  await page.locator('#life-form [name=family]').fill('8000');
  await page.locator('#life-form [name=saving]').fill('5000');
  await page.locator('#life-form button').click();
  const saved = await cfg();
  assert.deepEqual(JSON.parse(saved).lifeGoal, { home: 14000, family: 8000, utilities: 0, saving: 5000, days: 26 });
  await openLife();
  // 18,000 available - 14,000 home - 5,000 saving = -1,000 shortfall; verify 4 progress bars & pace marker
  await balance('-฿1,000');
  assert.equal(await root.locator('.l-trk').count(), 4);
  assert.equal(await root.locator('.l-pace').count(), 4);
  await click('ดูแผนเดิม >');
  assert.equal(await cfg(), saved);
});

const day = '2026-12-17';
const fixedTime = new Date(day + 'T06:00:00Z');
const shifts = ['g95', 'ev_home', 'lpg'].map((fuelId, i) => ({
  id: 101 + i, isoDate: [day, '2026-12-16', '2026-12-01'][i], platform: 'Grab', mode: 'auto',
  hours: 3, km: 30, unitPrice: 15, effUsed: 10, payout: 1000, tip: 50, extra: 30, wearCost: 40,
  energyCost: 100 + i * 10, cashFlow: 920 - i * 10, net: 880 - i * 10, fuelId
}));
const inputs = {
  vroomi_cfg_v1: { dailyGoal: 1100, dailyGoalsByDate: { [day]: 1350 }, goalOn: true },
  vroomi_logs_v1: shifts,
  vroomi_daily_fixed_v1: { [day]: 75 },
  vroomi_daily_tax_v1: { [day]: 15 }
};
async function seed(page, data = inputs) {
  await page.clock.setFixedTime(fixedTime);
  await page.evaluate(data => {
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value));
  }, data);
  await page.goto(new URL('/?plus=preview', page.url()).href);
  await page.waitForFunction(() => document.querySelector('#goal-target-lbl').textContent.includes('1,350'));
}
async function driverReport(t, enabled) {
  const page = await launch(t, enabled, 390);
  await seed(page);
  const { openLife, backDriver, root, balance } = lifeUI(page);
  const snap = () => page.evaluate(keys => keys.map(k => localStorage.getItem(k)), Object.keys(inputs));
  const before = await snap();
  if (enabled) {
    await openLife();
    await balance('฿2,520');
    assert.equal(await root.getByText('กันเงินจากงานขับรถ').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_life_v1:legacy')), null);
    await backDriver();
    assert.deepEqual(await snap(), before);
  }
  const texts = selector => page.locator(selector).allTextContents();
  const daily = await texts('#today-summary-text,#today-summary-sub,#goal-target-lbl');
  assert.match(daily.join(' '), /1,350/);
  assert.match(daily.join(' '), /790/);
  assert.match(daily.join(' '), /1,050/);
  await page.click('#tab-btn-history');
  const summary = () => texts('#sum-total-net,#sum-cash-sub,#sum-gross-income,#sum-total-deductions');
  await page.click('[data-filter="7d"]');
  const weekly = await summary();
  assert.match(weekly.join(' '), /1,660/);
  await page.click('[data-filter="month"]');
  const month = await summary();
  assert.match(month.join(' '), /2,520/);
  assert.match(month.join(' '), /2,655/);
  const download = page.waitForEvent('download');
  await page.click('#btn-export-csv');
  const csv = await readFile(await (await download).path(), 'utf8');
  assert.equal(csv.trim().split('\n').length, 4);
  await page.click('#plus-print-open');
  await page.selectOption('#plus-print-period', 'all');
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('#plus-print-button');
  const report = await texts('#plus-print-sheet tbody tr');
  assert.match(report.join(' ').replaceAll(',', ''), /2520/);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  return { before, daily, weekly, month, csv, report };
}
test('same three fuels, tips, wear, installments, tax, daily goal, week/month, CSV and PDF with Life OFF/ON', async t => {
  const baseline = await driverReport(t, false);
  assert.deepEqual(await driverReport(t, true), baseline);
});

const screen = async (page, name) => {
  if (!process.env.LIFE_SCREENSHOTS) return;
  const dir = process.env.LIFE_SCREENSHOTS;
  await mkdir(dir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: dir + '/' + name + '.png', fullPage: true, animations: 'disabled' });
};
function synthetic() {
  const d = { version: 1, scope: 'legacy', revision: crypto.randomUUID(), bills: [], entries: [] };
  for (const [kind, name, amount, cat] of [
    ['salary', 'เงินเดือน', 18000, ''],
    ['transfer', 'กันจากงานขับรถ', 2000, ''],
    ['expense', 'ข้าวกลางวัน', 3500, 'ค่ากินอยู่'],
    ['expense', 'ค่าไฟเดือนนี้', 2200, 'น้ำไฟเน็ต'],
    ['deposit', 'ออมฉุกเฉิน', 2000, ''],
    ['income', 'ขายของวันหยุด', 1200, '']
  ]) {
    d.entries.push(entry({ kind, name, date: day, amount: amount * 100, category: cat }));
  }
  for (const [name, amount, due, category] of [
    ['ค่าห้อง', 6500, 5, 'ที่พัก'],
    ['ค่าเน็ตบ้าน', 699, 20, 'น้ำไฟเน็ต'],
    ['ผ่อนบัตรเครดิต', 3000, 28, 'บัตรเครดิต / ผ่อนของ']
  ]) {
    saveBill(d, { name, amount: amount * 100, day: due, start: '2026-12', active: true, category });
  }
  return d;
}

test('driver evidence flag OFF', async t => {
  const page = await launch(t, false, 390);
  await seed(page);
  assert.equal(await page.locator('#vroomi-life').count(), 0);
  await screen(page, '01-driver');
});

for (const width of [320, 360, 390, 430, 1280]) {
  test('Life Golden Layout, focus, keyboard height, dark mode and shield ' + width, async t => {
    const page = await launch(t, true, width);
    const { root, openLife, backDriver, click, subtab, fill } = lifeUI(page);
    const seededCfg = { ...inputs.vroomi_cfg_v1, lifeGoal: { home: 6500, family: 3000, utilities: 1800, saving: 4000, days: 26 } };
    await seed(page, { ...inputs, vroomi_cfg_v1: seededCfg, 'vroomi_life_v1:legacy': synthetic() });
    const inspect = async name => {
      assert.deepEqual(await root.evaluate(node => {
        const issues = [];
        if (document.documentElement.scrollWidth > innerWidth) issues.push('page-overflow:' + document.documentElement.scrollWidth + '>' + innerWidth);
        for (const e of node.querySelectorAll('button,input,select,h1,strong,label')) {
          const r = e.getBoundingClientRect();
          if (!r.width) continue;
          if (r.left < -1 || r.right > innerWidth + 1 || (e.matches('button,input,select') && r.height < 44)) {
            issues.push(e.tagName + ':' + e.textContent.trim().slice(0, 20) + ':' + Math.round(r.height));
          }
        }
        return issues;
      }), []);
      if ((width === 390 || width === 320) && name) await screen(page, name + '-' + width);
    };
    await page.locator('#tab-btn-life').focus();
    await page.keyboard.press('Enter');
    await root.getByText('เงินเหลือใช้โดยประมาณ').waitFor();
    await root.getByText(/ใช้ได้วันละ ฿/).waitFor();
    await root.getByText('เงินเข้าเดือนนี้').waitFor();
    await root.getByText('งบชีวิตเดือนนี้').waitFor();
    // Family (3500 > 3000) and utilities (2200 > 1800) are over budget
    assert.equal(await root.locator('.l-trk.ov').count(), 2);
    await inspect('02-light');
    await page.keyboard.press('Tab');
    assert.ok(await root.locator(':focus-visible').count());
    await subtab('จดรายจ่าย');
    await click('+ 🍜 อาหาร');
    assert.equal(await root.getByLabel('ชื่อรายการ').inputValue(), 'อาหาร');
    await fill('ชื่อรายการ', 'อาหารเช้า');
    await fill('จำนวนเงิน (บาท)', '65');
    await inspect();
    await page.setViewportSize({ width, height: 340 });
    await fill('หมายเหตุ (ไม่บังคับ)', 'ทดสอบ');
    await inspect();
    await backDriver();
    await openLife();
    assert.equal(await root.getByLabel('ชื่อรายการ').inputValue(), 'อาหารเช้า');
    await page.setViewportSize({ width, height: 810 });
    await subtab('บิลจริง');
    await inspect();
    if (!await page.locator('body').evaluate(b => b.classList.contains('dark-mode'))) await page.click('#btn-dark-toggle');
    await page.locator('body.dark-mode.eye-shield-on').waitFor();
    await inspect('06-dark');
  });
}

test('Hero reconcile, quick chips, expense CRUD, unsafe text, backup, Life-only erase, restore and flag OFF retention', async t => {
  const page = await launch(t, true);
  const { root, openLife, click, subtab, fill, balance } = lifeUI(page);
  const canary = 'private-fixture-907';
  const leaks = [];
  page.on('request', r => {
    if ((r.url() + (r.postData() || '')).includes(canary) || r.url().includes('/api/ai-scan')) leaks.push('request');
  });
  page.on('console', m => { if (m.text().includes(canary)) leaks.push('console'); });
  await seed(page);
  await openLife();
  await root.getByText('เงินเหลือใช้โดยประมาณ').waitFor();
  // Reconcile Hero cash -> flips to เงินสดคงเหลือที่ใช้ได้จริง
  await click('ปรับยอดให้ตรงเงินจริง');
  await fill('เงินสดที่มีอยู่จริงตอนนี้ (บาท)', '2520');
  await click('ยืนยันยอดจริง');
  await root.getByText('เงินสดคงเหลือที่ใช้ได้จริง').waitFor();

  await subtab('จดรายจ่าย');
  await click('+ ☕ กาแฟ');
  assert.equal(await root.getByLabel('ชื่อรายการ').inputValue(), 'กาแฟ');
  await fill('ชื่อรายการ', canary + '<svg onload=alert(1)>');
  await fill('หมายเหตุ (ไม่บังคับ)', '<img src=x onerror=alert(1)>');
  await fill('จำนวนเงิน (บาท)', '42.35');
  await click('บันทึกรายการ');
  await balance('฿2,477.65');
  assert.equal(await root.locator('img, svg:not(.l-donut):not(.l-svg)').count(), 0);
  assert.equal(await root.locator('svg.l-donut').count(), 1);
  await click('แก้ไข');
  await fill('จำนวนเงิน (บาท)', '45');
  await click('บันทึก');
  await balance('฿2,475');
  await click('ลบ');
  await balance('฿2,520');
  await click('ย้อนกลับ');
  await balance('฿2,475');
  await click('สำรอง / กู้คืน / ลบข้อมูล');
  const download = page.waitForEvent('download');
  await click('สำรองเป็นไฟล์ JSON');
  const path = await (await download).path();
  const backup = JSON.parse(await readFile(path, 'utf8'));
  assert.ok(backup.entries.some(e => e.name.includes(canary)));
  assert.equal(backup.logs, undefined);
  const driver = await page.evaluate(() => localStorage.getItem('vroomi_logs_v1'));
  await click('ลบข้อมูลชีวิตส่วนตัว');
  await fill('พิมพ์ ลบ เพื่อยืนยัน', 'ลบ');
  await click('ยืนยันลบ');
  await balance('฿2,520');
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_logs_v1')), driver);
  await click('สำรอง / กู้คืน / ลบข้อมูล');
  await root.locator('input[type=file]').setInputFiles(path);
  await click('ยืนยันกู้คืน');
  await balance('฿2,475');
  const raw = () => page.evaluate(() => localStorage.getItem('vroomi_life_v1:legacy'));
  const before = await raw();
  assert.ok(before.includes(canary));
  await page.route('**/?*', route => route.fulfill({ path: 'public/index.html', contentType: 'text/html; charset=utf-8' }));
  await page.addInitScript(() => { window.__VROOMI_LIFE_OFF__ = 1; });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#goal-target-lbl').textContent.includes('1,350'));
  assert.equal(await root.count(), 0);
  assert.equal(await raw(), before);
  assert.deepEqual(leaks, []);
});

test('synthetic A → B → logout → A never mixes workspaces or sends Life through sync', async t => {
  const page = await launch(t);
  const { openLife, backDriver, click, subtab, fill, balance, root } = lifeUI(page);
  let owner = 'A';
  const payloads = [];
  await page.route('**/api/me', route => route.fulfill({
    json: owner ? { configured: true, loggedIn: true, user: { id: owner, sub: owner } } : { configured: true, loggedIn: false }
  }));
  await page.route('**/api/sync', route => {
    if (route.request().method() === 'POST') payloads.push(route.request().postData());
    return route.fulfill({ json: { ok: true, owner, accountId: owner, updatedAt: 101, payload: {} } });
  });
  await page.addLocatorHandler(page.locator('#trust-import-modal'), async () => {
    await page.click('#trust-import-defer');
  });
  for (const [step, id] of ['A', 'B', null, 'A'].entries()) {
    owner = id;
    await page.reload();
    await openLife();
    if (step === 3) {
      await balance('฿123');
      break;
    }
    await balance('฿0');
    assert.equal(await root.getByText('A-only').count(), 0);
    if (id === 'A') {
      await subtab('รายได้หลายทาง');
      await click('+ เพิ่มรายได้อื่น');
      await fill('ชื่อรายการ', 'A-only');
      await fill('จำนวนเงิน (บาท)', '123');
      await click('บันทึก');
      await balance('฿123');
    }
  }
  await subtab('รายได้หลายทาง');
  assert.equal(await root.getByText('A-only').count(), 1);
  await backDriver();
  await page.click('#mode-btn-bill');
  await page.fill('#inp-bill', '100');
  await page.fill('#inp-payout', '1000');
  const upload = page.waitForRequest(r => r.url().endsWith('/api/sync') && r.method() === 'POST');
  await page.click('#btn-save-today');
  const request = await upload;
  assert.ok(request.postDataJSON().payload.logs.length);
  assert.doesNotMatch(payloads.join('') + request.postData(), /A-only|vroomi_life/);
});

test('blocked local write preserves form, recovery persists once, stale tab cannot overwrite', async t => {
  const page = await launch(t);
  const { openLife, click, subtab, fill, balance, root } = lifeUI(page);
  await openLife();
  await subtab('รายได้หลายทาง');
  await click('+ เพิ่มรายได้อื่น');
  await fill('ชื่อรายการ', 'ทดสอบ');
  await fill('จำนวนเงิน (บาท)', '25');
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith('vroomi_life')) { Storage.prototype.setItem = original; throw new DOMException('quota', 'QuotaExceededError'); }
      original.call(this, k, v);
    };
  });
  await click('บันทึก');
  await root.getByText(/ทำรายการไม่ได้/).waitFor();
  assert.equal(await root.getByLabel('จำนวนเงิน (บาท)').inputValue(), '25');
  await click('บันทึก');
  await balance('฿25');
  const tab = await page.context().newPage();
  await tab.goto(page.url());
  await lifeUI(tab).openLife();
  await lifeUI(tab).balance('฿25');
  await click('ลบ');
  await balance('฿0');
  await tab.locator('#view-today').waitFor();
  await lifeUI(tab).openLife();
  await lifeUI(tab).balance('฿0');
});

test('read-only driver profit follows corrected history without creating personal income', async t => {
  const page = await launch(t, true, 360);
  await seed(page);
  const { openLife, backDriver, click, root, balance } = lifeUI(page);
  await openLife();
  await balance('฿2,520');
  await click('เดือนก่อน');
  await root.getByText('พฤศจิกายน 2569').waitFor();
  await click('กลับเดือนนี้');
  await root.getByText('ธันวาคม 2569').waitFor();
  await backDriver();
  await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('vroomi_logs_v1'));
    rows[1].payout += 100;
    rows[1].cashFlow += 100;
    rows[1].net += 100;
    localStorage.setItem('vroomi_logs_v1', JSON.stringify(rows));
  });
  await page.reload();
  await openLife();
  await balance('฿2,620');
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_life_v1:legacy')), null);
});

test('A22 • confirmed logout hides local records, deletion erases only matching generation even with Life closed', async t => {
  const page = await launch(t);
  const generation = 'x'.repeat(43), scope = 'account:A:generation:' + generation;
  const key = 'vroomi_life_v1:' + scope;
  let owner = 'A', confirmed = false;
  await page.route('**/api/me', r => r.fulfill({
    json: { configured: true, loggedIn: !!owner, user: owner && { id: owner, sub: owner, generation } }
  }));
  await page.route('**/api/sync', r => r.fulfill({ json: { owner, ok: true, accountId: owner, updatedAt: 1, payload: {} } }));
  await page.route('**/auth/logout', r => { owner = null; return r.fulfill({ json: { ok: true } }); });
  await page.route('**/api/account/delete', r => {
    assert.equal(r.request().headers()['x-vroomi-generation'], generation);
    assert.equal(r.request().headers()['x-vroomi-owner'], 'A');
    if (confirmed) owner = null;
    return r.fulfill({ json: { ok: true, deleted: confirmed, owner: 'A' } });
  });
  const value = k => page.evaluate(k => localStorage.getItem(k), k);
  await page.reload();
  await page.evaluate(k => localStorage.setItem(k, '{'), key);
  const { openLife, backDriver, click, subtab, root } = lifeUI(page);
  await openLife();
  await root.getByText(/อ่านข้อมูลชีวิตส่วนตัวไม่ได้/).waitFor();
  assert.equal(await value(key), '{');
  await page.evaluate(k => localStorage.removeItem(k), key);
  await backDriver();
  await openLife();
  await subtab('รายได้หลายทาง');
  await click('+ เพิ่มรายได้อื่น');
  await root.getByLabel('ชื่อรายการ').fill('A-private');
  await root.getByLabel('จำนวนเงิน (บาท)').fill('77');
  await click('บันทึก');
  await lifeUI(page).balance('฿77');
  const original = await value(key);
  await backDriver();
  const reload = () => page.waitForEvent('framenavigated', f => f === page.mainFrame());
  await Promise.all([reload(), page.locator('#btn-google-logout').evaluate(b => b.click())]);
  await openLife();
  assert.doesNotMatch(await root.innerText(), /A-private/);
  assert.equal(await value(key), original);
  owner = 'A';
  await page.reload();
  await page.waitForFunction(s => localStorage.getItem('vroomi_trust_active_v1') === s, scope);
  const others = ['guest', 'legacy', 'account:B', 'account:A', 'account:A:generation:' + 'y'.repeat(43)].map(s => 'vroomi_life_v1:' + s);
  await page.evaluate(keys => {
    for (const k of keys) localStorage.setItem(k, 'untouched');
    window.alert = msg => sessionStorage.setItem('fixture-alert', msg);
  }, others);
  await page.waitForFunction(() => !document.querySelector('#btn-google-logout').classList.contains('hidden'));
  await page.locator('#trust-delete-open').evaluate(b => b.click());
  await page.fill('#trust-delete-confirm', 'ลบบัญชี');
  await page.click('#trust-delete-submit');
  await page.locator('#trust-delete-modal').getByText(/ยังยืนยันผลการลบไม่ได้/).waitFor();
  assert.equal(await value(key), original);
  confirmed = true;
  await page.fill('#trust-delete-confirm', 'ลบบัญชี');
  await Promise.all([reload(), page.click('#trust-delete-submit')]);
  await page.waitForFunction(() => localStorage.getItem('vroomi_trust_active_v1') === 'guest');
  assert.equal(await value(key), null);
  for (const k of others) assert.equal(await value(k), 'untouched');
});

test('no Life JS or CSS before first open, even when preview is enabled', async t => {
  const page = await launch(t);
  const requests = () => page.evaluate(() => performance.getEntriesByType('resource')
    .map(r => new URL(r.name).pathname).filter(p => p.startsWith('/vroomi-life')).sort());
  assert.deepEqual(await requests(), []);
  assert.equal(await page.evaluate(async () => (await fetch('/ev-charge-calc.js')).status), 200);
  await lifeUI(page).openLife();
  await lifeUI(page).balance('฿0');
  assert.deepEqual(await requests(), ['/vroomi-life-app.css', '/vroomi-life-app.js']);
});

test('Batch 04 • Free User View shows blurred Morandi preview, 1 deterministic fact and soft gold CTA (zero AI calls)', async t => {
  const page = await launch(t, true, 390);
  const aiCalls = [];
  page.on('request', r => { if (r.url().includes('/api/ai')) aiCalls.push(r.url()); });
  await page.clock.setFixedTime(fixedTime);
  const seededCfg = { ...inputs.vroomi_cfg_v1, lifeGoal: { home: 6500, family: 3000, utilities: 1800, saving: 4000, days: 26 } };
  await page.evaluate(data => {
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value));
  }, { ...inputs, vroomi_cfg_v1: seededCfg, 'vroomi_life_v1:legacy': synthetic() });
  // Load WITHOUT ?plus=preview -> Free user view
  await page.goto(new URL('/', page.url()).href);
  await page.waitForFunction(() => document.querySelector('#goal-target-lbl').textContent.includes('1,350'));
  const { root, openLife, click } = lifeUI(page);
  await openLife();
  const plusCard = root.locator('.l-plus');
  await plusCard.waitFor();
  assert.equal(await plusCard.locator('.l-blur svg.l-donut').count(), 1);
  assert.match(await plusCard.locator('.l-fact').innerText(), /เดือนนี้หนักสุดที่ ค่ากินอยู่ 61%/);
  assert.equal(await plusCard.getByRole('button', { name: 'ปลดล็อก Life Insight · ฿249/ปี', exact: true }).count(), 1);
  assert.equal(await plusCard.locator('.l-darc,.l-switch,.l-top-line').count(), 0);
  // Zero intrusive popups on open
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await click('ปลดล็อก Life Insight · ฿249/ปี');
  assert.deepEqual(aiCalls, []);
  await screen(page, '07-free-390');
});

test('Batch 04 • Plus User View renders interactive Morandi SVG Donut, updates center label on tap, and lists over-budget, bill burden and savings', async t => {
  const page = await launch(t, true, 390);
  const aiCalls = [];
  page.on('request', r => { if (r.url().includes('/api/ai')) aiCalls.push(r.url()); });
  const seededCfg = { ...inputs.vroomi_cfg_v1, lifeGoal: { home: 6500, family: 3000, utilities: 1800, saving: 4000, days: 26 } };
  await seed(page, { ...inputs, vroomi_cfg_v1: seededCfg, 'vroomi_life_v1:legacy': synthetic() });
  const { root, openLife } = lifeUI(page);
  await openLife();
  const plusCard = root.locator('.l-plus');
  await plusCard.waitFor();
  assert.equal(await plusCard.locator('.l-blur').count(), 0);
  const mode = name => plusCard.getByRole('button', { name, exact: true });
  const center = plusCard.locator('.l-dcen');
  const legend = plusCard.locator('.leg-row');
  const svg = plusCard.locator('svg.l-donut');
  const arcs = svg.locator('path.l-darc');
  const before = await page.evaluate(() => localStorage.getItem('vroomi_life_v1:legacy'));
  assert.deepEqual(await arcs.evaluateAll(els => els.map(e => {
    if (getComputedStyle(e).stroke !== 'none' || !e.getAttribute('d').includes('Q')) return null;
    const fill = e.getAttribute('fill');
    const [, id, color] = fill.match(/^url\(#(life-slice-\d+)\) (.+)$/);
    const stops = document.getElementById(id).querySelectorAll('stop');
    if (stops.length !== 3 || stops[1].getAttribute('stop-color') !== color) return null;
    return color;
  })), ['#30B087', '#DEB668']);
  assert.equal(await plusCard.locator('.l-mp span.whitespace-nowrap').count(), 4);
  assert.equal(await mode('จ่ายไปกับอะไร').getAttribute('aria-pressed'), 'true');
  assert.equal(await center.locator('b').innerText(), '฿5,700');
  assert.match(await plusCard.locator('.l-fact').innerText(), /ค่ากินอยู่ 61% .*฿3,500 · เฉลี่ยวันละ ฿206/);
  const tap = async index => {
    await svg.scrollIntoViewIfNeeded();
    const box = await svg.boundingBox();
    const [x, y] = (await arcs.nth(index).getAttribute('data-mid')).split(',').map(Number);
    await page.mouse.click(box.x + x, box.y + y);
  };
  const normal = await arcs.first().getAttribute('d');
  await tap(0);
  assert.match(await center.innerText(), /ค่ากินอยู่[\s\S]*฿3,500[\s\S]*61%/);
  assert.match(await plusCard.locator('.l-top-payments').innerText(), /ข้าวกลางวัน/);
  await tap(1);
  assert.match(await center.innerText(), /บิล\/ค่าบ้าน[\s\S]*฿2,200[\s\S]*39%/);
  assert.match(await plusCard.locator('.l-top-payments').innerText(), /ค่าไฟเดือนนี้/);
  await legend.first().click();
  assert.notEqual(await arcs.first().getAttribute('d'), normal);
  assert.equal(await arcs.first().getAttribute('aria-pressed'), 'true');
  await legend.first().click();
  assert.equal(await center.locator('b').innerText(), '฿5,700');
  assert.equal(await plusCard.locator('.l-top-line').count(), 0);
  await mode('แบ่งเงินเดือนนี้').click();
  assert.equal(await center.locator('b').innerText(), '฿21,720');
  assert.deepEqual(await legend.locator('span:last-child').allInnerTexts(), ['฿3,500', '฿2,200', '฿16,020']);
  assert.match(await plusCard.locator('.l-fact').innerText(), /74% ของเงินเข้าเดือนนี้/);
  await legend.last().click();
  assert.match(await center.innerText(), /เก็บออม\/คงเหลือ[\s\S]*฿16,020[\s\S]*74%/);
  assert.equal(await plusCard.locator('.l-top-line').count(), 0);
  await mode('จ่ายไปกับอะไร').click();
  assert.equal(await center.locator('b').innerText(), '฿5,700');
  assert.equal(await page.evaluate(() => localStorage.getItem('vroomi_life_v1:legacy')), before);
  // Verify over-budget list, bill burden summary, and actual savings progress
  const text = await plusCard.innerText();
  assert.match(text, /ค่ากินอยู่ \+฿500/);
  assert.match(text, /น้ำไฟเน็ต \+฿400/);
  assert.match(text, /ภาระบิลและผ่อน/);
  assert.match(text, /฿10,199/);
  assert.match(text, /ความคืบหน้าเงินออมจริง/);
  assert.match(text, /50% ของเป้า ฿4,000/);
  assert.deepEqual(aiCalls, []);
});

test('UAT Polish • ปรับยอด SVG pencil, strict .70 decimals, max 2 paid bill buttons, scrollY preserved on toggle, pill toast and styled file picker', async t => {
  const page = await launch(t, true, 390);
  const { root, openLife, click, subtab, fill } = lifeUI(page);
  const seededCfg = { ...inputs.vroomi_cfg_v1, lifeGoal: { home: 6500, family: 3000, utilities: 1800, saving: 4000, days: 26 } };
  await seed(page, { ...inputs, vroomi_cfg_v1: seededCfg, 'vroomi_life_v1:legacy': synthetic() });
  await openLife();
  // 1. Short Hero reconcile pill with white-space: nowrap & stacked 2-row footer
  const recBtn = root.locator('.l-rec');
  assert.equal(await recBtn.innerText(), 'ปรับยอด');
  assert.equal(await recBtn.locator('svg.l-pico[aria-hidden="true"]').count(), 1);
  assert.equal(await recBtn.evaluate(e => getComputedStyle(e).whiteSpace), 'nowrap');
  assert.equal(await root.locator('.l-hft').evaluate(e => getComputedStyle(e).flexDirection), 'column');
  // 2. Strict 2-decimal formatting (never .7)
  await subtab('จดรายจ่าย');
  await fill('ชื่อรายการ', 'ทศนิยม');
  await fill('จำนวนเงิน (บาท)', '10.7');
  await click('บันทึกรายการ');
  await root.locator('.l-toast').getByText('บันทึก ทศนิยม ฿10.70 แล้ว').waitFor();
  assert.match(await root.locator('.life-amount').innerText(), /\.30$/);
  assert.doesNotMatch(await root.innerText(), /฿[\d,]+\.\d(?!\d)/);
  // 5. Compact pill toast (border-radius >= 999px, not edge-to-edge)
  const toastInfo = await root.locator('.l-toast').evaluate(e => ({
    radius: parseFloat(getComputedStyle(e).borderRadius),
    width: e.getBoundingClientRect().width
  }));
  assert.ok(toastInfo.radius >= 999);
  assert.ok(toastInfo.width < 360);
  // 3 & 4. Scroll down to bills, toggle paid -> scrollY preserved & paid card has max 2 buttons
  await subtab('บิลจริง');
  const rentToggle = root.getByRole('button', { name: 'จ่ายบิล ค่าห้อง', exact: true });
  await rentToggle.evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const beforeY = await page.evaluate(() => window.scrollY);
  assert.ok(beforeY >= 500);
  await rentToggle.click();
  await root.locator('.l-it .l-p-ok').first().waitFor();
  const afterY = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(afterY - beforeY) <= 40, `Expected scroll preserved near ${beforeY}, got ${afterY}`);
  const paidBtns = await root.locator('.l-it').first().locator('.l-acts button').allInnerTexts();
  assert.deepEqual(paidBtns, ['แก้ไข', 'ยกเลิกการจ่าย']);
  // 6. Styled Cozy file picker button on backup screen + comfortable padding on ‹ กลับ
  await click('สำรอง / กู้คืน / ลบข้อมูล');
  assert.equal(await root.getByRole('button', { name: 'เลือกไฟล์สำรอง (.json)', exact: true }).count(), 1);
  assert.equal(await root.locator('input[type=file]').evaluate(e => parseFloat(getComputedStyle(e).opacity)), 0);
  const backPad = await root.getByRole('button', { name: '‹ กลับ', exact: true }).evaluate(e => parseFloat(getComputedStyle(e).paddingLeft));
  assert.ok(backPad >= 15, `Expected ‹ กลับ paddingLeft >= 15px, got ${backPad}`);
  await click('‹ กลับ');
  // 7. Clear reserve breakdown hint on Hero card
  assert.match(await root.locator('.l-rhint').innerText(), /บิลรอจ่าย ฿[\d,]+ \+ เป้าออมที่ยังขาด ฿[\d,]+/);
  // 8. Plain-Thai opening balance copy on reconcile screen
  await root.locator('.l-rec').click();
  await root.locator('summary').click();
  const recText = await root.innerText();
  assert.match(recText, /เงินติดกระเป๋าวันเริ่มใช้ \(ไม่บังคับ\)/);
  assert.match(recText, /ใส่เงินเก่าที่มีอยู่แล้วในวันที่เริ่มใช้ เพื่อไม่นับยอดก่อนหน้านั้น/);
  assert.match(recText, /วันที่เริ่มใช้ Vroomi Life/);
  assert.match(recText, /เงินที่มีติดบัญชีวันเริ่มใช้ \(บาท\)/);
  assert.match(recText, /บันทึกเงินตั้งต้น/);
  await click('‹ กลับ');
  // 9. Dark mode paid-bill checkmark contrast (#0b1f16 on #94e2bc, not #fff)
  await page.evaluate(() => document.body.classList.add('dark-mode'));
  await subtab('บิลจริง');
  const chkColor = await root.locator('.l-chk[aria-pressed="true"]').first().evaluate(e => getComputedStyle(e).color);
  assert.equal(chkColor, 'rgb(11, 31, 22)');
  const addPad = await root.getByRole('button', { name: '+ เพิ่มบิล', exact: true }).evaluate(e => parseFloat(getComputedStyle(e).paddingLeft));
  assert.ok(addPad >= 15, `Expected + เพิ่มบิล paddingLeft >= 15px, got ${addPad}`);
});

test('Release V3.1a • 3-step onboarding card shows for first-time users, auto-hides on add or dismiss, and Beta pill sits in header only', async t => {
  const page = await launch(t, true, 320);
  const { root, openLife, click, subtab, fill } = lifeUI(page);
  // Top nav tab stays cleanly ชีวิต (no Beta text or clutter emoji in nav)
  assert.equal(await page.locator('#tab-btn-life').textContent(), 'ชีวิต');
  await openLife();
  // Subtle Beta pill next to header title
  assert.equal(await root.locator('h1 .l-beta').innerText(), 'Beta');
  // 3-step onboarding card visible for first-time user with exact 3 steps
  const guide = root.locator('.l-guide');
  await guide.waitFor();
  const gText = await guide.innerText();
  assert.match(gText, /เริ่มใช้งานง่ายๆ 3 ขั้นตอน/);
  assert.match(gText, /1\) เช็กงบ 4 หมวดในหน้าแผนเดิม/);
  assert.match(gText, /2\) เพิ่มบิลส่วนตัว \(ไม่รวมค่างวดรถ\)/);
  assert.match(gText, /3\) จดรายจ่ายนอกงาน/);
  // Zero horizontal overflow at 320px in Light and Dark Mode
  for (const dark of [false, true]) {
    await page.evaluate(d => document.body.classList.toggle('dark-mode', d), dark);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  }
  // Dismiss persists across reload
  await root.getByRole('button', { name: 'ปิดคำแนะนำเริ่มต้น', exact: true }).click();
  assert.equal(await guide.count(), 0);
  await page.reload();
  await openLife();
  assert.equal(await guide.count(), 0);
  // Fresh context: auto-hides automatically once user adds any bill/income/expense
  const page2 = await launch(t, true, 390);
  const ui2 = lifeUI(page2);
  await ui2.openLife();
  await ui2.root.locator('.l-guide').waitFor();
  await ui2.subtab('จดรายจ่าย');
  await ui2.fill('ชื่อรายการ', 'กาแฟ');
  await ui2.fill('จำนวนเงิน (บาท)', '50');
  await ui2.click('บันทึกรายการ');
  await ui2.root.locator('.l-toast').getByText('บันทึก กาแฟ ฿50 แล้ว').waitFor();
  assert.equal(await ui2.root.locator('.l-guide').count(), 0);
});
