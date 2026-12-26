// Targeted Unit Tests for Vroomi V3.2.7: Life CSV Export (UTF-8 BOM + Formula Injection Guard) & Life Summary Metrics
import test from 'node:test';
import assert from 'node:assert/strict';
import { statement, post, saveBill, payBill, satang } from '../public/vroomi-life.js';
import {
  sanitizeCsvText,
  csvField,
  buildLifeCsv,
  computeLifeSummaryMetrics,
  LIFE_PDF_DISCLAIMER
} from '../scripts/life-export.js';

const scope = 'guest';
const month = '2026-12';
const today = '2026-12-26';

function sampleLedger() {
  let data = { version: 1, scope, revision: null, entries: [], bills: [] };
  // Extra income & salary & expected
  data = post(data, { kind: 'salary', name: 'เงินเดือนพาร์ทไทม์', date: '2026-12-05', amount: satang('10000'), note: 'โอนเข้าบัญชี' });
  data = post(data, { kind: 'income', name: '=CMD|"/C calc"!A0', date: '2026-12-08', amount: satang('1500'), note: '+SUM(1,2), มี"อัญประกาศ"' });
  data = post(data, { kind: 'expected', name: 'โบนัสปลายเดือน', date: '2026-12-30', amount: satang('2000'), note: '' });
  // Recurring bills: 1 paid, 1 unpaid
  data = saveBill(data, { name: 'ค่าเช่าห้อง', category: 'ที่พัก', amount: satang('4500'), day: 5, start: month, active: true });
  data = saveBill(data, { name: '@ค่าไฟบ้าน', category: 'น้ำไฟเน็ต', amount: satang('1200'), day: 28, start: month, active: true });
  const rentBill = data.bills.find(b => b.versions[0].name === 'ค่าเช่าห้อง');
  data = payBill(data, rentBill.id, month, '2026-12-05', satang('4500'));
  // Daily expenses, refund, card memo, savings
  data = post(data, { kind: 'expense', name: '-ข้าวกลางวัน, กาแฟ', category: 'ค่ากินอยู่', date: '2026-12-10', amount: satang('180.50'), note: '[vroomi:sub=ค่ากินอยู่] \tโน้ตลับ' });
  data = post(data, { kind: 'refund', name: 'คืนเงินค่าอาหาร', category: 'ค่ากินอยู่', date: '2026-12-11', amount: satang('30.50'), note: '\rอันตราย' });
  data = post(data, { kind: 'card', name: 'รูดบัตรซื้อของ', date: '2026-12-12', amount: satang('600'), note: 'ผ่อน 0%' });
  data = post(data, { kind: 'deposit', name: 'ออมฉุกเฉิน', date: '2026-12-15', amount: satang('2000'), note: 'แยกเก็บแล้ว' });
  data = post(data, { kind: 'withdraw', name: 'ถอนออมบางส่วน', date: '2026-12-20', amount: satang('500'), note: '' });
  return data;
}

test('V3.2.7 CSV Formula Injection Guard neutralizes =, +, -, @, tab, CR and leading whitespace formulas', () => {
  assert.equal(sanitizeCsvText('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvText('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvText('-2+3'), "'-2+3");
  assert.equal(sanitizeCsvText('@SUM(1,2)'), "'@SUM(1,2)");
  assert.equal(sanitizeCsvText('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeCsvText('\r=1+1'), "'\r=1+1");
  assert.equal(sanitizeCsvText('   =HYPERLINK("x")'), '\'   =HYPERLINK("x")');
  assert.equal(sanitizeCsvText('ค่าอาหารปกติ'), 'ค่าอาหารปกติ');

  // RFC-4180 quote and comma escaping
  assert.equal(csvField('ข้าว, "ไข่เจียว"'), '"ข้าว, ""ไข่เจียว"""');
  assert.equal(csvField('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
});

test('V3.2.7 Life CSV includes UTF-8 BOM, all real categories, strips internal sub tags, and separates unpaid bills', () => {
  const data = sampleLedger();
  const days = { '2026-12-10': { isoDate: '2026-12-10', netProfit: 8500 } };
  const m = statement(data, { days, today, month });
  const { csv, filename, rowCount } = buildLifeCsv(m, month, today);

  assert.equal(filename, 'vroomi-life-2026-12.csv');
  assert.equal(csv.charCodeAt(0), 0xFEFF, 'CSV must begin with UTF-8 BOM');
  assert.ok(rowCount >= 10, 'All monthly entries, unpaid bills, and driver bridge included');

  // Formula injection neutralized in generated CSV
  assert.match(csv, /"'=CMD\|""\/C calc""!A0"/);
  assert.match(csv, /"'\+SUM\(1,2\), มี""อัญประกาศ"""/);
  assert.match(csv, /"'-ข้าวกลางวัน, กาแฟ"/);
  assert.match(csv, /"'@ค่าไฟบ้าน"/);
  assert.match(csv, /"'\tโน้ตลับ"/);
  assert.match(csv, /"'\rอันตราย"/);

  // Internal [vroomi:sub=...] prefix must never leak into exported CSV
  assert.doesNotMatch(csv, /\[vroomi:sub=/);

  // Unpaid bill (@ค่าไฟบ้าน) must have empty actual cash column and 1200.00 in planned column
  const lines = csv.slice(1).split('\r\n');
  const unpaidLine = lines.find(l => l.includes("'@ค่าไฟบ้าน"));
  assert.ok(unpaidLine, 'Unpaid bill row must exist');
  assert.match(unpaidLine, /,"รอจ่าย",,1200\.00,/);

  // Paid bill (ค่าเช่าห้อง) must have -4500.00 in actual cash column and 4500.00 in planned column
  const paidLine = lines.find(l => l.includes('"ค่าเช่าห้อง"'));
  assert.ok(paidLine, 'Paid bill row must exist');
  assert.match(paidLine, /,"จ่ายแล้ว",-4500\.00,4500\.00,/);

  // Savings deposit & withdraw present under เงินออม
  assert.ok(lines.some(l => l.includes('"เงินออม"') && l.includes('"ฝากออมแล้ว",2000.00')));
  assert.ok(lines.some(l => l.includes('"เงินออม"') && l.includes('"ถอนออมแล้ว",-500.00')));

  // Driver profit 1-line bridge present
  assert.ok(lines.some(l => l.includes('"กำไรสุทธิจากการขับรถ"') && l.includes(',8500.00,')));
});

test('V3.2.7 Life summary metrics preserve vroomi-life.js Single Source of Truth with zero double deduction', () => {
  const data = sampleLedger();
  const days = { '2026-12-10': { isoDate: '2026-12-10', netProfit: 8500 } };
  const m = statement(data, { days, today, month });
  const metrics = computeLifeSummaryMetrics(m, month, today);

  // Total inflow = 8,500 driver + 10,000 salary + 1,500 extra = 20,000 baht (2,000,000 satang)
  assert.equal(metrics.totalInflow, 2000000);
  // Paid bills = 4,500 baht (450,000 satang) — unpaid @ค่าไฟบ้าน (1,200) NOT counted as paid out
  assert.equal(metrics.paidBillsTotal, 450000);
  assert.equal(metrics.paidBillItems.length, 1);
  assert.equal(metrics.unpaidBillItems.length, 1);
  assert.equal(metrics.unpaidBillsTotal, 120000);
  // Daily expenses = 180.50 - 30.50 refund = 150.00 baht (15,000 satang); card memo 600 NOT counted
  assert.equal(metrics.dailyExpenseTotal, 15000);
  assert.equal(metrics.paidBillsTotal + metrics.dailyExpenseTotal, m.expenses);
  // Savings separated from expenses = 2,000 - 500 = 1,500 baht (150,000 satang)
  assert.equal(metrics.savingsTotal, 150000);
  assert.equal(metrics.netRemaining, m.cash.raw);

  // Disclaimer text matches CEO requirement
  assert.match(LIFE_PDF_DISCLAIMER, /ไม่ใช่ Statement ธนาคาร เอกสารรับรองรายได้ หรือหลักฐานการยื่นภาษีอย่างเป็นทางการ/);
});
