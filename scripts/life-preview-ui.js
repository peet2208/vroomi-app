// Existing loopback-only test controls. No app shell or production navigation changes.
export * from '../public/vroomi-life.js';
import {requireValue, validate, validMonth, types, categories, lifeStore, bangkok, post, removeEntry, unpayBill, monthly,
  saveBill, payBill, satang, statement} from '../public/vroomi-life.js';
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
  const root=driver.root;
  root.className='life';
  const toggle = el('div', null, 'life-switch');
  const panel = el('div');
  const notice = el('div');
  notice.setAttribute('role', 'status');
  const home = button('งานขับรถ', () => switchBook(false));
  const personal = button('ชีวิตส่วนตัว', () => switchBook(true));
  toggle.append(home, personal);
  root.replaceChildren(toggle, notice, panel);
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
  function release() {
    clearTimeout(undoTimer);
    switchBook(false);
    state=store=draft=null;
  }
  window.addEventListener('pagehide',release);
  window.addEventListener('storage', event => {
    if (!driver.active() || event.key === store?.key || event.key === null) {
      release();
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
    if (r.kind==='payment') {
      form('ยกเลิกการจ่าย '+r.name,[],'ยืนยันยกเลิกการจ่าย',
        ()=>save(d=>unpayBill(d,r.bill,r.month,true),'ยกเลิกการจ่ายแล้ว',true,back),back,baht(r.amount));
    } else save(d=>removeEntry(d,r.id),'ลบรายการแล้ว',true,back);
  }
  function edit(kind,prior,confirm=false) {
    const isExpense=kind==='expense' || kind==='refund';
    const incomes=['income','salary','freelance','other','expected'];
    const isIncome=incomes.includes(kind);
    const type=field('ประเภทรายรับ',kind,'text',incomes.map(k=>[k,k==='salary'?'เงินเดือนที่ได้รับแล้ว':types[k]]));
    const name=field('ชื่อรายการ',prior?.name ?? (isExpense || kind==='income'?'':types[kind]));
    const options=categories.filter(c=>c!==categories[3]);
    if (prior?.category && !options.includes(prior.category)) options.push(prior.category);
    const category=field('หมวดรายจ่าย',prior?.category || categories[1],'text',options.map(c=>[c,c]));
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
      const fields={kind:k,name:name.value || (['expected','salary'].includes(k)?'เงินเดือน':''),
        amount:value,date:date.value,note:note.value,category:isExpense?category.value:''};
      save(d=>post(d,fields,prior?.id),'บันทึกแล้ว',false,()=>{month=fields.date.slice(0,7);render()});
    },render,help);
  }
  function editBill(bill) {
    const v=bill?.version;
    const name=field('ชื่อบิล',v?.name);
    const amount=field('ยอดตามแผน (บาท)',v?v.amount/100:'','money');
    const day=field('ครบกำหนดวันที่ (1–31)',v?.day,'days');
    const start=field('เริ่มเดือน',bill?.month??month,'month');
    const category=field('หมวดบิล',v?.category??categories[5],'text',categories.map(c=>[c,c]));
    start.input.max=current();
    const active=field('สถานะ',v?.active===false?'off':'on','text',[['on','ใช้งาน'],['off','หยุดใช้']]);
    form(v?'แก้ไขบิล':'เพิ่มบิลประจำ',[name,category,amount,day,...(v?[]:[start]),active],'บันทึกบิล',()=>{
      const from=bill?.month??start.value;
      requireValue(validMonth(from) && from<=current(),'เลือกเดือนเริ่มต้นไม่เกินเดือนนี้');
      requireValue(/^\d{1,2}$/.test(day.value) && +day.value>=1 && +day.value<=31,'กรอกวันที่ 1 ถึง 31');
      const version={...v,category:category.value,name:name.value,amount:satang(amount.value),day:+day.value,start:from,active:active.value==='on'};
      save(d=>saveBill(d,version,bill?.template),'บันทึกบิลแล้ว',false,()=>{month=from; billsView();});
    },billsView,'ใช้ตั้งแต่ '+thaiMonth(month)+' จนกว่าจะมีการเปลี่ยนแผน ยอดที่จ่ายแล้วจะคงเดิม วันเกินสิ้นเดือนจะใช้วันสุดท้าย');
  }
  function pay(b) {
    const amount=field('ยอดจ่ายจริง (บาท)',b.version.amount/100,'money');
    const date=field('วันที่จ่ายจริง',bangkok(),'date');
    date.input.max=bangkok();
    form('จ่าย '+b.version.name,[amount,date],'ยืนยันจ่ายแล้ว',()=>{
      const value=satang(amount.value);
      save(data=>payBill(data,b.template.id,b.month,date.value,value),'บันทึกการจ่ายแล้ว',false,billsView);
    },billsView,'บิล '+thaiMonth(b.month)+' จ่ายเต็มบิลครั้งเดียว รายจ่ายนับตามวันที่จ่ายจริง');
  }
  function billsView() {
    const {bills,carry,outstanding}=monthly(state,month);
    show(button('‹ กลับหน้าสรุป',render),el('h1','บิลประจำเดือน'),muted(thaiMonth(month)),
      line('ยังรอจ่าย',outstanding),button('+ เพิ่มบิลประจำ',()=>editBill(),'life-primary'),muted(cashHelp));
    for (const b of [...carry,...bills]) {
      const {paid,version:v}=b;
      const item=card(line(paid?.name || v.name,paid?.amount || v.amount),
        muted(paid?'จ่ายแล้ว '+thai(paid.date):v.active?b.status+' '+thai(b.due):'หยุดใช้แล้ว'));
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
  function render() {
    const m=statement(state,{...driver.read(),month});
    const prev=button('‹',()=>turn(-1)), next=button('›',()=>turn(1));
    prev.ariaLabel='เดือนก่อน'; next.ariaLabel='เดือนถัดไป';
    prev.disabled=month==='1900-01'; next.disabled=month===current();
    const hero=card(el('p',m.cash?.label??'ยอดสุทธิของเดือน'),el('strong',baht(m.cash?.available??m.balance),'life-amount'),
      line('รายรับที่ได้รับแล้ว',m.income+m.salary),
      line('รายจ่ายที่จ่ายแล้ว',m.expenses));
    hero.classList.add('life-hero');
    show(group('life-calendar',prev,el('h1',thaiMonth(month)),next),hero,
      group('life-actions',button('+ จดรายรับ',()=>edit('income'),'life-primary'),button('− จดรายจ่าย',()=>edit('expense'),'life-secondary')),
      card(line('บิลที่ยังรอจ่าย',m.outstanding),line('เงินเดือนที่รอรับ',m.expected),
        button('จัดการบิลประจำเดือน ›',billsView,'life-secondary')),
      card(line('กำไรสุทธิขับรถ',m.profit),
        button(m.budget?'แก้งบในเครื่องมือ':'ยังไม่ตั้งงบ · วางแผนเป้าหมายชีวิต',()=>{switchBook(false); driver.planner()})));
    hero.after(muted(localNote));
    if (month!==current()) hero.before(button('กลับเดือนนี้',()=>{month=current();render();}));
    panel.append(el('h2','รายการในเดือนนี้'));
    if (!m.actual.length) panel.append(muted('ยังไม่มีรายการ ลองเริ่มจากรายรับหรือรายจ่ายวันนี้'));
    for (const r of m.actual.sort((a,b)=>b.date.localeCompare(a.date)||b.updated-a.updated)) {
      const item=card(line(r.name,r.amount),muted([types[r.kind],r.category,thai(r.date),r.note].filter(Boolean).join(' · ')));
      if (r.kind==='payment') item.append(muted('บิล '+thaiMonth(r.month)),button('ยกเลิกการจ่าย',()=>remove(r,render)));
      else if (!['adjust','opening','card','deposit','withdraw'].includes(r.kind)) {
        if (r.kind==='expected') item.append(button('ยืนยันรับเงิน',()=>edit('salary',r,true),'life-primary'));
        item.append(group('life-actions',button('แก้ไข',()=>edit(r.kind,r)),button('ลบ',()=>remove(r,render),'life-danger')));
      }
      panel.append(item);
    }
    panel.append(button('สำรอง / กู้คืน / ลบข้อมูล',files,'life-secondary'));
  }
  switchBook(true);
}
window.addEventListener('vroomi-life-preview', e=>mount(e.detail),{once:true});
