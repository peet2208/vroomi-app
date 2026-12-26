// Vroomi V3.2.8 Synthetic Unit Tests — Driver PDF Accounting & Tax Integrity (P0),
// Life PDF Pagination Guard, CSS Scope Isolation, and Version Consistency.
// Strictly synthetic fixtures only — zero real user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { driverNet } from '../public/vroomi-life.js';

const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const guideHtml = readFileSync(new URL('../public/guide.html', import.meta.url), 'utf8');
const swJs = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const lifeCss = readFileSync(new URL('../public/vroomi-life.css', import.meta.url), 'utf8');

function extract(src, a, b) {
  const i = src.indexOf(a);
  const j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error(`Missing marker: ${a} .. ${b}`);
  return src.slice(i, j);
}

function loadDriverReportApi() {
  const code =
    extract(indexHtml, '// BEGIN PLUS001 FINANCE HELPERS', '// END PLUS001 FINANCE HELPERS') + '\n' +
    extract(indexHtml, '// BEGIN PLUS002 COACH HELPERS', '// END PLUS002 COACH HELPERS') + '\n' +
    extract(indexHtml, '// BEGIN PLUS003 REPORT HELPERS', '// END PLUS003 REPORT HELPERS') + '\n' +
    extract(indexHtml, '// BEGIN PLUS003 PRINT UI', '// END PLUS003 PRINT UI') +
    '\nreturn { buildPlusReport, plusReportToday, plusReportRange, plusReportSelection, buildDriverExecutiveModel, formatPlusReportDate };';
  return new Function(code)();
}

const api = loadDriverReportApi();

function makeShift(isoDate, overrides = {}) {
  const payout = overrides.payout ?? 1000;
  const tip = overrides.tip ?? 0;
  const energyCost = overrides.energyCost ?? 150;
  const extra = overrides.extra ?? 50;
  const wearCost = overrides.wearCost ?? 40;
  const cashFlow = overrides.cashFlow ?? Number((payout + tip - energyCost - extra).toFixed(2));
  const net = overrides.net ?? Number((cashFlow - wearCost).toFixed(2));
  return {
    isoDate,
    platform: overrides.platform ?? 'Grab',
    mode: overrides.mode ?? 'bill',
    payout,
    tip,
    km: overrides.km ?? 100,
    hours: overrides.hours ?? 5,
    energyCost,
    extra,
    wearCost,
    cashFlow,
    net,
    ...overrides
  };
}

function makeQuick(isoDate, extra = 75, note = 'ทางด่วน') {
  return {
    isoDate,
    entryType: 'expense',
    payout: 0,
    tip: 0,
    km: 0,
    hours: 0,
    energyCost: 0,
    extra,
    wearCost: 0,
    cashFlow: -extra,
    net: -extra,
    note
  };
}

test('V3.2.8 Driver PDF: multi-shift same day + quick expense + daily fixed/reserve applied ONCE and matches Life driverNet to exact satang', () => {
  const d1 = '2026-12-03';
  const d2 = '2026-12-10';
  const d3 = '2026-12-22'; // partial week when today = 2026-12-26
  const records = [
    makeShift(d1, {
      payout: 1200.50, tip: 45.25, energyCost: 180.00, extra: 40.00, wearCost: 60.00, km: 95, mode: 'bill',
      plusFinance: { version: 1, grossSatang: 150000, platformFeeSatang: 25450, withholdingSatang: 4500 }
    }),
    makeShift(d1, { payout: 950.00, tip: 20.00, energyCost: 140.50, extra: 30.00, wearCost: 50.00, km: 80, mode: 'auto' }),
    makeQuick(d1, 55.25),
    makeShift(d2, { payout: 1400.00, tip: 0, energyCost: 210.00, extra: 0, wearCost: 70.00, km: 115, mode: 'bill' }),
    makeQuick('2026-12-15', 85.00), // quick-only day (no shift => fixed/reserve MUST NOT apply!)
    makeShift(d3, { payout: 800.00, tip: 30.00, energyCost: 110.00, extra: 20.00, wearCost: 40.00, km: 65, mode: 'auto' })
  ];
  const fixed = { [d1]: 350, [d2]: 350, '2026-12-15': 350, [d3]: 350 };
  const reserves = { [d1]: 30, [d2]: 30, '2026-12-15': 30, [d3]: 30 };
  const today = '2026-12-26';
  const range = api.plusReportRange('month', today, '2026-12');
  const selection = api.plusReportSelection(records, range);
  const r = api.buildPlusReport(selection.records, fixed, range.label, reserves);
  const m = api.buildDriverExecutiveModel(selection, r, range, today, 'month', fixed, reserves);

  assert.equal(m.isComplete, true);
  assert.equal(m.reconciled, true, 'Executive model must reconcile 100% to exact integer satang');
  // Fixed & reserve applied ONCE per driving day (d1, d2, d3 = 3 days, NEVER twice on d1, NEVER on quick-only Dec 15)
  assert.equal(m.fixedSatang, 105000, '3 driving days x 350 = 1,050.00');
  assert.equal(m.reserveSatang, 9000, '3 driving days x 30 = 90.00');
  // Income = (1200.50+45.25) + (950+20) + 1400 + (800+30) = 4445.75
  assert.equal(m.incomeSatang, 444575);
  // Energy = 180 + 140.50 + 210 + 110 = 640.50 (bill 390 + est 250.50)
  assert.equal(m.energyBillSatang, 39000);
  assert.equal(m.energyEstSatang, 25050);
  assert.equal(m.energySatang, 64050);
  // Extras = 40 + 30 + 55.25 + 85 + 20 = 230.25 (quick counted ONCE)
  assert.equal(m.extraSatang, 23025);
  // Wear = 60 + 50 + 70 + 40 = 220.00
  assert.equal(m.wearSatang, 22000);
  // Book cost = 640.50 + 230.25 + 1050 + 90 + 220 = 2230.75 (WHT & platform fee NOT double deducted!)
  assert.equal(m.bookCostSatang, 223075);
  // Net = 4445.75 - 2230.75 = 2215.00
  assert.equal(m.netSatang, 221500);
  assert.equal(m.bucketIncomeSum, m.incomeSatang);
  assert.equal(m.bucketCostSum, m.bookCostSatang);
  assert.equal(m.bucketNetSum, m.netSatang);

  // Verify exact satang match with Vroomi Life driverNet() adapter
  const lifeDays = [
    { isoDate: d1, netProfit: (1245.75 - 180 - 40 - 60) + (970 - 140.50 - 30 - 50) - 55.25 - 350 - 30 },
    { isoDate: d2, netProfit: 1400 - 210 - 70 - 350 - 30 },
    { isoDate: '2026-12-15', netProfit: -85 },
    { isoDate: d3, netProfit: 830 - 110 - 20 - 40 - 350 - 30 }
  ];
  const lifeSum = [...driverNet(lifeDays).values()].reduce((s, v) => s + v, 0);
  assert.equal(m.netSatang, lifeSum, 'Driver PDF profit must equal Life driverNet to the exact satang');

  // Partial tax coverage preserved explicitly (1/4 shifts)
  assert.equal(r.gross.known, 1);
  assert.equal(r.gross.total, 4);
  assert.equal(r.wht.known, 1);
  assert.equal(r.wht.total, 4);

  // Weekly buckets for Dec 2026 on Dec 26: 3 past, 1 partial (through 26), 1 future (29-31)
  assert.deepEqual(m.buckets.map(b => b.status), ['past', 'past', 'past', 'partial', 'future']);
  assert.equal(m.buckets[3].recordedThroughDay, 26);
  assert.equal(m.buckets[4].label, 'วันที่ 29–31');
  // Estimated cost badge explicitly names estimated energy & wear
  assert.match(m.statusBadge, /พลังงานกะไว้/);
  assert.match(m.statusBadge, /ค่าเสื่อมประมาณการ/);
});

test('V3.2.8 Driver PDF: loss/negative profit, zero income, empty data, and actual-only energy badge', () => {
  const today = '2026-12-26';
  const range = api.plusReportRange('month', today, '2026-12');

  // 1. Loss scenario (income 500, costs 950 => net -450, margin -90.0%, never clamped to 0!)
  const lossLogs = [makeShift('2026-12-05', { payout: 500, tip: 0, energyCost: 400, extra: 200, wearCost: 0, mode: 'bill' })];
  const lossSel = api.plusReportSelection(lossLogs, range);
  const lossR = api.buildPlusReport(lossSel.records, { '2026-12-05': 350 }, range.label, {});
  const lossM = api.buildDriverExecutiveModel(lossSel, lossR, range, today, 'month', { '2026-12-05': 350 }, {});
  assert.equal(lossM.netSatang, -45000);
  assert.equal(lossM.marginPct, -90);
  assert.equal(lossM.reconciled, true);
  assert.equal(lossM.statusTone, 'is-actual', 'Bill-only with 0 wear/reserve must show actual cost badge');
  assert.equal(lossM.statusBadge, 'ต้นทุนตามบิลและที่บันทึกจริง');

  // 2. Zero income (payout = 0, tip = 0 => marginPct === null, NEVER NaN/Infinity!)
  const zeroLogs = [makeShift('2026-12-06', { payout: 0, tip: 0, energyCost: 120, extra: 30, wearCost: 0, mode: 'bill' })];
  const zeroSel = api.plusReportSelection(zeroLogs, range);
  const zeroR = api.buildPlusReport(zeroSel.records, {}, range.label, {});
  const zeroM = api.buildDriverExecutiveModel(zeroSel, zeroR, range, today, 'month', {}, {});
  assert.equal(zeroM.incomeSatang, 0);
  assert.equal(zeroM.netSatang, -15000);
  assert.equal(zeroM.marginPct, null, 'Margin must be null (render as —) when income <= 0');
  assert.equal(zeroM.reconciled, true);

  // 3. Empty data
  const emptySel = api.plusReportSelection([], range);
  const emptyR = api.buildPlusReport(emptySel.records, {}, range.label, {});
  const emptyM = api.buildDriverExecutiveModel(emptySel, emptyR, range, today, 'month', {}, {});
  assert.equal(emptyM.isEmpty, true);
  assert.equal(emptyM.netSatang, null);
  assert.equal(emptyM.marginPct, null);
  assert.equal(emptyM.statusTone, 'is-muted');
});

test('V3.2.8 Driver PDF: month lengths 28 / 29 (leap) / 30 / 31 + 7d + year buckets reconcile 100%', () => {
  const cases = [
    { ym: '2026-02', today: '2026-02-28', last: 28, expectCount: 4 },
    { ym: '2024-02', today: '2024-02-29', last: 29, expectCount: 5 },
    { ym: '2026-11', today: '2026-11-30', last: 30, expectCount: 5 },
    { ym: '2026-12', today: '2026-12-31', last: 31, expectCount: 5 }
  ];
  for (const tc of cases) {
    const lastIso = `${tc.ym}-${String(tc.last).padStart(2, '0')}`;
    const logs = [
      makeShift(`${tc.ym}-02`, { payout: 1000, energyCost: 150, extra: 50, wearCost: 50 }),
      makeShift(lastIso, { payout: 1300.50, tip: 25.25, energyCost: 200.75, extra: 25, wearCost: 50 })
    ];
    const range = api.plusReportRange('month', tc.today, tc.ym);
    const sel = api.plusReportSelection(logs, range);
    const r = api.buildPlusReport(sel.records, {}, range.label, {});
    const m = api.buildDriverExecutiveModel(sel, r, range, tc.today, 'month', {}, {});
    assert.equal(m.buckets.length, tc.expectCount, `Month ${tc.ym} bucket count`);
    assert.equal(m.chartSpanNote, `ครอบคลุมวันที่ 1–${tc.last}`);
    assert.equal(m.reconciled, true, `Month ${tc.ym} must reconcile to exact satang`);
    assert.equal(m.buckets.at(-1).income, 132575, `Final day ${lastIso} must never be truncated`);
  }

  // 7d & year periods
  const today = '2026-12-26';
  const yLogs = [
    makeShift('2026-01-15', { payout: 1500, energyCost: 200, extra: 50, wearCost: 50 }),
    makeShift('2026-12-24', { payout: 1800, energyCost: 250, extra: 50, wearCost: 50 })
  ];
  const r7 = api.plusReportRange('7d', today);
  const s7 = api.plusReportSelection(yLogs, r7);
  const m7 = api.buildDriverExecutiveModel(s7, api.buildPlusReport(s7.records, {}, r7.label, {}), r7, today, '7d', {}, {});
  assert.equal(m7.buckets.length, 7);
  assert.equal(m7.reconciled, true);

  const rY = api.plusReportRange('year', today, '', '2026');
  const sY = api.plusReportSelection(yLogs, rY);
  const mY = api.buildDriverExecutiveModel(sY, api.buildPlusReport(sY.records, {}, rY.label, {}), rY, today, 'year', {}, {});
  assert.equal(mY.buckets.length, 12);
  assert.equal(mY.buckets[11].status, 'partial');
  assert.equal(mY.reconciled, true);
});

test('V3.2.8 CSS Scope Isolation (Driver PDF vs Life PDF) and Version Consistency (V3.2.8)', () => {
  // Driver PDF CSS uses #plus-print-sheet + @page vroomiReport only
  assert.match(indexHtml, /@page vroomiReport\{size:A4 portrait/);
  assert.match(indexHtml, /body\.vroomi-plus-print #plus-print-sheet\{page:vroomiReport;display:block!important/);
  assert.doesNotMatch(indexHtml, /#life-print-sheet/);

  // Life PDF CSS uses #life-print-sheet + @page vroomiLifeReport only + pagination guards
  assert.match(lifeCss, /@page vroomiLifeReport\{size:A4 portrait/);
  assert.match(lifeCss, /#life-print-sheet \.lp-table thead\{display:table-header-group;break-after:avoid/);
  assert.match(lifeCss, /#life-print-sheet \.lp-table tbody tr:first-child\{break-before:avoid/);
  assert.doesNotMatch(lifeCss, /#plus-print-sheet/);

  // Driver PDF Page 2 Thai-ascender bleed guard & Muted Honey Gold installment card tokens
  assert.match(indexHtml, /#plus-print-sheet \.dp-page-break\{break-before:page;page-break-before:always;margin-top:0;padding-top:9pt\}/);
  assert.match(indexHtml, /background: #F6EFDD !important;/);
  assert.match(indexHtml, /border-color: #D9C79B !important;/);
  assert.match(indexHtml, /background: #29261C !important;/);
  assert.match(indexHtml, /border-color: #75643C !important;/);
  assert.match(indexHtml, /color: #E4C88B !important;/);
  assert.match(indexHtml, /ประมาณการค่าเสื่อมรถสะสม /);
  assert.doesNotMatch(indexHtml, /กันเงินค่าเสื่อมรถไว้แล้วทั้งหมด/);

  // Version consistency V3.2.8 across index.html, guide.html (#video-top-badge), sw.js
  assert.match(indexHtml, /<meta name="vroomi-release" content="v3\.2\.8">/);
  assert.match(indexHtml, /id="vroomi-footer-version"[^>]*>V3\.2\.8</);
  assert.match(guideHtml, /<title>คู่มือการใช้งาน Vroomi V3\.2\.8/);
  assert.match(guideHtml, /<div class="vtb-title">รู้จัก Vroomi V3\.2\.8<\/div>/);
  assert.doesNotMatch(guideHtml, /V3\.2\.7/);
  assert.match(swJs, /const RELEASE = 'v3\.2\.8'/);
  assert.match(swJs, /const BUILD_REV = 'v3\.2\.8-r2'/);
  assert.match(swJs, /const PREVIOUS_RELEASE = 'v3\.2\.7'/);
});
