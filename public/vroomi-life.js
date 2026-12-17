// Vroomi Life · isolated local preview. No Driver mutations or network access.
function requireValue(ok, message = 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง') {
  if (!ok) throw new Error(message);
}
function shape(value, keys) {
  requireValue(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === keys.split(' ').length && keys.split(' ').every(k=>Object.hasOwn(value,k)));
}
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
function validate(data, scope) {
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
const categories = ['อาหารและเครื่องดื่ม','บ้านและที่พัก','ครอบครัว','สุขภาพ','ซื้อของ / ใช้จ่ายทั่วไป','อื่น ๆ'];
const types = { income:'รายได้เสริม', salary:'เงินเดือน', expected:'รอรับเงินเดือน',
  transfer:'กันจากงานขับรถ', expense:'รายจ่าย', payment:'จ่ายบิล' };
const validAmount = n => Number.isSafeInteger(n) && n > 0 && n <= 99999999999;
const validName = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 80;
const validMonth = m => typeof m === 'string' && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(m);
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
    shape(r,'id created updated kind name amount date note category bill month planned');
    requireValue(Object.hasOwn(types,r.kind) && typeof r.kind === 'string' && validName(r.name) && validAmount(r.amount));
    requireValue(typeof r.note === 'string' && r.note.length <= 200);
    requireValue(r.kind === 'expense' ? categories.includes(r.category) : r.category === '');
    requireValue(typeof r.date === 'string' && r.date === dueDate(r.date.slice(0,7),Number(r.date.slice(8))));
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
export function monthly(data, month) {
  requireValue(validMonth(month));
  const actual = data.entries.filter(r=>r.date.startsWith(month+'-'));
  const payments = new Map(data.entries.filter(r=>r.month===month).map(r=>[r.bill,r]));
  const bills = [];
  for (const template of data.bills) {
    const version = template.versions.findLast(v=>v.start<=month);
    if (!version) continue;
    const paid = payments.get(template.id);
    bills.push({template,version,paid,due:dueDate(month,version.day)});
  }
  bills.sort((a,b)=>a.due.localeCompare(b.due));
  const sum = kind => actual.reduce((n,r)=>r.kind===kind ? n+r.amount : n,0);
  const salary=sum('salary'), income=sum('income'), transfer=sum('transfer'), expenses=sum('expense')+sum('payment');
  const pending=bills.reduce((n,b)=>n+(!b.paid && b.version.active ? b.version.amount : 0),0);
  const planned=pending + bills.reduce((n,b)=>n+(b.paid?.planned || 0),0);
  return { bills, actual, salary, income, expected:sum('expected'), transfer, expenses, pending, planned,
    otherExpenses:sum('expense'), balance:salary+income+transfer-expenses };
}
export function payBill(data, id, month, date, amount) {
  const bill = monthly(data,month).bills.find(b=>b.template.id===id);
  requireValue(bill?.version.active && !bill.paid, 'บิลนี้จ่ายแล้วหรือหยุดใช้งาน');
  data.entries.push(entry({kind:'payment',name:bill.version.name,month,bill:id,date,amount,planned:bill.version.amount}));
  return data;
}
// Each plan value is the whole month including received / paid amounts.
export function goal({salary,income,transfer,bills,living,savings,days}) {
  requireValue([salary,income,transfer,bills,living,savings].every(n=>Number.isSafeInteger(n) && n>=0) &&
    Number.isInteger(days) && days>=0 && days<=31,'ตรวจยอดเงินและจำนวนวันที่เหลือ');
  const need=bills+living+savings;
  const covered=salary+income+transfer;
  requireValue(Number.isSafeInteger(need) && Number.isSafeInteger(covered));
  const gap=Math.max(0,need-covered);
  return { need,covered,gap,daily:!gap ? 0 : days ? Math.ceil(gap/(100*days)) : null };
}

const baht = amount => (amount/100).toLocaleString('th-TH',{maximumFractionDigits:2})+' บาท';
const thai = date => new Date(date+'T00:00:00Z').toLocaleDateString('th-TH',{
  timeZone:'Asia/Bangkok', day:'numeric',month:'short',year:'numeric'
});
const thaiMonth = month => new Date(month+'-01T00:00:00Z').toLocaleDateString('th-TH',{
  timeZone:'Asia/Bangkok',month:'long',year:'numeric'
});
function group(cls,...nodes) {
  const box=el('div',null,cls);
  box.append(...nodes);
  return box;
}
function field(label, value='', type='text', options=[]) {
  const wrap=el('label',label);
  const input=el(options.length?'select':'input');
  if (options.length) {
    for (const [key,name] of options) input.add(new Option(name,key));
  } else if (type==='money' || type==='days') {
    input.inputMode=type==='money'?'decimal':'numeric';
  } else input.type=type==='note'?'text':type;
  input.value=value;
  input.autocomplete='off';
  input.maxLength=type==='text'?80:200;
  wrap.append(input);
  if (type==='date' || type==='month') {
    input.setAttribute('aria-label',label);
    const hint=el('small',null,'life-muted');
    const update=()=>{ hint.textContent=input.value ? (type==='date' ? thai(input.value) : thaiMonth(input.value)) : ''; };
    input.addEventListener('input',update);
    update();
    wrap.append(hint);
  }
  return {wrap,input,get value(){return input.value.trim();}};
}
const row = (label,value) => group('life-row',el('span',label),el('strong',value));
const card = (...nodes) => group('life-card',...nodes);
const muted = value => el('p',value,'life-muted');
const line = (label,amount) => row(label,baht(amount));
const cashHelp = 'บัตรเครดิตจดเมื่อจ่ายบิลจริงเท่านั้น ไม่จดซ้ำตอนรูด และไม่รวมต้นทุนที่หักในสมุดขับรถแล้ว';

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

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(label, action, cls) {
  const btn = el('button', label, cls);
  btn.type = 'button';
  btn.onclick = action;
  return btn;
}
function mount(driver) {
  const root = el('section', null, 'life');
  root.id = 'vroomi-life';
  const toggle = el('div', null, 'life-switch');
  const panel = el('div');
  const notice = el('div');
  notice.setAttribute('role', 'status');
  const home = button('งานขับรถ', () => switchBook(false));
  const personal = button('ชีวิตส่วนตัว', () => switchBook(true));
  toggle.append(home, personal);
  root.append(toggle, notice, panel);
  document.querySelector('body > div').before(root);
  let store, state, draft;
  function warn(error) {
    notice.className = 'life-warning';
    notice.textContent = error.name === 'Error' ? error.message : 'ทำรายการไม่ได้ กรุณาตรวจไฟล์หรือพื้นที่จัดเก็บ';
  }
  function switchBook(open) {
    document.body.classList.toggle('life-open', open);
    home.setAttribute('aria-pressed', String(!open));
    personal.setAttribute('aria-pressed', String(open));
    if (!open) {
      draft=driver.active() && panel.querySelector('form') ? Array.from(panel.childNodes) : null;
    }
    panel.replaceChildren();
    notice.replaceChildren();
    notice.className = '';
    if (open) {
      try {
        store = lifeStore(driver);
        const loaded = store.read();
        if (draft && loaded.revision === state?.revision) panel.append(...draft);
        else {
          state = loaded;
          render();
        }
        draft=null;
      } catch (error) { warn(error); }
    }
  }
  window.addEventListener('storage', event => {
    if (!driver.active() || event.key === store?.key || event.key === null) {
      switchBook(false);
      draft=null;
    }
  });
  const current = () => bangkok().slice(0,7);
  let month = current(), busy = false, undoTimer;
  const localNote = 'ข้อมูลชีวิตส่วนตัวเก็บอยู่ในอุปกรณ์นี้ ยังไม่ได้ซิงก์ข้ามเครื่อง';
  const dateDefault = () => month===current() ? bangkok() : month+'-01';

  function show(...nodes) {
    panel.replaceChildren(...nodes);
    window.scrollTo({top:0,behavior:'instant'});
    const heading=panel.querySelector('h1');
    if (heading) {
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
    }
  }
  async function save(change, message='บันทึกแล้ว', undo=false, next=render) {
    if (busy) return;
    busy=true;
    root.inert=true;
    const previous=state;
    try {
      const saved=await store.write(state.revision,change);
      if (!driver.active() || !document.body.classList.contains('life-open')) return;
      state=saved;
      clearTimeout(undoTimer);
      notice.className='life-status';
      notice.replaceChildren(el('span',message));
      if (undo) {
        const until=Date.now()+5000;
        const revert=button('ย้อนกลับ',()=>{
          if (Date.now()<until && state===saved) save(()=>structuredClone(previous),'คืนรายการแล้ว',false,next);
        });
        notice.append(revert);
        undoTimer=setTimeout(()=>revert.remove(),5000);
      }
      root.inert=false;
      next();
    } catch (error) { warn(error); notice.scrollIntoView({block:'center'}); }
    finally { busy=false; root.inert=false; }
  }
  function form(title, fields, submit, action, back=render, help='') {
    notice.replaceChildren();
    const box = el('form',null,'life-card');
    box.autocomplete='off';
    const ok=el('button',submit,'life-primary');
    ok.type='submit';
    box.append(...fields.map(f=>f.wrap),muted(help),ok,button('ยกเลิก',back));
    box.onsubmit=event=>{
      event.preventDefault();
      try { action(); } catch (error) { warn(error); notice.scrollIntoView({block:'center'}); }
    };
    show(el('h1',title),box);
    return box;
  }
  function remove(r, back) {
    save(data=>{
      data.entries=data.entries.filter(x=>x.id!==r.id);
      return data;
    },r.kind==='payment'?'ยกเลิกการจ่ายแล้ว':'ลบรายการแล้ว',true,back);
  }
  function edit(kind,prior,confirm=false) {
    const isExpense=kind==='expense';
    const isIncome=['salary','income','expected'].includes(kind);
    const type=field('ประเภทรายรับ',kind,'text',['income','expected','salary'].map(k=>[k,k==='salary'?'เงินเดือนที่ได้รับแล้ว':types[k]]));
    const name=field('ชื่อรายการ',prior?.name ?? (isExpense || kind==='income'?'':types[kind]));
    const category=field('หมวดรายจ่าย',prior?.category || categories[0],'text',categories.map(c=>[c,c]));
    const amount=field('จำนวนเงิน (บาท)',prior?prior.amount/100:'','money');
    const date=field('วันที่',confirm ? bangkok() : (prior?.date || dateDefault()),'date');
    const note=field('หมายเหตุ (ไม่บังคับ)',prior?.note || '','note');
    const fields=[...(isIncome && !confirm?[type]:[]),name,...(isExpense?[category]:[]),amount,date,note];
    const title=confirm?'ยืนยันเงินเดือนที่ได้รับ':prior?'แก้ไขรายการ':isIncome?'จดรายรับ':isExpense?'จดรายจ่าย':'กันเงินจากงานขับรถ';
    const help=isExpense?cashHelp:isIncome?'เลือก “รอรับเงินเดือน” สำหรับยอดคาดไว้ เมื่อตรวจยอดจริงแล้วจึงยืนยันรับเงิน':'จดเฉพาะเงินที่นำมาใช้ส่วนตัวแล้ว ยอดนี้ไม่ลดกำไรงานขับรถ';
    form(title,fields,confirm?'ยืนยันรับเงิน':'บันทึก',()=>{
      const k=isIncome ? type.value : kind;
      const value=satang(amount.value);
      requireValue(value>0,'กรอกจำนวนมากกว่า 0 บาท');
      requireValue(date.value && date.value.slice(0,7)<=current(),'กรุณาตรวจเดือนและวันที่');
      const record=entry({kind:k,name:name.value || (['expected','salary'].includes(k)?'เงินเดือน':''),
        amount:value,date:date.value,note:note.value,category:isExpense?category.value:''},prior);
      save(data=>{
        data.entries=data.entries.filter(r=>r.id!==record.id).concat(record);
        return data;
      },'บันทึกแล้ว',false,()=>{ month=record.date.slice(0,7); render(); });
    },render,help);
  }
  function editBill(bill) {
    const v=bill?.version;
    const name=field('ชื่อบิล',v?.name);
    const amount=field('ยอดตามแผน (บาท)',v?v.amount/100:'','money');
    const day=field('ครบกำหนดวันที่ (1–31)',v?.day,'days');
    const start=field('เริ่มเดือน',month,'month');
    start.input.max=current();
    const active=field('สถานะ',v?.active===false?'off':'on','text',[['on','ใช้งาน'],['off','หยุดใช้']]);
    form(v?'แก้ไขบิล':'เพิ่มบิลประจำ',[name,amount,day,...(v?[]:[start]),active],'บันทึกบิล',()=>{
      const from=v?month:start.value;
      requireValue(validMonth(from) && from<=current(),'เลือกเดือนเริ่มต้นไม่เกินเดือนนี้');
      requireValue(/^\d{1,2}$/.test(day.value) && +day.value>=1 && +day.value<=31,'กรอกวันที่ 1 ถึง 31');
      const version={name:name.value,amount:satang(amount.value),day:+day.value,start:from,active:active.value==='on'};
      save(d=>saveBill(d,version,bill?.template),'บันทึกบิลแล้ว',false,()=>{month=from; billsView();});
    },billsView,'ใช้ตั้งแต่ '+thaiMonth(month)+' จนกว่าจะมีการเปลี่ยนแผน ยอดที่จ่ายแล้วจะคงเดิม วันเกินสิ้นเดือนจะใช้วันสุดท้าย');
  }
  function pay(b) {
    const amount=field('ยอดจ่ายจริง (บาท)',b.version.amount/100,'money');
    const date=field('วันที่จ่ายจริง',bangkok(),'date');
    date.input.max=bangkok();
    form('จ่าย '+b.version.name,[amount,date],'ยืนยันจ่ายแล้ว',()=>{
      const value=satang(amount.value);
      save(data=>payBill(data,b.template.id,month,date.value,value),'บันทึกการจ่ายแล้ว',false,billsView);
    },billsView,'บิล '+thaiMonth(month)+' จ่ายเต็มบิลครั้งเดียว รายจ่ายนับตามวันที่จ่ายจริง');
  }
  function billsView() {
    const {bills,pending}=monthly(state,month);
    show(button('‹ กลับหน้าสรุป',render),el('h1','บิลประจำเดือน'),muted(thaiMonth(month)),
      line('ยังรอจ่าย',pending),button('+ เพิ่มบิลประจำ',()=>editBill(),'life-primary'),muted(cashHelp));
    for (const b of bills) {
      const {paid,version:v}=b;
      const item=card(line(paid?.name || v.name,paid?.amount || v.amount),
        muted(paid?'จ่ายแล้ว '+thai(paid.date):v.active?'ครบกำหนด '+thai(b.due):'หยุดใช้แล้ว'));
      const controls=group('life-actions',button('แก้ไขบิล',()=>editBill(b)));
      if (paid) controls.append(button('ยกเลิกการจ่าย',()=>remove(paid,billsView),'life-danger'));
      else if (v.active) controls.append(button('จ่ายบิล',()=>pay(b),'life-primary'));
      item.append(controls);
      panel.append(item);
    }
  }
  function files() {
    const download=button('สำรองเป็นไฟล์ JSON',()=>{
      try {
        const url=URL.createObjectURL(new Blob([store.backup()],{type:'application/json'}));
        const a=el('a');
        a.href=url;
        a.download='vroomi-life-'+bangkok()+'.json';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      } catch (error) { warn(error); }
    });
    const file=field('กู้คืนในสมุดว่างเท่านั้น','','file');
    file.input.accept='.json';
    file.input.disabled=Boolean(state.revision);
    file.input.onchange=async()=>{
      const selected=file.input.files[0];
      if (!selected) return;
      try {
        requireValue(selected.size<=16*1024*1024,'ไฟล์ใหญ่เกินไป');
        const restored=validate(JSON.parse(await selected.text()),driver.scope);
        if (!driver.active() || !file.input.isConnected || state.revision!==null) return;
        form('กู้คืนข้อมูลชีวิตส่วนตัว',[],'ยืนยันกู้คืน',()=>save(data=>{
          requireValue(data.revision===null,'กู้คืนได้เฉพาะสมุดว่าง');
          return restored;
        },'กู้คืนแล้ว'),files,
          restored.entries.length+' รายการ และ '+restored.bills.length+' บิลประจำ');
      } catch(error) { warn(error); }
    };
    const clear=button('ลบข้อมูลชีวิตส่วนตัว',()=>{
      const word=field('พิมพ์ ลบ เพื่อยืนยัน');
      form('ลบเฉพาะสมุดชีวิตส่วนตัว',[word],'ยืนยันลบ',()=>{
        requireValue(word.value==='ลบ','พิมพ์ ลบ เพื่อยืนยัน');
        save(()=>null,'ลบข้อมูลชีวิตส่วนตัวแล้ว');
      },files,'ลบทุกเดือนในโปรไฟล์นี้ ย้อนกลับไม่ได้ กรุณาสำรองข้อมูลก่อน');
    },'life-danger');
    show(button('‹ กลับหน้าสรุป',render),el('h1','ข้อมูลบนเครื่อง'),muted(localNote),
      card(muted('ใช้ข้อมูลทดสอบเท่านั้น ไฟล์ไม่มีการเข้ารหัส เก็บไว้ในที่ปลอดภัยและกู้คืนในโปรไฟล์เดิม'),download,file.wrap,clear));
  }
  function turn(delta) {
    const date=new Date(month+'-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth()+delta);
    month=date.toISOString().slice(0,7);
    render();
  }
  function plan() {
    const m=monthly(state,month);
    const money=(label,value=0)=>field(label,value/100,'money');
    const salary=money('เงินเดือนสุทธิทั้งเดือน',Math.max(m.salary,m.expected));
    const income=money('รายได้เสริมสุทธิทั้งเดือน',m.income);
    const transfer=money('กันจากงานขับรถแล้ว',m.transfer);
    const bills=money('บิลประจำเดือนทั้งหมด',m.planned);
    const living=money('ค่าใช้จ่ายอื่นทั้งเดือน',m.otherExpenses);
    const savings=money('เป้าหมายเงินเก็บ');
    const days=field('วันที่วางแผนออกขับที่เหลือ','','days');
    const output=el('div');
    output.setAttribute('role','status');
    const fields=[salary,income,transfer,bills,living,savings,days];
    function calculate() {
      const amounts=fields.slice(0,6).map(f=>satang(f.value));
      requireValue(/^\d{1,2}$/.test(days.value),'กรอกจำนวนวันเป็นเลขเต็ม 0 ถึง 31');
      requireValue(amounts[0]>=m.salary && amounts[1]>=m.income && amounts[4]>=m.otherExpenses,
        'ยอดทั้งเดือนต้องรวมรายรับและค่าใช้จ่ายอื่นที่จดแล้วด้วย');
      const [salary,income,transfer,bills,living,savings]=amounts;
      const result=goal({salary,income,transfer,bills,living,savings,days:Number(days.value)});
      const advice=!result.gap ? 'รายได้ตามแผนครอบคลุมเป้าหมายแล้ว' : result.daily===null ?
        'ไม่มีวันออกขับเหลือ ลองทบทวนแผนรายได้และรายจ่ายอีกครั้ง' :
        'เฉลี่ยวันละ '+baht(result.daily*100);
      notice.replaceChildren();
      output.replaceChildren(card(line('ต้องใช้ทั้งเดือน',result.need),line('รายได้ที่นับแล้ว',result.covered),
        line('ยังขาด',result.gap),el('h2',advice),
        muted('เป็นเพียงแนวทางกันเงินใช้ส่วนตัว เป้ากำไรขับรถเดิมยังเหมือนเดิม หากต้องขับนานเกินไป ให้พักและทบทวนรายรับรายจ่าย')));
      output.scrollIntoView({block:'nearest'});
    }
    const box=form('เดือนนี้ต้องหาเงินเพิ่มอีกเท่าไร?',fields,'คำนวณ',calculate,render,
      'ทดลองคำนวณเท่านั้น ไม่บันทึกทับสมุดทั้งสอง ยอดค่าใช้จ่ายอื่นไม่รวมบิลและต้นทุนรถที่หักแล้ว');
    box.before(card(el('h2','จดแล้ว · '+thaiMonth(month)),line('เงินเดือน',m.salary),line('รายได้เสริม',m.income),
      line('กันมาใช้แล้ว',m.transfer),line('ค่าใช้จ่ายอื่น',m.otherExpenses)),
      el('h2','แผนทั้งเดือน (บาท)'),muted('กรอกยอดรวมทั้งเดือนที่รวมส่วนที่รับหรือจ่ายแล้วไว้ด้วย ไม่ต้องบวกซ้ำ'));
    box.addEventListener('input',()=>output.replaceChildren());
    box.after(output);
  }
  function render() {
    const m=monthly(state,month);
    const prev=button('‹',()=>turn(-1)), next=button('›',()=>turn(1));
    prev.ariaLabel='เดือนก่อน'; next.ariaLabel='เดือนถัดไป';
    prev.disabled=month==='1900-01'; next.disabled=month===current();
    const hero=card(el('p','เงินเหลือจากรายการที่บันทึก'),el('strong',baht(m.balance),'life-amount'),
      line('รายรับที่ได้รับแล้ว',m.income+m.salary),line('กันจากงานขับรถ',m.transfer),
      line('รายจ่ายที่จ่ายแล้ว',m.expenses));
    hero.classList.add('life-hero');
    show(group('life-calendar',prev,el('h1',thaiMonth(month)),next),hero,
      group('life-actions',button('+ จดรายรับ',()=>edit('income'),'life-primary'),button('− จดรายจ่าย',()=>edit('expense'),'life-secondary')),
      card(line('บิลที่ยังรอจ่าย',m.pending),line('เงินเดือนที่รอรับ',m.expected),
        button('จัดการบิลประจำเดือน ›',billsView,'life-secondary')),
      card(line('กำไรสุทธิขับรถ',Math.round(driver.profit(month)*100)),
        muted('ดูประกอบเท่านั้น ยอดคงเหลือนับเฉพาะเงินที่กันมาแล้ว'),button('กันเงินจากงานขับรถ',()=>edit('transfer'),'life-secondary')));
    hero.after(muted(localNote));
    if (month!==current()) hero.before(button('กลับเดือนนี้',()=>{month=current();render();}));
    if (month===current()) panel.append(button('เดือนนี้ต้องหาเงินเพิ่มอีกเท่าไร?',plan,'life-secondary'));
    panel.append(el('h2','รายการในเดือนนี้'));
    if (!m.actual.length) panel.append(muted('ยังไม่มีรายการ ลองเริ่มจากรายรับหรือรายจ่ายวันนี้'));
    for (const r of m.actual.sort((a,b)=>b.date.localeCompare(a.date)||b.updated-a.updated)) {
      const item=card(line(r.name,r.amount),muted([types[r.kind],r.category,thai(r.date),r.note].filter(Boolean).join(' · ')));
      if (r.kind==='payment') item.append(muted('บิล '+thaiMonth(r.month)),button('ยกเลิกการจ่าย',()=>remove(r,render)));
      else {
        if (r.kind==='expected') item.append(button('ยืนยันรับเงิน',()=>edit('salary',r,true),'life-primary'));
        item.append(group('life-actions',button('แก้ไข',()=>edit(r.kind,r)),button('ลบ',()=>remove(r,render),'life-danger')));
      }
      panel.append(item);
    }
    panel.append(button('สำรอง / กู้คืน / ลบข้อมูล',files,'life-secondary'));
  }
  switchBook(false);
}
if (typeof window !== 'undefined' && location.hostname === '127.0.0.1') {
  window.addEventListener('vroomi-life-preview', event => mount(event.detail), { once:true });
}
