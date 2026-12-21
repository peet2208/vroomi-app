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
export const categories=['ที่พัก','ค่ากินอยู่','น้ำไฟเน็ต','บัตรเครดิต / ผ่อนของ','วันหยุด / ไลฟ์สไตล์','อื่นๆ'];
const [home,family,utilities,credit,,other]=categories;
const legacy = ['อาหารและเครื่องดื่ม','บ้านและที่พัก','ครอบครัว','สุขภาพ','ซื้อของ / ใช้จ่ายทั่วไป','อื่น ๆ'];
export const types = {freelance:'ฟรีแลนซ์',other:'อื่นๆ',card:'รูดบัตร',refund:'คืนเงิน',opening:'ยอดต้นวัน',adjust:'ปรับยอดเงินสด',deposit:'ฝากออม',withdraw:'ถอนออม', income:'รายได้เสริม', salary:'เงินเดือน', expected:'รอรับเงินเดือน',
  transfer:'กันจากงานขับรถ', expense:'รายจ่าย', payment:'จ่ายบิล' };
const validAmount = n => Number.isSafeInteger(n) && n > 0 && n <= 99999999999;
const validName = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 80;
export const validMonth = m => typeof m === 'string' && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(m);
export const bangkok = (now = Date.now()) => {
  const ms = now instanceof Date ? now.getTime() : Number(now);
  const d = new Date((Number.isFinite(ms) ? ms : Date.now()) + 7 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};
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
function validateBill(bill) {
  shape(bill,'id created updated versions');
  requireValue(Array.isArray(bill.versions) && bill.versions.length);
  let previous='';
  for (const v of bill.versions) {
    shape(v,'name amount day start active'+(Object.hasOwn(v,'category')?' category':'')+(Object.hasOwn(v,'once')?' once':''));
    requireValue(validName(v.name) && validAmount(v.amount) && typeof v.active==='boolean');
    requireValue((v.category===undefined || categories.includes(v.category)) && (v.once===undefined || typeof v.once==='boolean'));
    requireValue(v.start>previous);
    dueDate(v.start,v.day);
    previous=v.start;
  }
}
function validateLedger(data) {
  const paid=new Set(), checks=new Set(), first=new Map();
  for(const bill of data.bills) {
    validateBill(bill);
    first.set(bill.id,bill.versions[0].start);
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
    requireValue(validCategory(r));
    checkDate(r.date);
    requireValue(r.kind === 'expected' || r.date <= bangkok(), 'รายการที่รับหรือจ่ายแล้วต้องไม่อยู่ในอนาคต');
    if (r.kind === 'payment') {
      const key = r.bill + ':' + r.month;
      requireValue(validId(r.bill) && validMonth(r.month) && first.get(r.bill)<=r.month);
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
const personal = ['salary','income','freelance','other','expected','expense','refund','deposit','withdraw','card'];
function validCategory(r) {
  if (r.kind==='payment') return !r.category ? r.category==='' : categories.includes(r.category);
  if (r.kind==='card') return r.category===credit;
  if (r.kind==='expense' || r.kind==='refund') return (categories.includes(r.category) || legacy.includes(r.category)) && r.category!==credit;
  return r.category==='';
}

// A credit purchase is a memo only. The cash leg must be the installment/bill payment.
export function post(data,fields,id) {
  const old=data.entries.find(r=>r.id===id);
  requireValue(id===undefined || (old && personal.includes(old.kind)));
  const {kind,name,date,amount,note='',category=''}=fields;
  requireValue(personal.includes(kind) && validName(name) && validAmount(amount));
  checkDate(date);
  requireValue(kind==='expected' || date<=bangkok());
  const r=entry({kind,name,date,amount,note,category:kind==='card'?credit:category},old);
  requireValue(validCategory(r) && typeof note==='string' && note.length<=200);
  data.entries=data.entries.filter(x=>x!==old).concat(r);
  return data;
}
export function removeEntry(data,id) {
  const old=data.entries.find(r=>r.id===id);
  if (old) requireValue(personal.includes(old.kind));
  data.entries=data.entries.filter(r=>r!==old);
  return data;
}

export function saveBill(data, version, prior) {
  const original=prior && data.bills.find(b=>b.id===prior.id);
  requireValue(!prior || original);
  const versions = [...(original?.versions || []).filter(v=>v.start!==version.start),{...version}]
    .sort((a,b)=>a.start.localeCompare(b.start));
  const bill = { ...stamp(original), versions };
  validateBill(bill);
  data.bills = data.bills.filter(b=>b.id!==bill.id).concat(bill);
  return data;
}
const linked=(r,id,month)=>r.kind==='payment' && r.bill===id && r.month===month;
export function payBill(data,id,month,date,amount,edit=false) {
  const prior=data.entries.find(r=>linked(r,id,month));
  if (prior && (!edit || (prior.date===date && prior.amount===amount))) return data;
  requireValue(!edit || prior);
  const v=data.bills.find(b=>b.id===id)?.versions.findLast(v=>v.start<=month);
  requireValue(validMonth(month) && (prior || (v?.active && (!v.once || month===v.start))));
  checkDate(date);
  requireValue(date<=bangkok() && validAmount(amount));
  const payment=entry({kind:'payment',name:prior?.name??v.name,category:prior?.category??v.category??'',
    month,bill:id,date,amount,planned:prior?.planned??v.amount},prior);
  data.entries=data.entries.filter(r=>r!==prior).concat(payment);
  return data;
}
export function unpayBill(data,id,month,confirmed=false) {
  const match=r=>linked(r,id,month);
  requireValue(confirmed===true || !data.entries.some(match));
  data.entries=data.entries.filter(r=>!match(r));
  return data;
}
export function deleteBill(data,id,confirmed=false) {
  requireValue(validId(id) && (confirmed===true || !data.entries.some(r=>r.bill===id)));
  data.entries=data.entries.filter(r=>r.bill!==id);
  data.bills=data.bills.filter(b=>b.id!==id);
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
function sum(rows,value) {
  let n=0;
  for (const row of rows) n=integer(n+integer(value(row)));
  return n;
}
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
const categoryOf=r=>legacy.includes(r.category) ? [family,home,family][legacy.indexOf(r.category)]??other : r.category||other;
const cost=r=>r.kind==='payment'||r.kind==='expense' ? r.amount : r.kind==='refund' ? -r.amount : 0;
function flows(rows) {
  const total=kind=>sum(rows,r=>r.kind===kind?r.amount:0);
  const sources=Object.fromEntries(['income','freelance','other','salary'].map(k=>[k,total(k)]));
  const salary=sources.salary, income=integer(sources.income+sources.freelance+sources.other);
  const expenses=sum(rows,cost), savings=integer(total('deposit')-total('withdraw')), adjustments=total('adjust');
  // Legacy transfers, expected pay, opening amounts and card memos never enter cash flows.
  return {sources,salary,income,expenses,savings,adjustments,expected:total('expected'),
    balance:sum([salary,income,-expenses,-savings,adjustments],n=>n)};
}
function nextMonth(m) {
  const n=Number(m.slice(-2));
  return n===12 ? (Number(m.slice(0,4))+1)+'-01' : m.slice(0,5)+String(n+1).padStart(2,'0');
}
export function monthly(data,month,today=bangkok()) {
  requireValue(validMonth(month));
  const actual=data.entries.filter(r=>r.kind!=='transfer' && r.date.startsWith(month+'-') &&
    (r.kind==='expected' || r.date<=today));
  const payments=new Map(data.entries.filter(r=>r.kind==='payment' && r.date<=today).map(r=>[r.bill+r.month,r]));
  const bills=[],carry=[];
  for (const template of data.bills) {
    const versions=template.versions;
    for (let i=0;i<versions.length;i++) {
      const v=versions[i];
      const until=versions[i+1]?.start ?? nextMonth(month);
      // Only today's checklist carries prior unpaid months. Never erase their original identity.
      let m=month===today.slice(0,7) && v.active ? v.start : month;
      for (;m>=v.start && m<=month && m<until && (!v.once || m===v.start);m=nextMonth(m)) {
        const paid=payments.get(template.id+m);
        if (m!==month && paid) continue;
        const due=dueDate(m,v.day);
        const status=paid?'จ่ายแล้ว':!v.active?'หยุดใช้แล้ว':due<today?'เลยกำหนด':'รอจ่าย';
        (m===month?bills:carry).push({template,version:v,paid,due,month:m,status});
        requireValue(carry.length<=50000,'รายการบิลค้างเกินขนาดสมุด');
      }
    }
  }
  for (const list of [bills,carry]) list.sort((a,b)=>a.due.localeCompare(b.due));
  const pending=sum(bills,b=>!b.paid && b.version.active ? b.version.amount : 0);
  const arrears=sum(carry,b=>b.version.amount);
  const byCategory=Object.fromEntries(categories.map(c=>[c,sum(actual,r=>categoryOf(r)===c?cost(r):0)]));
  return {...flows(actual),actual,bills,pending,byCategory,carry,arrears,outstanding:integer(pending+arrears)};
}
function cash(data,net,today) {
  const start=data.entries.find(r=>r.kind==='opening' && r.date<=today);
  // Opening is the unearmarked balance at 00:00 Bangkok, before that day's postings.
  const included=date=>(!start || date>=start.date) && date<=today;
  const rows=data.entries.filter(r=>included(r.date));
  const profit=sum(net,([date,n])=>included(date)?n:0);
  const available=integer(integer((start?.amount??0)+profit)+flows(rows).balance);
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
  if (old?.amount!==amount || old.actual!==actual) data.entries=rest.concat(entry({kind:'adjust',name:types.adjust,date:today,amount,actual},old));
  return data;
}

export function statement(data,{days={},lifeGoal,today=bangkok(),month=today.slice(0,7)}={}) {
  checkDate(today);
  const net=driverNet(days), budget=budgets(lifeGoal);
  const m=monthly(data,month,today);
  const profit=sum(net,([date,n])=>date<=today && date.startsWith(month+'-')?n:0);
  const actual={home:m.byCategory[home],family:m.byCategory[family],utilities:m.byCategory[utilities],saving:m.savings};
  const progress=fields.map(key=>{
    const target=budget?.[key]??null, value=actual[key];
    return {key,target,actual:value,remaining:target===null?null:integer(target-value),
      over:key!=='saving' && target!==null && value>target};
  });
  const report={...m,budget,progress,profit,balance:integer(m.balance+profit)};
  if (month!==today.slice(0,7)) return {...report,cash:null};
  const {available,verified}=cash(data,net,today);
  // Prior debts are distinct. For this month count only the unfunded portion
  // beyond matching unpaid bills. Late payments cannot settle this month's rent.
  let bills=m.outstanding;
  for (const [key,category] of [['home',home],['utilities',utilities]]) {
    if (budget?.[key]==null) continue;
    const unpaid=sum(m.bills,b=>!b.paid && b.version.active && b.version.category===category?b.version.amount:0);
    const paid=sum(data.entries,r=>{
      if (categoryOf(r)!==category || r.date>today) return 0;
      return (r.bill ? r.month : r.date.slice(0,7))===month ? cost(r) : 0;
    });
    bills=integer(bills+Math.max(0,budget[key]-Math.max(0,paid)-unpaid));
  }
  const saving=budget?.saving==null ? 0 : Math.max(0,integer(budget.saving-m.savings));
  const reserves=integer(bills+saving), raw=integer(available-reserves), spendable=Math.max(0,raw);
  const remaining=Number(dueDate(month,31).slice(-2))-Number(today.slice(-2))+1;
  return {...report,cash:{available,verified,bills,saving,reserves,raw,spendable,shortfall:Math.max(0,-raw),
    remaining,daily:Math.floor(spendable/(100*remaining)),
    label:verified?'เงินสดคงเหลือที่ใช้ได้จริง':'เงินเหลือใช้โดยประมาณ'}};
}
