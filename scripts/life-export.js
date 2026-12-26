// Vroomi Life V3.2.7 — Pure Client-Side CSV Export (Free) & A4 Print Summary (Plus)
// Single Source of Truth: consumes statement() output from public/vroomi-life.js without mutating formulas.
import { categories, dueDate, types } from '../public/vroomi-life.js';
import { splitLifeNote } from './life-voice-parser.js';

export const LIFE_PDF_DISCLAIMER =
  'จัดทำจากข้อมูลที่ผู้ใช้บันทึกด้วยตนเองใน Vroomi เพื่อใช้วางแผนการเงินส่วนบุคคล ไม่ใช่ Statement ธนาคาร เอกสารรับรองรายได้ หรือหลักฐานการยื่นภาษีอย่างเป็นทางการ';

const NS = 'http://www.w3.org/2000/svg';

export function formatThaiDate(iso) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function formatThaiMonth(month) {
  return new Date(month + '-01T00:00:00Z').toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    month: 'long',
    year: 'numeric'
  });
}

export function formatBaht(satangVal) {
  const n = Number(satangVal) || 0;
  const frac = Math.abs(n) % 100 === 0 ? 0 : 2;
  return (n < 0 ? '-฿' : '฿') + (Math.abs(n) / 100).toLocaleString('th-TH', {
    minimumFractionDigits: frac,
    maximumFractionDigits: frac
  });
}

function satangDecimal(n) {
  return ((Number(n) || 0) / 100).toFixed(2);
}

/**
 * Neutralize spreadsheet CSV Formula Injection (=, +, -, @, \t, \r and leading whitespace before =,+,-,@).
 */
export function sanitizeCsvText(value) {
  const s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s) || /^[\s]+[=+\-@]/.test(s)) {
    return "'" + s;
  }
  return s;
}

export function csvField(value) {
  const safe = sanitizeCsvText(value);
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function computeLifeSummaryMetrics(m, month, today) {
  const startDate = month + '-01';
  const endDate = month === today.slice(0, 7) ? today : dueDate(month, 31);
  const totalInflow = m.profit + m.salary + m.income;

  let paidBillsTotal = 0;
  for (const r of m.actual) {
    if (r.kind === 'payment') paidBillsTotal += r.amount;
  }
  // m.expenses === paidBillsTotal + (expense - refund) from vroomi-life.js (no double deduction)
  const dailyExpenseTotal = m.expenses - paidBillsTotal;
  const savingsTotal = m.savings;
  const netRemaining = m.cash ? m.cash.raw : m.balance;
  const netRemainingLabel = m.cash ? m.cash.label : 'ยอดเงินเหลือใช้สุทธิประจำเดือน';

  const allBills = [
    ...m.carry.map(b => ({ ...b, isCarry: true })),
    ...m.bills.map(b => ({ ...b, isCarry: false }))
  ];
  const paidBillItems = allBills.filter(b => Boolean(b.paid));
  const unpaidBillItems = allBills.filter(b => !b.paid && b.version.active);

  const categoryRows = categories
    .map(cat => ({ category: cat, amount: m.byCategory[cat] || 0 }))
    .filter(item => item.amount !== 0);

  const chartParts = [
    { id: 'bills', label: 'บิลประจำที่จ่ายแล้ว', amount: Math.max(0, paidBillsTotal), color: '#175438' },
    { id: 'daily', label: 'ค่ากินอยู่ประจำวัน', amount: Math.max(0, dailyExpenseTotal), color: '#489b75' },
    { id: 'savings', label: 'เงินออมที่แยกเก็บแล้ว', amount: Math.max(0, savingsTotal), color: '#d5a855' }
  ];
  const allocated = chartParts.reduce((s, p) => s + p.amount, 0);
  const retainedCash = Math.max(0, totalInflow - allocated);
  if (retainedCash > 0) {
    chartParts.push({ id: 'remain', label: 'คงเหลือในเดือน', amount: retainedCash, color: '#9cc8b1' });
  }
  const chartBase = Math.max(totalInflow, allocated, 1);

  return {
    month,
    today,
    startDate,
    endDate,
    dateRangeThai: `${formatThaiDate(startDate)} – ${formatThaiDate(endDate)}`,
    monthThai: formatThaiMonth(month),
    createdThai: formatThaiDate(today),
    totalInflow,
    driverProfit: m.profit,
    salaryTotal: m.salary,
    extraIncomeTotal: m.income,
    expectedSalaryTotal: m.expected,
    paidBillsTotal,
    dailyExpenseTotal,
    expensesTotal: m.expenses,
    savingsTotal,
    netRemaining,
    netRemainingLabel,
    allBills,
    paidBillItems,
    unpaidBillItems,
    unpaidBillsTotal: m.outstanding,
    categoryRows,
    chartParts,
    chartBase
  };
}

/**
 * Build RFC-4180 UTF-8 BOM CSV for the selected month in Vroomi Life (Free forever, 100% local).
 */
export function buildLifeCsv(m, month, today) {
  const metrics = computeLifeSummaryMetrics(m, month, today);
  const headers = [
    'วันที่',
    'กลุ่มรายการ',
    'ประเภท',
    'ชื่อรายการ',
    'หมวดหมู่',
    'สถานะ',
    'ยอดเงินจริง (บาท)',
    'ยอดตามแผนบิล (บาท)',
    'หมายเหตุ'
  ];

  const rows = [];

  // 1. Driver profit bridge (1 summary inflow line if non-zero)
  if (m.profit !== 0) {
    rows.push({
      sortDate: metrics.endDate,
      order: 0,
      cols: [
        csvField(metrics.endDate),
        csvField('รายได้เข้าชีวิต'),
        csvField('กำไรสุทธิจากการขับรถ'),
        csvField('กำไรสุทธิจากการขับรถ (ซิงก์อัตโนมัติ)'),
        csvField(''),
        csvField('รับแล้ว'),
        satangDecimal(m.profit),
        '',
        csvField('สรุป 1 บรรทัดจากสมุดขับรถ')
      ]
    });
  }

  // 2. Actual monthly entries (extra income, salary, paid bills, daily expenses, refunds, card memos, savings)
  for (const r of m.actual) {
    if (r.kind === 'opening' || r.kind === 'adjust') continue;
    const cleanNote = splitLifeNote(r.note || '').text;
    let group = 'รายจ่ายประจำวัน';
    let status = 'จ่ายแล้ว';
    let actualVal = '';
    let plannedVal = '';

    if (['salary', 'income', 'freelance', 'other'].includes(r.kind)) {
      group = 'รายได้เสริม';
      status = 'รับแล้ว';
      actualVal = satangDecimal(r.amount);
    } else if (r.kind === 'expected') {
      group = 'รายได้เสริม';
      status = 'รอรับ';
      plannedVal = satangDecimal(r.amount);
    } else if (r.kind === 'payment') {
      group = 'บิลประจำ';
      status = 'จ่ายแล้ว';
      actualVal = satangDecimal(-r.amount);
      plannedVal = satangDecimal(r.planned);
    } else if (r.kind === 'expense') {
      group = 'รายจ่ายประจำวัน';
      status = 'จ่ายแล้ว';
      actualVal = satangDecimal(-r.amount);
    } else if (r.kind === 'refund') {
      group = 'รายจ่ายประจำวัน';
      status = 'คืนเงินแล้ว';
      actualVal = satangDecimal(r.amount);
    } else if (r.kind === 'card') {
      group = 'รายจ่ายประจำวัน';
      status = 'ช่วยจำ (ไม่หักเงินสด)';
      plannedVal = satangDecimal(r.amount);
    } else if (r.kind === 'deposit') {
      group = 'เงินออม';
      status = 'ฝากออมแล้ว';
      actualVal = satangDecimal(r.amount);
    } else if (r.kind === 'withdraw') {
      group = 'เงินออม';
      status = 'ถอนออมแล้ว';
      actualVal = satangDecimal(-r.amount);
    }

    rows.push({
      sortDate: r.date,
      order: 1,
      cols: [
        csvField(r.date),
        csvField(group),
        csvField(types[r.kind] || r.kind),
        csvField(r.name),
        csvField(r.kind === 'deposit' || r.kind === 'withdraw' ? 'เงินออม' : (r.category || '')),
        csvField(status),
        actualVal,
        plannedVal,
        csvField(cleanNote)
      ]
    });
  }

  // 3. Unpaid active bills for this month (+ carried unpaid bills) — clearly kept out of actual cash column
  for (const b of metrics.unpaidBillItems) {
    const carryNote = b.isCarry ? `ค้างจาก ${formatThaiMonth(b.month)}` : 'ยังไม่จ่ายจริง (ไม่นับเป็นเงินออก)';
    rows.push({
      sortDate: b.due,
      order: 2,
      cols: [
        csvField(b.due),
        csvField('บิลประจำ'),
        csvField('บิลประจำ'),
        csvField(b.version.name),
        csvField(b.version.category || ''),
        csvField(b.status),
        '',
        satangDecimal(b.version.amount),
        csvField(carryNote)
      ]
    });
  }

  rows.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.order - b.order);
  const lines = [headers.map(csvField).join(','), ...rows.map(r => r.cols.join(','))];
  return {
    csv: '\uFEFF' + lines.join('\r\n'),
    filename: `vroomi-life-${month}.csv`,
    rowCount: rows.length
  };
}

function mk(doc, tag, cls, txt) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
}

function mkSvg(doc, tag, attrs = {}, txt) {
  const n = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (txt != null) n.textContent = txt;
  return n;
}

function buildStaticProportionSvg(doc, metrics) {
  const W = 640;
  const barX = 16;
  const barY = 14;
  const barW = W - 32;
  const barH = 26;
  const parts = metrics.chartParts;
  const total = parts.reduce((s, p) => s + p.amount, 0);
  const rowH = 24;
  const H = barY + barH + 18 + parts.length * rowH + 8;

  const svg = mkSvg(doc, 'svg', {
    viewBox: `0 0 ${W} ${H}`,
    width: '100%',
    role: 'img',
    'aria-label': 'กราฟสัดส่วนรายจ่ายและเงินออม',
    class: 'lp-svg-chart'
  });

  // Track background
  svg.append(mkSvg(doc, 'rect', {
    x: barX, y: barY, width: barW, height: barH, rx: 8, fill: '#ece4d8'
  }));

  if (total > 0) {
    let curX = barX;
    for (const part of parts) {
      if (part.amount <= 0) continue;
      const segW = Math.max(3, (part.amount / total) * barW);
      const clippedW = Math.min(segW, barX + barW - curX);
      if (clippedW <= 0) break;
      svg.append(mkSvg(doc, 'rect', {
        x: curX.toFixed(1),
        y: barY,
        width: clippedW.toFixed(1),
        height: barH,
        rx: 4,
        fill: part.color
      }));
      curX += clippedW;
    }
  } else {
    svg.append(mkSvg(doc, 'text', {
      x: W / 2,
      y: barY + 17,
      'text-anchor': 'middle',
      fill: '#75685c',
      'font-size': 12
    }, 'ยังไม่มีรายการรายจ่ายหรือเงินออมในเดือนนี้'));
  }

  parts.forEach((part, idx) => {
    const y = barY + barH + 28 + idx * rowH;
    const pct = total > 0 ? Math.round((part.amount / total) * 100) : 0;
    svg.append(mkSvg(doc, 'circle', { cx: barX + 7, cy: y - 4, r: 5.5, fill: part.color }));
    svg.append(mkSvg(doc, 'text', {
      x: barX + 20, y, fill: '#2e261f', 'font-size': 12.5, 'font-weight': 600
    }, part.label));
    svg.append(mkSvg(doc, 'text', {
      x: W - barX, y, 'text-anchor': 'end', fill: '#175438', 'font-size': 12.5, 'font-weight': 700
    }, `${formatBaht(part.amount)} (${pct}%)`));
  });

  return svg;
}

/**
 * Populate #life-print-sheet with the Cozy Emerald A4 "สรุปชีวิตการเงิน" layout.
 * Zero innerHTML — 100% safe DOM node creation.
 */
export function renderLifePrintSheet(container, m, month, today, options = {}) {
  const includeTransactions = Boolean(options.includeTransactions);
  const includeNotes = Boolean(options.includeNotes);
  const doc = container.ownerDocument;
  const metrics = computeLifeSummaryMetrics(m, month, today);

  container.replaceChildren();

  // 1. Header Banner (Cozy Emerald)
  const header = mk(doc, 'header', 'lp-header');
  const hLeft = mk(doc, 'div', 'lp-hleft');
  hLeft.append(
    mk(doc, 'div', 'lp-brand', 'Vroomi Life · สรุปชีวิตการเงิน'),
    mk(doc, 'div', 'lp-period', `ช่วงวันที่: ${metrics.dateRangeThai} (เวลาไทย)`),
    mk(doc, 'div', 'lp-meta', `ประจำเดือน ${metrics.monthThai} · จัดทำเมื่อ ${metrics.createdThai}`)
  );
  const hRight = mk(doc, 'div', 'lp-hright');
  hRight.append(
    mk(doc, 'div', 'lp-net-lbl', metrics.netRemainingLabel),
    mk(doc, 'div', 'lp-net-val' + (metrics.netRemaining < 0 ? ' is-neg' : ''), formatBaht(metrics.netRemaining))
  );
  header.append(hLeft, hRight);
  container.append(header);

  // 2. 4-Box KPI Strip (Savings strictly separated from expenses)
  const kpiGrid = mk(doc, 'section', 'lp-kpis');
  const kpis = [
    ['รายรับเข้าชีวิตทั้งหมด', formatBaht(metrics.totalInflow), 'กำไรขับรถ + รายได้เสริม/เงินเดือน'],
    ['บิลประจำที่จ่ายแล้ว', formatBaht(metrics.paidBillsTotal), `${metrics.paidBillItems.length} รายการ (จ่ายออกจริง)`],
    ['ค่ากินอยู่ประจำวัน', formatBaht(metrics.dailyExpenseTotal), 'รายจ่ายทั่วไปหักเงินคืนแล้ว'],
    ['เงินออมที่แยกเก็บแล้ว', formatBaht(metrics.savingsTotal), 'แสดงแยกจากค่าใช้จ่าย ไม่หักซ้ำ']
  ];
  for (const [label, value, sub] of kpis) {
    const box = mk(doc, 'div', 'lp-kpi');
    box.append(
      mk(doc, 'div', 'lp-kpi-lbl', label),
      mk(doc, 'div', 'lp-kpi-val', value),
      mk(doc, 'div', 'lp-kpi-sub', sub)
    );
    kpiGrid.append(box);
  }
  container.append(kpiGrid);

  // 3. Bridge between Driver Ledger & Life Ledger (strictly 1 inflow line for Driver net profit)
  const bridgeSec = mk(doc, 'section', 'lp-sec');
  bridgeSec.append(mk(doc, 'h2', 'lp-h2', '1. รายรับเข้าชีวิต (สะพานเชื่อม 2 สมุด)'));
  const bridgeTable = mk(doc, 'table', 'lp-table');
  const bHead = mk(doc, 'thead');
  const bHr = mk(doc, 'tr');
  for (const col of ['แหล่งเงินเข้า', 'รายละเอียด', 'ยอดเงิน (บาท)']) bHr.append(mk(doc, 'th', '', col));
  bHead.append(bHr);
  const bBody = mk(doc, 'tbody');
  const bridgeRows = [
    ['กำไรสุทธิจากการขับรถ', 'ยอดสรุปสุทธิจากสมุดขับรถ (1 บรรทัดเงินเข้า ไม่พิมพ์ตารางกะวิ่งซ้ำ)', formatBaht(metrics.driverProfit)],
    ...(metrics.salaryTotal > 0 ? [['เงินเดือนที่ได้รับ', 'ยอดที่ยืนยันรับแล้วในเดือนนี้', formatBaht(metrics.salaryTotal)]] : []),
    ...(metrics.extraIncomeTotal > 0 ? [['รายได้เสริม / อื่นๆ', 'ฟรีแลนซ์และรายรับเสริมอื่นๆ', formatBaht(metrics.extraIncomeTotal)]] : []),
    ['รวมรายรับเข้าชีวิตทั้งหมด', 'ฐานเงินเข้าสำหรับวางแผนชีวิตประจำเดือน', formatBaht(metrics.totalInflow)]
  ];
  bridgeRows.forEach((row, idx) => {
    const tr = mk(doc, 'tr', idx === bridgeRows.length - 1 ? 'lp-total-row' : '');
    row.forEach((cell, cIdx) => tr.append(mk(doc, 'td', cIdx === 2 ? 'lp-num' : '', cell)));
    bBody.append(tr);
  });
  bridgeTable.append(bHead, bBody);
  bridgeSec.append(bridgeTable);
  container.append(bridgeSec);

  // 4. Static SVG Chart + Monthly Bills Table + Category Breakdown Table
  const chartSec = mk(doc, 'section', 'lp-sec');
  chartSec.append(
    mk(doc, 'h2', 'lp-h2', '2. สัดส่วนรายจ่ายและเงินออม'),
    buildStaticProportionSvg(doc, metrics)
  );
  container.append(chartSec);

  const billsSec = mk(doc, 'section', 'lp-sec');
  billsSec.append(mk(doc, 'h2', 'lp-h2', '3. สรุปบิลประจำเดือน'));
  if (metrics.allBills.length) {
    const billTable = mk(doc, 'table', 'lp-table');
    const th = mk(doc, 'thead');
    const thr = mk(doc, 'tr');
    for (const c of ['ชื่อบิล', 'หมวด', 'ครบกำหนด', 'สถานะ', 'ยอดตามแผน', 'ยอดจ่ายจริง']) thr.append(mk(doc, 'th', '', c));
    th.append(thr);
    const tb = mk(doc, 'tbody');
    for (const b of metrics.allBills) {
      const tr = mk(doc, 'tr');
      const statusText = b.paid ? 'จ่ายแล้ว' : (b.isCarry ? `ค้างจ่าย (${formatThaiMonth(b.month)})` : b.status);
      const cells = [
        b.version.name,
        b.version.category || 'อื่นๆ',
        formatThaiDate(b.due),
        statusText,
        formatBaht(b.version.amount),
        b.paid ? formatBaht(b.paid.amount) : '—'
      ];
      cells.forEach((c, idx) => tr.append(mk(doc, 'td', idx >= 4 ? 'lp-num' : '', c)));
      tb.append(tr);
    }
    billTable.append(th, tb);
    billsSec.append(billTable);
    billsSec.append(mk(
      doc,
      'p',
      'lp-note',
      `สรุปบิล: จ่ายแล้ว ${metrics.paidBillItems.length} รายการ (${formatBaht(metrics.paidBillsTotal)}) · ค้างจ่าย/รอจ่าย ${metrics.unpaidBillItems.length} รายการ (${formatBaht(metrics.unpaidBillsTotal)}) — บิลค้างจ่ายไม่ถือเป็นเงินจ่ายออกจริงจนกว่าจะบันทึกการจ่าย`
    ));
  } else {
    billsSec.append(mk(doc, 'p', 'lp-note', 'ยังไม่มีรายการบิลประจำในเดือนนี้'));
  }
  container.append(billsSec);

  const catSec = mk(doc, 'section', 'lp-sec');
  catSec.append(mk(doc, 'h2', 'lp-h2', '4. สรุปรายจ่ายแยกตามหมวด'));
  if (metrics.categoryRows.length) {
    const catTable = mk(doc, 'table', 'lp-table');
    const cth = mk(doc, 'thead');
    const cthr = mk(doc, 'tr');
    for (const c of ['หมวดรายจ่าย', 'ยอดสุทธิ (บาท)', 'สัดส่วน']) cthr.append(mk(doc, 'th', '', c));
    cth.append(cthr);
    const ctb = mk(doc, 'tbody');
    const denom = Math.max(1, metrics.expensesTotal);
    for (const row of metrics.categoryRows) {
      const tr = mk(doc, 'tr');
      const pct = metrics.expensesTotal > 0 ? Math.round((row.amount / denom) * 100) + '%' : '—';
      tr.append(
        mk(doc, 'td', '', row.category),
        mk(doc, 'td', 'lp-num', formatBaht(row.amount)),
        mk(doc, 'td', 'lp-num', pct)
      );
      ctb.append(tr);
    }
    const totTr = mk(doc, 'tr', 'lp-total-row');
    totTr.append(
      mk(doc, 'td', '', 'รวมรายจ่ายและบิลที่จ่ายแล้ว'),
      mk(doc, 'td', 'lp-num', formatBaht(metrics.expensesTotal)),
      mk(doc, 'td', 'lp-num', '100%')
    );
    ctb.append(totTr);
    catTable.append(cth, ctb);
    catSec.append(catTable);
  } else {
    catSec.append(mk(doc, 'p', 'lp-note', 'ยังไม่มีรายจ่ายแยกหมวดในเดือนนี้'));
  }
  container.append(catSec);

  // 5. Optional Sections (both default OFF for privacy)
  const ledgerRows = m.actual
    .filter(r => r.kind !== 'opening' && r.kind !== 'adjust')
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);

  if (includeTransactions) {
    const txSec = mk(doc, 'section', 'lp-sec lp-tx-appendix');
    txSec.append(mk(doc, 'h2', 'lp-h2', '5. ตารางรายการรับ–จ่ายทั้งหมดในเดือน'));
    if (ledgerRows.length) {
      const txTable = mk(doc, 'table', 'lp-table');
      const txh = mk(doc, 'thead');
      const txhr = mk(doc, 'tr');
      const cols = ['วันที่', 'ประเภท', 'รายการ', 'หมวด', 'จำนวนเงิน (บาท)'];
      if (includeNotes) cols.push('หมายเหตุส่วนตัว');
      for (const c of cols) txhr.append(mk(doc, 'th', '', c));
      txh.append(txhr);
      const txb = mk(doc, 'tbody');
      for (const r of ledgerRows) {
        const tr = mk(doc, 'tr');
        const isOut = ['expense', 'payment', 'withdraw'].includes(r.kind);
        const signedAmt = r.kind === 'card' || r.kind === 'expected'
          ? `${formatBaht(r.amount)} (${r.kind === 'card' ? 'ช่วยจำ' : 'รอรับ'})`
          : (isOut ? '-' : '+') + formatBaht(r.amount).replace(/^-/, '');
        tr.append(
          mk(doc, 'td', '', formatThaiDate(r.date)),
          mk(doc, 'td', '', types[r.kind] || r.kind),
          mk(doc, 'td', '', r.name),
          mk(doc, 'td', '', r.kind === 'deposit' || r.kind === 'withdraw' ? 'เงินออม' : (r.category || '—')),
          mk(doc, 'td', 'lp-num', signedAmt)
        );
        if (includeNotes) {
          tr.append(mk(doc, 'td', 'lp-user-note', splitLifeNote(r.note || '').text || '—'));
        }
        txb.append(tr);
      }
      txTable.append(txh, txb);
      txSec.append(txTable);
    } else {
      txSec.append(mk(doc, 'p', 'lp-note', 'ไม่มีรายการรับ–จ่ายในเดือนนี้'));
    }
    container.append(txSec);
  } else if (includeNotes) {
    const notedRows = ledgerRows
      .map(r => ({ ...r, cleanNote: splitLifeNote(r.note || '').text.trim() }))
      .filter(r => r.cleanNote.length > 0);
    const noteSec = mk(doc, 'section', 'lp-sec lp-notes-appendix');
    noteSec.append(mk(doc, 'h2', 'lp-h2', '5. หมายเหตุส่วนตัวในเดือนนี้'));
    if (notedRows.length) {
      const ul = mk(doc, 'ul', 'lp-notes-list');
      for (const r of notedRows) {
        ul.append(mk(doc, 'li', 'lp-user-note', `${formatThaiDate(r.date)} · ${r.name}: ${r.cleanNote}`));
      }
      noteSec.append(ul);
    } else {
      noteSec.append(mk(doc, 'p', 'lp-note', 'ไม่มีหมายเหตุส่วนตัวที่บันทึกไว้ในเดือนนี้'));
    }
    container.append(noteSec);
  }

  // 6. Trust Disclaimer Footer (exact CEO wording)
  const footer = mk(doc, 'footer', 'lp-footer');
  footer.append(mk(doc, 'p', '', LIFE_PDF_DISCLAIMER));
  container.append(footer);

  return metrics;
}
