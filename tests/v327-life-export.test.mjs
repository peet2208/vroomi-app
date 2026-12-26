// Targeted Unit Tests for Vroomi V3.2.7 Final Polish:
// - CSV UTF-8 BOM, RFC-4180 escaping, full Formula Injection guard (incl. newline & full-width), pure numeric Excel SUM columns, zero mutation
// - Weekly Cashflow Accounting Reconciliation (Feb 28, Leap Feb 29, 30-day, 31-day incl. days 29-31, refunds, negative profit, empty, verified vs estimated)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statement, post, saveBill, payBill, reconcile, satang } from '../public/vroomi-life.js';
import {
  sanitizeCsvText,
  csvField,
  buildLifeCsv,
  computeWeeklyCashflow,
  computeLifeSummaryMetrics,
  LIFE_PDF_DISCLAIMER
} from '../scripts/life-export.js';

const scope = 'guest';
const month = '2026-10';
const today = '2026-10-31';

function sampleLedger() {
  let data = { version: 1, scope, revision: null, entries: [], bills: [] };
  data = post(data, { kind: 'salary', name: 'เงินเดือนพาร์ทไทม์', date: '2026-10-05', amount: satang('10000'), note: 'โอนเข้าบัญชี' });
  data = post(data, { kind: 'income', name: '=CMD|"/C calc"!A0', date: '2026-10-08', amount: satang('1500'), note: '+SUM(1,2), มี"อัญประกาศ"' });
  data = post(data, { kind: 'income', name: '＝HYPERLINK("http://evil")', date: '2026-10-31', amount: satang('900'), note: '\n=2+2' });
  data = post(data, { kind: 'expected', name: 'โบนัสปลายเดือน', date: '2026-10-31', amount: satang('2000'), note: '' });
  data = saveBill(data, { name: 'ค่าเช่าห้อง', category: 'ที่พัก', amount: satang('4500'), day: 5, start: month, active: true });
  data = saveBill(data, { name: '@ค่าไฟบ้าน', category: 'น้ำไฟเน็ต', amount: satang('1200'), day: 28, start: month, active: true });
  const rentBill = data.bills.find(b => b.versions[0].name === 'ค่าเช่าห้อง');
  data = payBill(data, rentBill.id, month, '2026-10-05', satang('4500'));
  data = post(data, { kind: 'expense', name: '-ข้าวกลางวัน, กาแฟ', category: 'ค่ากินอยู่', date: '2026-10-10', amount: satang('180.50'), note: '[vroomi:sub=ค่ากินอยู่] \tโน้ตลับ' });
  data = post(data, { kind: 'refund', name: 'คืนเงินค่าอาหาร', category: 'ค่ากินอยู่', date: '2026-10-29', amount: satang('250.50'), note: '\rอันตราย' });
  data = post(data, { kind: 'card', name: 'รูดบัตรซื้อของ', date: '2026-10-12', amount: satang('600'), note: 'ผ่อน 0%' });
  data = post(data, { kind: 'deposit', name: 'ออมฉุกเฉิน', date: '2026-10-15', amount: satang('2000'), note: 'แยกเก็บแล้ว' });
  data = post(data, { kind: 'withdraw', name: 'ถอนออมบางส่วน', date: '2026-10-30', amount: satang('500'), note: '' });
  return data;
}

test('V3.2.7 CSV Formula Injection Guard neutralizes =, +, -, @, tab, CR, LF, leading whitespace and full-width equivalents', () => {
  const dangerous = [
    '=SUM(A1:A2)',
    '+1+1',
    '-2+3',
    '@SUM(1,2)',
    '\t=1+1',
    '\r=1+1',
    '\n=1+1',
    '   =HYPERLINK("x")',
    '\u00A0+cmd',
    '\u3000-cmd',
    '＝1+1',
    '＋1+1',
    '－1+1',
    '−1+1',
    '＠SUM(1,2)',
    '  ＝SUM(1,2)'
  ];
  for (const val of dangerous) {
    assert.equal(sanitizeCsvText(val), "'" + val, `Failed to neutralize: ${JSON.stringify(val)}`);
  }
  assert.equal(sanitizeCsvText('ค่าอาหารปกติ'), 'ค่าอาหารปกติ');
  assert.equal(csvField('ข้าว, "ไข่เจียว"'), '"ข้าว, ""ไข่เจียว"""');
  assert.equal(csvField('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
});

test('V3.2.7 Life CSV preserves pure numeric columns for Excel SUM(), neutralizes text only, and never mutates input', () => {
  const data = sampleLedger();
  const snapshotBefore = JSON.stringify(data);
  const days = {
    '2026-10-10': { isoDate: '2026-10-10', netProfit: 8500 },
    '2026-10-31': { isoDate: '2026-10-31', netProfit: -300 }
  };
  const m = statement(data, { days, today, month });
  const { csv, filename, rowCount } = buildLifeCsv(m, month, today);

  assert.equal(JSON.stringify(data), snapshotBefore, 'Export must never mutate input ledger');
  assert.equal(filename, 'vroomi-life-2026-10.csv');
  assert.equal(csv.charCodeAt(0), 0xFEFF, 'CSV must begin with UTF-8 BOM');
  assert.ok(rowCount >= 11);

  // Neutralized untrusted text fields (incl. full-width ＝ and newline \n)
  assert.match(csv, /"'=CMD\|""\/C calc""!A0"/);
  assert.match(csv, /"'＝HYPERLINK\(""http:\/\/evil""\)"/);
  assert.match(csv, /"'\n=2\+2"/);
  assert.match(csv, /"'-ข้าวกลางวัน, กาแฟ"/);
  assert.match(csv, /"'@ค่าไฟบ้าน"/);
  assert.doesNotMatch(csv, /\[vroomi:sub=/);

  // Numeric columns are pure unquoted numbers (including negative outflows) — Excel SUM() compatible!
  const rawBody = csv.slice(1);
  assert.match(rawBody, /,"จ่ายแล้ว",-4500\.00,4500\.00,/);
  assert.match(rawBody, /,"จ่ายแล้ว",-180\.50,,/);
  assert.match(rawBody, /,"คืนเงินแล้ว",250\.50,,/);
  assert.match(rawBody, /,"เลยกำหนด",,1200\.00,/);
  assert.match(rawBody, /,"ฝากออมแล้ว",2000\.00,,/);
  assert.match(rawBody, /,"ถอนออมแล้ว",-500\.00,,/);
  assert.match(rawBody, /,"รับแล้ว",8200\.00,,/);
});

test('V3.2.7 Weekly Cashflow covers all days across Feb (28), Leap Feb (29), 30-day & 31-day months and reconciles 100%', () => {
  const cases = [
    { m: '2026-02', today: '2026-02-28', expectWeeks: 4, expectLastDay: 28, lastDate: '2026-02-28' },
    { m: '2024-02', today: '2024-02-29', expectWeeks: 5, expectLastDay: 29, lastDate: '2024-02-29' },
    { m: '2026-11', today: '2026-11-30', expectWeeks: 5, expectLastDay: 30, lastDate: '2026-11-30' },
    { m: '2026-10', today: '2026-10-31', expectWeeks: 5, expectLastDay: 31, lastDate: '2026-10-31' }
  ];

  for (const tc of cases) {
    let data = { version: 1, scope, revision: null, entries: [], bills: [] };
    data = post(data, { kind: 'income', name: 'งานเสริมต้นเดือน', date: `${tc.m}-03`, amount: satang('1000') });
    data = post(data, { kind: 'expense', name: 'อาหารกลางเดือน', category: 'ค่ากินอยู่', date: `${tc.m}-16`, amount: satang('400') });
    // Entry on final day (28 / 29 / 30 / 31) — must never be truncated!
    data = post(data, { kind: 'income', name: 'งานเสริมปลายเดือน', date: tc.lastDate, amount: satang('750') });
    data = post(data, { kind: 'refund', name: 'เงินคืนปลายเดือน', category: 'ค่ากินอยู่', date: tc.lastDate, amount: satang('600') });
    // Savings & unpaid bill must NEVER enter weekly outflow
    data = post(data, { kind: 'deposit', name: 'ฝากออม', date: tc.lastDate, amount: satang('500') });
    data = saveBill(data, { name: 'บิลค้างจ่าย', category: 'น้ำไฟเน็ต', amount: satang('999'), day: tc.expectLastDay, start: tc.m, active: true });

    const days = {
      [`${tc.m}-02`]: { isoDate: `${tc.m}-02`, netProfit: 1200 },
      [tc.lastDate]: { isoDate: tc.lastDate, netProfit: -250 } // Negative driver profit day
    };
    const stmt = statement(data, { days, today: tc.today, month: tc.m });
    const weekly = computeWeeklyCashflow(stmt, tc.m, tc.today, days);

    assert.equal(weekly.lastDay, tc.expectLastDay);
    assert.equal(weekly.weeks.length, tc.expectWeeks);
    assert.equal(weekly.reconciled, true, `Month ${tc.m} weekly totals must reconcile to statement()`);
    // Total inflow = 1000 + 750 + 1200 - 250 = 2700 baht = 270000 satang
    assert.equal(weekly.totalInflow, stmt.profit + stmt.salary + stmt.income);
    assert.equal(weekly.totalInflow, 270000);
    // Total outflow = 400 - 600 refund = -200 baht = -20000 satang (savings & unpaid bill excluded!)
    assert.equal(weekly.totalOutflow, stmt.expenses);
    assert.equal(weekly.totalOutflow, -20000);
    // Final bucket holds day 28 / 29 / 30 / 31 net figures
    const lastWeek = weekly.weeks[weekly.weeks.length - 1];
    assert.equal(lastWeek.endDay, tc.expectLastDay);
    assert.equal(lastWeek.inflow, satang('750') - satang('250'));
    assert.equal(lastWeek.outflow, -satang('600'));
  }
});

test('V3.2.7 Mobile UAT Reconciliation fixture (฿12,122.70 inflow vs -฿3,677.30 spendable) reconciles 100% from real Life model reserves', () => {
  // Exact Mobile UAT scenario: driver profit ฿12,122.70 logged through Dec 26, zero Life expenses/savings yet,
  // unpaid bills + Life Goal budget reserves = ฿15,800 (e.g. unpaid rent ฿7,000 + unfunded utilities ฿3,800 + saving goal ฿5,000)
  let data = { version: 1, scope, revision: null, entries: [], bills: [] };
  data = saveBill(data, { name: 'ค่าเช่าบ้าน', category: 'ที่พัก', amount: satang('7000'), day: 28, start: '2026-12', active: true });
  const days = {
    '2026-12-03': { isoDate: '2026-12-03', netProfit: 3120.50 },
    '2026-12-10': { isoDate: '2026-12-10', netProfit: 4002.20 },
    '2026-12-18': { isoDate: '2026-12-18', netProfit: 3200.00 },
    '2026-12-24': { isoDate: '2026-12-24', netProfit: 1800.00 }
  };
  const lifeGoal = { home: 7000, utilities: 3800, saving: 5000 };
  const stmt = statement(data, { days, lifeGoal, today: '2026-12-26', month: '2026-12' });
  const metrics = computeLifeSummaryMetrics(stmt, '2026-12', '2026-12-26', days);

  // Exact satang check: 12,122.70 inflow - 15,800.00 reserves = -3,677.30
  assert.equal(metrics.totalInflow, 1212270);
  assert.equal(metrics.reconciliation.recordedMonthNet, 1212270);
  assert.equal(metrics.reconciliation.pendingBillsReserve, 700000);
  assert.equal(metrics.reconciliation.budgetBillsReserve, 380000);
  assert.equal(metrics.reconciliation.savingGoalReserve, 500000);
  assert.equal(metrics.reconciliation.totalReserves, 1580000);
  assert.equal(metrics.netRemaining, -367730);
  assert.equal(metrics.reconciliation.reconciled, true);
  assert.equal(metrics.weekly.reconciled, true);
  assert.equal(metrics.weekly.totalInflow, 1212270);

  // Weekly status classification on Dec 26 (month 2026-12, 31 days):
  // 1-7, 8-14, 15-21 => past; 22-28 => partial (through day 26); 29-31 => future
  assert.deepEqual(
    metrics.weekly.weeks.map(w => w.status),
    ['past', 'past', 'past', 'partial', 'future']
  );
  assert.equal(metrics.weekly.weeks[3].recordedThroughDay, 26);
  assert.equal(metrics.weekly.weeks[4].recordedThroughDay, 0);

  // Driver-friendly proportion chart labels (P2)
  assert.deepEqual(
    metrics.chartParts.map(p => p.label),
    ['บิลประจำที่จ่ายแล้ว', 'ค่าใช้จ่ายในชีวิตประจำวัน', 'เงินออมที่แยกเก็บในเดือน', 'เงินคงเหลือจากรายการที่บันทึก']
  );
});

test('V3.2.7 Life summary handles empty data, negative profit, refunds, and preserves verified vs estimated vs historical status', () => {
  // 1. Empty month
  const emptyData = { version: 1, scope, revision: null, entries: [], bills: [] };
  const emptyStmt = statement(emptyData, { days: {}, today: '2026-12-26', month: '2026-12' });
  const emptyMetrics = computeLifeSummaryMetrics(emptyStmt, '2026-12', '2026-12-26', {});
  assert.equal(emptyMetrics.totalInflow, 0);
  assert.equal(emptyMetrics.paidBillsTotal, 0);
  assert.equal(emptyMetrics.dailyExpenseTotal, 0);
  assert.equal(emptyMetrics.savingsTotal, 0);
  assert.equal(emptyMetrics.weekly.reconciled, true);
  assert.equal(emptyMetrics.reconciliation.reconciled, true);
  assert.equal(emptyMetrics.cashStatus, 'estimated');
  assert.equal(emptyMetrics.netRemainingLabel, 'เงินเหลือใช้โดยประมาณ');

  // 2. Reconciled (verified) cash balance — MUST NOT say "โดยประมาณ"
  const days = { '2026-12-10': { isoDate: '2026-12-10', netProfit: 5000 } };
  let verifiedData = post(structuredClone(emptyData), { kind: 'expense', name: 'อาหาร', category: 'ค่ากินอยู่', date: '2026-12-10', amount: satang('1000') });
  verifiedData = reconcile(verifiedData, days, satang('3800'), '2026-12-26');
  const verifiedStmt = statement(verifiedData, { days, today: '2026-12-26', month: '2026-12' });
  const verifiedMetrics = computeLifeSummaryMetrics(verifiedStmt, '2026-12', '2026-12-26', days);
  assert.equal(verifiedMetrics.cashStatus, 'verified');
  assert.equal(verifiedMetrics.netRemainingLabel, 'เงินสดคงเหลือที่ใช้ได้จริง');
  assert.doesNotMatch(verifiedMetrics.netRemainingLabel, /โดยประมาณ/);
  assert.doesNotMatch(verifiedMetrics.cashStatusBadge, /โดยประมาณ/);
  assert.match(verifiedMetrics.cashStatusBadge, /ยอดจริง/);
  assert.equal(verifiedMetrics.weekly.reconciled, true);
  assert.equal(verifiedMetrics.reconciliation.reconciled, true);
  assert.equal(verifiedMetrics.reconciliation.adjustments, -20000);

  // 3. Historical month — MUST NOT say "โดยประมาณ", and all weeks are past
  const pastStmt = statement(emptyData, { days: {}, today: '2026-12-26', month: '2026-11' });
  const pastMetrics = computeLifeSummaryMetrics(pastStmt, '2026-11', '2026-12-26', {});
  assert.equal(pastMetrics.cashStatus, 'historical');
  assert.doesNotMatch(pastMetrics.netRemainingLabel, /โดยประมาณ/);
  assert.doesNotMatch(pastMetrics.cashStatusBadge, /โดยประมาณ/);
  assert.equal(pastMetrics.reconciliation.reconciled, true);
  assert.ok(pastMetrics.weekly.weeks.every(w => w.status === 'past'));

  assert.match(LIFE_PDF_DISCLAIMER, /ไม่ใช่ Statement ธนาคาร เอกสารรับรองรายได้ หรือหลักฐานการยื่นภาษีอย่างเป็นทางการ/);
});

test('V3.2.7+ Version consistency across index.html, guide.html (#video-top-badge) and sw.js cache busting', () => {
  const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const guideHtml = readFileSync(new URL('../public/guide.html', import.meta.url), 'utf8');
  const swJs = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

  assert.match(indexHtml, /<meta name="vroomi-release" content="v3\.2\.9">/);
  assert.match(indexHtml, /id="vroomi-footer-version"[^>]*>V3\.2\.9</);
  assert.match(guideHtml, /<title>คู่มือการใช้งาน Vroomi V3\.2\.9/);
  assert.match(guideHtml, /<div class="vtb-title">รู้จัก Vroomi V3\.2\.9<\/div>/);
  assert.doesNotMatch(guideHtml, /V3\.2\.8/);
  assert.match(swJs, /const RELEASE = 'v3\.2\.9'/);
  assert.match(swJs, /const BUILD_REV = 'v3\.2\.9-r1'/);
  assert.match(swJs, /LAZY_LIFE_PATHS[\s\S]*staticCache\.delete\(path\)/);
});
