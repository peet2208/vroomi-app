// Vroomi Life · isolated local preview. No Driver mutations or network access.
export function requireValue(ok, message = 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง') {
  if (!ok) throw new Error(message);
}
function shape(value, keys) {
  requireValue(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === keys.split(' ').length && keys.split(' ').every(k=>Object.hasOwn(value,k)));
}
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
export function validate(data, scope) {
  shape(data, 'version scope revision entries bills');
  requireValue(data.version === 1 && data.scope === scope && validId(data.revision));
  requireValue(Array.isArray(data.entries) && Array.isArray(data.bills));
  const seen = new Set();
  for (const item of [...data.entries, ...data.bills]) {
    requireValue(validId(item.id) && !seen.has(item.id));
    seen.add(item.id);
    requireValue(Number.isSafeInteger(item.created) && item.created > 0 &&
      Number.isSafeInteger(item.updated) && item.updated >= item.created);
  }
  validateLedger(data);
  return data;
}
export const categories = ['อาหารและเครื่องดื่ม','บ้านและที่พัก','ครอบครัว','สุขภาพ','ซื้อของ / ใช้จ่ายทั่วไป','อื่น ๆ'];
export const types = {opening:'ยอดต้นวัน',adjust:'ปรับยอดเงินสด',deposit:'ฝากออม',withdraw:'ถอนออม', income:'รายได้เสริม', salary:'เงินเดือน', expected:'รอรับเงินเดือน',
  transfer:'กันจากงานขับรถ', expense:'รายจ่าย', payment:'จ่ายบิล' };
const validAmount = n => Number.isSafeInteger(n) && n > 0 && n <= 99999999999;
const validName = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 80;
export const validMonth = m => typeof m === 'string' && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(m);
export const bangkok = (now = Date.now()) => new Date(Number(now) + 7*3600000).toISOString().slice(0,10);
export function dueDate(month, day) {
  requireValue(validMonth(month) && Number.isInteger(day) && day >= 1 && day <= 31);
  const last = new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
  return month + '-' + String(Math.min(day,last)).padStart(2,'0');
}
export function satang(value) {
  const s = String(value).trim();
  requireValue(/^\d{1,9}(\.\d{1,2})?$/.test(s), 'กรอกจำนวนเงินไม่ติดลบ ทศนิยมได้ไม่เกิน 2 ตำแหน่ง');
  const [whole, fraction=''] = s.split('.');
  return Number(whole)*100 + Number(fraction.padEnd(2,'0'));
}
const stamp = (prior = {}) => {
  const now = Date.now();
  return { id:prior.id || crypto.randomUUID(), created:prior.created || now, updated:Math.max(now,prior.updated || 0) };
};
function validateLedger(data) {
  const paid = new Set();
  const checks = new Set();
  for (const bill of data.bills) {
    shape(bill,'id created updated versions');
    requireValue(Array.isArray(bill.versions) && bill.versions.length);
    let previous = '';
    for (const v of bill.versions) {
      shape(v,'name amount day start active');
      requireValue(validName(v.name) && validAmount(v.amount) && typeof v.active === 'boolean');
      requireValue(v.start > previous);
      dueDate(v.start,v.day);
      previous = v.start;
    }
  }
  for (const r of data.entries) {
    const adjust = r.kind === 'adjust';
    shape(r,'id created updated kind name amount date note category bill month planned'+(adjust?' actual':''));
    requireValue(Object.hasOwn(types,r.kind) && typeof r.kind === 'string' && validName(r.name));
    if (adjust || r.kind === 'opening') {
      const key = adjust ? r.date : 'opening';
      requireValue(!checks.has(key) && Number.isSafeInteger(r.amount) && (!adjust || Number.isSafeInteger(r.actual)));
      checks.add(key);
    } else requireValue(validAmount(r.amount));
    requireValue(typeof r.note === 'string' && r.note.length <= 200);
    requireValue(r.kind === 'expense' ? categories.includes(r.category) : r.category === '');
    checkDate(r.date);
    requireValue(r.kind === 'expected' || r.date <= bangkok(), 'รายการที่รับหรือจ่ายแล้วต้องไม่อยู่ในอนาคต');
    if (r.kind === 'payment') {
      const key = r.bill + ':' + r.month;
      requireValue(validId(r.bill) && validMonth(r.month) && data.bills.some(b=>b.id===r.bill && b.versions[0].start<=r.month));
      requireValue(validAmount(r.planned) && !paid.has(key), 'บิลเดือนนี้จ่ายแล้ว');
      paid.add(key);
    } else {
      requireValue(r.bill === '' && r.month === '' && r.planned === 0);
    }
  }
  requireValue(data.entries.length <= 50000 && data.bills.length <= 5000, 'เกินขนาดสมุดทดลอง กรุณาสำรองข้อมูล');
}

export function entry(fields, prior) {
  return { note:'', category:'', bill:'', month:'', planned:0, ...fields, ...stamp(prior) };
}
export function saveBill(data, version, prior) {
  const versions = [...(prior?.versions || []).filter(v=>v.start!==version.start),version]
    .sort((a,b)=>a.start.localeCompare(b.start));
  const bill = { ...stamp(prior), versions };
  data.bills = data.bills.filter(b=>b.id!==bill.id).concat(bill);
  return data;
}
export function payBill(data, id, month, date, amount) {
  const bill = monthly(data,month).bills.find(b=>b.template.id===id);
  requireValue(bill?.version.active && !bill.paid, 'บิลนี้จ่ายแล้วหรือหยุดใช้งาน');
  data.entries.push(entry({kind:'payment',name:bill.version.name,month,bill:id,date,amount,planned:bill.version.amount}));
  return data;
}
export function lifeStore({ scope, active, storage = localStorage, locks = navigator.locks }) {
  requireValue(/^(legacy|guest|account:[^:]+(:generation:[\w-]{43})?)$/.test(scope));
  const key = 'vroomi_life_v1:' + scope;
  const check = () => requireValue(active(), 'บัญชีเปลี่ยนแล้ว กรุณาเปิดหน้าใหม่');
  function read() {
    check();
    const raw = storage.getItem(key);
    if (raw === null) return { version:1, scope, revision:null, entries:[], bills:[] };
    try { return validate(JSON.parse(raw), scope); }
    catch { throw Error('อ่านข้อมูลชีวิตส่วนตัวไม่ได้ ระบบหยุดบันทึกเพื่อเก็บข้อมูลเดิมไว้'); }
  }
  function write(revision, change) {
    requireValue(locks?.request, 'เบราว์เซอร์นี้ไม่รองรับการล็อกข้อมูล กรุณาใช้ Chrome รุ่นใหม่');
    return locks.request(key, () => {
      const data = read();
      requireValue(data.revision === revision, 'ข้อมูลเปลี่ยนแล้ว กรุณาเปิดสมุดใหม่');
      const next = change(data);
      check();
      if (next === null) {
        storage.removeItem(key);
        return read();
      }
      next.revision = crypto.randomUUID();
      validate(next, scope);
      storage.setItem(key, JSON.stringify(next));
      return next;
    });
  }
  return {
    key, read, write,
    backup: () => {
      const current = read();
      requireValue(current.revision, 'ยังไม่มีข้อมูลให้สำรอง');
      return JSON.stringify(current);
    },
    restore: raw => write(null, () => validate(JSON.parse(raw), scope)),
    clear: revision => write(revision, () => null)
  };
}

function checkDate(date) {
  requireValue(typeof date === 'string' && date === dueDate(date.slice(0,7),Number(date.slice(8))));
}
function integer(n) {
  requireValue(Number.isSafeInteger(n));
  return n;
}
const sum = (rows, value) => Array.from(rows).reduce((n,r)=>integer(n + integer(value(r))),0);
const fromBaht = n => integer(Math.round(n*100));
const fields = ['home','family','utilities','saving'];
export function budgets(goal) {
  if (!goal) return null;
  const result = {};
  for (const key of fields) {
    const n = goal[key];
    if (n == null) continue;
    requireValue(Number.isFinite(n) && n >= 0);
    result[key] = fromBaht(n);
  }
  return Object.values(result).some(n=>n>0) ? result : null;
}

// Sole driver adapter. Keep only canonical work dates and signed net in memory.
export function driverNet(days) {
  const net = new Map();
  for (const {isoDate,netProfit} of Object.values(days)) {
    checkDate(isoDate);
    requireValue(!net.has(isoDate) && Number.isFinite(netProfit));
    net.set(isoDate,fromBaht(netProfit));
  }
  return net;
}
function flows(rows) {
  const total = kind => sum(rows,r=>r.kind===kind ? r.amount : 0);
  const salary=total('salary'), income=total('income'), expenses=integer(total('expense')+total('payment'));
  const savings=integer(total('deposit')-total('withdraw')), adjustments=total('adjust');
  // Legacy transfer rows remain in storage and backups only.
  return {salary,income,expenses,savings,adjustments,expected:total('expected'),
    balance:integer(salary+income-expenses-savings+adjustments)};
}
export function monthly(data,month,today=bangkok()) {
  requireValue(validMonth(month));
  const actual=data.entries.filter(r=>r.kind!=='transfer' && r.date.startsWith(month+'-') &&
    (r.kind==='expected' || r.date<=today));
  const payments=new Map(data.entries.filter(r=>r.month===month && r.date<=today).map(r=>[r.bill,r]));
  const bills=[];
  for (const template of data.bills) {
    const version=template.versions.findLast(v=>v.start<=month);
    if (version) bills.push({template,version,paid:payments.get(template.id),due:dueDate(month,version.day),month});
  }
  bills.sort((a,b)=>a.due.localeCompare(b.due));
  const pending=sum(bills,b=>!b.paid && b.version.active ? b.version.amount : 0);
  return {...flows(actual),actual,bills,pending};
}
function cash(data,net,today) {
  const start=data.entries.find(r=>r.kind==='opening' && r.date<=today);
  // Opening is the unearmarked balance at 00:00 Bangkok, before that day's postings.
  const included=date=>(!start || date>=start.date) && date<=today;
  const rows=data.entries.filter(r=>included(r.date));
  const profit=sum(net,([date,n])=>included(date)?n:0);
  const available=integer((start?.amount??0)+profit+flows(rows).balance);
  const verified=rows.some(r=>r.kind==='adjust' && r.date===today && r.actual===available);
  return {available,verified};
}
export function setOpening(data,date,amount,today=bangkok()) {
  checkDate(date);
  requireValue(date<=today);
  const old=data.entries.find(r=>r.kind==='opening');
  const next=entry({kind:'opening',name:types.opening,date,amount:integer(amount)},old);
  data.entries=data.entries.filter(r=>r!==old).concat(next);
  return data;
}
export function reconcile(data,days,actual,today=bangkok()) {
  checkDate(today);
  const old=data.entries.find(r=>r.kind==='adjust' && r.date===today);
  const rest=data.entries.filter(r=>r!==old);
  const base=cash({entries:rest},driverNet(days),today).available;
  const amount=integer(integer(actual)-base);
  if (old?.amount!==amount) data.entries=rest.concat(entry({kind:'adjust',name:types.adjust,date:today,amount,actual},old));
  return data;
}

export function statement(data,{days={},lifeGoal,today=bangkok(),month=today.slice(0,7)}={}) {
  checkDate(today);
  const net=driverNet(days), budget=budgets(lifeGoal);
  const m=monthly(data,month,today);
  const profit=sum(net,([date,n])=>date<=today && date.startsWith(month+'-')?n:0);
  const report={...m,budget,profit,balance:integer(m.balance+profit)};
  if (month!==today.slice(0,7)) return {...report,cash:null};
  const {available,verified}=cash(data,net,today);
  const paid=category=>sum(m.actual,r=>r.kind==='expense' && r.category===category ? r.amount : 0);
  const bills=integer(m.pending+Math.max(0,(budget?.home??0)-paid('บ้านและที่พัก'))+(budget?.utilities??0));
  const saving=Math.max(0,(budget?.saving??0)-m.savings);
  const reserves=integer(bills+saving), raw=integer(available-reserves), spendable=Math.max(0,raw);
  const remaining=Number(dueDate(month,31).slice(-2))-Number(today.slice(-2))+1;
  return {...report,cash:{available,verified,bills,saving,reserves,raw,spendable,shortfall:Math.max(0,-raw),
    remaining,daily:Math.floor(spendable/(100*remaining)),
    label:verified?'เงินสดคงเหลือที่ใช้ได้จริง':'เงินเหลือใช้โดยประมาณ'}};
}
