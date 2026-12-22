// Presentation only. Inputs are a validated Life statement and Bangkok calendar dates.
import { SUB_CATEGORIES, classifyLifeSubCategory } from './life-voice-parser.js';

export function calendarWeek(anchor, today = anchor, offset = 0) {
  const date = new Date(anchor + 'T00:00:00Z');
  const index = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - index + 7 * offset);
  return ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map(label => {
    const day = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() + 1);
    return { day, label, today: day === today, future: day > today };
  });
}

export function topPurchases(rows) {
  const names = new Map();
  for (const { name, amount } of rows) {
    const title = name.trim().replace(/\s+/g, ' ');
    const key = title.toLowerCase();
    const item = names.get(key) || { title, count: 0, amount: 0 };
    item.count++;
    item.amount += amount;
    names.set(key, item);
  }
  return [...names.values()].sort((a, b) => b.amount - a.amount).slice(0, 3);
}

export function lifeInsight(m, learned, month, today) {
  // Top purchases and spending show gross payments. Refunds are separately
  // identified, and only net spending affects allocation of monthly income.
  const groups = SUB_CATEGORIES.map(label => ({ label, value: 0, rows: [] }));
  let billNet = 0, refunds = 0;
  for (const tx of m.actual) {
    if (!['expense', 'payment', 'refund'].includes(tx.kind)) continue;
    const label = classifyLifeSubCategory(tx, learned);
    const group = groups.find(g => g.label === label);
    const refund = tx.kind === 'refund';
    if (tx.kind === 'payment' || group.label === 'บิล/ค่าบ้าน') billNet += refund ? -tx.amount : tx.amount;
    if (refund) { refunds += tx.amount; continue; }
    group.value += tx.amount;
    group.rows.push(tx);
  }
  const spent = groups.reduce((sum, g) => sum + g.value, 0);
  const biggest = groups.reduce((a, b) => b.value > a.value ? b : a);
  const days = today.startsWith(month + '-') ? Number(today.slice(-2))
    : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(-2)), 0)).getUTCDate();

  // Same income sources as เงินเข้าเดือนนี้. Savings are already part of
  // unspent income, so deposits and withdrawals are never counted again.
  const income = m.profit + m.salary + m.income;
  const net = Math.max(0, m.expenses);
  const fixed = Math.min(net, Math.max(0, billNet));
  const retained = Math.max(0, income - net);
  const allocation = [
    { label: 'ใช้รายวัน', value: net - fixed },
    { label: 'จ่ายบิลคงที่', value: fixed },
    { label: 'เก็บออม/คงเหลือ', value: retained }
  ];
  return { groups, spent, biggest, days, refunds, allocation, income, retained, net };
}
