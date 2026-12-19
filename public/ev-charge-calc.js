// Thai-market examples by trim. A missing rating requires the driver's own value.
export const models = [
  ['dolphin-std23','BYD Dolphin Standard 2023',44.9,'บีวายดี ดอลฟิน โลมา'],
  ['atto-ext','BYD Atto 3 Extended',60.48,'บีวายดี แอทโต้ อัตโต้'],
  ['es','AION ES',55.2,'ไอออน เอส'],
  ['y490','AION Y Plus 490',63.2,'ไอออน วายพลัส'],
  ['mg4-51','MG4 51 kWh',51,'เอ็มจี4'],
  ['neta-v','NETA V',38.54,'เนต้า วี'],
  ['dolphin-ext','BYD Dolphin Extended',60.48,'บีวายดี ดอลฟิน โลมา'],
  ['dolphin-std','BYD Dolphin Standard 50.25',50.25,'บีวายดี ดอลฟิน โลมา'],
  ['atto-std','BYD Atto 3 Standard',50.25,'บีวายดี แอทโต้ อัตโต้'],
  ['seal','BYD Seal Premium',82.56,'บีวายดี ซีล'],
  ['m6','BYD M6 Extended',71.8,'บีวายดี เอ็ม6'],
  ['sealion','BYD Sealion 7 Premium',82.5,'บีวายดี ซีไลออน'],
  ['v602','AION V 602',75.2,'ไอออน วี'],
  ['ut420','AION UT 420',50.27,'ไอออน ยูที'],
  ['mg-ep','MG EP',50.3,'เอ็มจี อีพี'],
  ['mg-es','MG ES',51,'เอ็มจี อีเอส'],
  ['mg-zs','MG ZS EV 2022',50.3,'เอ็มจี แซดเอส'],
  ['neta-v2','NETA V-II',36.1,'เนต้า วีทู neta v2'],
  ['neta-x','NETA X 480 Smart',62,'เนต้า เอ็กซ์'],
  ['cat','ORA Good Cat 400',47.788,'โอร่า กู๊ดแคท แมว'],
  ['s07','DEEPAL S07',66.8,'ดีพอล ดีพาล ฉางอาน changan'],
  ['l07','DEEPAL L07',66.8,'ดีพอล ดีพาล ฉางอาน changan'],
  ['lumin','CHANGAN Lumin L DC',28.08,'ฉางอาน ลูมิน'],
  ['c5','OMODA C5 EV',61,'โอโมดา ซี5'],
  ['model3','Tesla Model 3',null,'เทสลา เทสล่า โมเดล3'],
  ['modely','Tesla Model Y',null,'เทสลา เทสล่า โมเดลวาย']
].map(([id,name,kwh,aliases]) => ({id,name,kwh,aliases}));

const normalized = s => s.toLowerCase().replace(/[\s.-]+/g,'');
export function suggestions(text) {
  const query = normalized(text);
  return models.filter(m => normalized(m.name+' '+m.aliases).includes(query))
    .sort((a,b) => Number(normalized(b.name).startsWith(query)) - Number(normalized(a.name).startsWith(query)))
    .slice(0,6);
}
const stations = ['กำหนดเอง', 'PEA VOLTA', 'EV Station PluZ', 'EA Anywhere', 'EleXA'];
const defaults = [[7, 6], [6.9, 5.9], [7.9, 6.6], [8.5, 6.5], [7.7, 7.7]];
const amounts = [100, 200, 300, 500];
const key = 'vroomi_ev_calc_v1';

export function onPeak(ms = Date.now()) {
  const thai = new Date(ms + 7 * 3600000);
  return thai.getUTCDay() >= 1 && thai.getUTCDay() <= 5 &&
    thai.getUTCHours() >= 9 && thai.getUTCHours() < 22;
}

const rounded = n => Math.round(n * 100 + 1e-8) / 100;
const validPrice = n => Number.isFinite(n) && n >= 0.1 && n === rounded(n) && n <= 999;
export function calculate({ capacity, current, rate, target, budget, stop = 100 }) {
  if (!(capacity > 0 && capacity <= 1000 && current >= 0 && current < 100 &&
        [capacity, current].every(Number.isFinite) && validPrice(rate))) return null;
  const byMoney = budget !== undefined;
  if (byMoney ? !(Number.isInteger(stop) && current < stop && stop <= 100 && budget >= 1 && budget <= 1000000 && rounded(budget) === budget)
              : !(Number.isFinite(target) && target > current && target <= 100)) return null;
  // 91% of metered energy reaches the battery. Keep full precision until display.
  const costPerPoint = capacity / 100 / 0.91 * rate;
  const gain = byMoney ? Math.min(stop - current, budget / costPerPoint) : target - current;
  const used = gain * costPerPoint;
  const recommended = Math.floor(used + 1e-9);
  return { recommended, recommendedEnd: rounded(current + recommended / costPerPoint),
    gain, end: current + gain, units: used / rate, charge: rounded(used),
    excess: byMoney ? rounded(budget - rounded(used)) : 0 };
}

const money = n => '฿' + n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const validCapacity = n => Number.isFinite(n) && n > 0 && n <= 1000;
export function preferences(raw) {
  const saved = raw || {};
  const legacy = typeof saved.car === 'string' && saved.car !== 'กำหนดเอง' ? saved.car : '';
  const name = typeof saved.displayName === 'string' ? saved.displayName : legacy;
  const model = models.find(m => m.id === saved.modelId);
  const rates = defaults.map((row,i) => row.map((price,j) => {
    const n = saved.rates?.[i]?.[j];
    return validPrice(n) ? n : price;
  }));
  const capacity = validCapacity(saved.capacityKwh) ? saved.capacityKwh : saved.capacity;
  return {
    displayName:name.trim().slice(0,60), modelId:model?.id || null,
    capacityKwh:validCapacity(capacity) ? capacity : null,
    station:stations.includes(saved.station) ? saved.station : '',
    period:['on','off'].includes(saved.period) ? saved.period : 'auto',
    stop:Number.isInteger(saved.stop) && saved.stop > 0 && saved.stop <= 100 ? saved.stop : 100,
    rates, manual:rates.map((pair,i) => pair.map((n,j) =>
      saved.manual?.[i]?.[j] === true || n !== defaults[i][j]))
  };
}

const chips = (name, list, suffix='') => list.map(v =>
  `<button type="button" data-${name}="${v}">${v}${suffix}</button>`).join('');
const input = (id,label,value='',step='1') =>
  `<input id="evcalc-${id}" aria-label="${label}" type="number" step="${step}" inputmode="${step === '1'?'numeric':'decimal'}" value="${value}">`;

const style = `
#ev-prepaid {color:var(--ink-main);font-size:.94rem;line-height:1.4;overflow-wrap:anywhere}
#ev-prepaid [hidden], #ev-prepaid[hidden], #ev-prepaid dialog:not([open]) {display:none!important}
#ev-prepaid summary {cursor:pointer;font-weight:700;padding:.72rem;background:var(--sage-soft);border-radius:1rem;min-height:44px}
#ev-prepaid section, #ev-prepaid .stack {display:grid;grid-template-columns:minmax(0,1fr);gap:.44rem}
#ev-prepaid section {padding:.7rem}
#ev-prepaid .row {display:flex;align-items:center;gap:.3rem}
#ev-prepaid .row>* {flex:1 1 0;min-width:0}
#ev-prepaid .line {display:flex;align-items:center;justify-content:space-between;gap:.25rem}
#ev-prepaid :is(input,button) {min-width:44px;min-height:44px;font:inherit;color:var(--ink-main);background:var(--bg-cream);border:1px solid var(--border-warm);border-radius:.85rem;padding:.25rem;line-height:1.2}
#ev-prepaid input {font-size:1rem;text-align:center;font-variant-numeric:tabular-nums;width:100%;appearance:textfield}
#ev-prepaid input::-webkit-inner-spin-button {appearance:none}
#ev-prepaid button {cursor:pointer;font-weight:600}
#ev-prepaid :focus-visible {outline:2px solid var(--ink-main);outline-offset:1px}
#ev-prepaid button[aria-pressed=true], #ev-prepaid .primary {background:var(--sage-soft);border:2px solid var(--sage);font-weight:700}
#ev-prepaid .pick {text-align:left;padding:.45rem .55rem;background:var(--bg-cream)}
#ev-prepaid .pick span {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#ev-prepaid .pick small {display:block;margin-top:.24rem;font-weight:500}
#ev-prepaid small {font-size:.82rem}
#ev-prepaid .modes {background:var(--bg-cream);padding:3px;border-radius:1rem}
#ev-prepaid .modes button {border:0}
#ev-prepaid .modes button[aria-pressed=true] {background:var(--card-bg);box-shadow:inset 0 -3px var(--sage),0 1px 5px #40281422}
#ev-prepaid .number {width:6rem;font-weight:700}
#ev-prepaid .step {display:flex;align-items:center;gap:.2rem}
#ev-prepaid .step input {width:3.4rem;font-weight:700}
#ev-prepaid .step button {font-size:1.35rem}
#ev-prepaid input[type=range] {accent-color:var(--sage);padding:0;appearance:auto;background:transparent;border:0;cursor:pointer;touch-action:pan-y}
#ev-prepaid .tight {font-size:.87rem}
#ev-prepaid .divider {border-top:1px solid var(--border-warm);padding-top:.45rem}
#ev-prepaid aside {padding:.65rem .8rem;background:var(--sage-soft);border-radius:1rem;font-variant-numeric:tabular-nums}
#ev-prepaid strong {font-size:1.65rem;line-height:1.3}
#evcalc-bar {display:flex;height:.75rem;background:var(--card-bg);border-radius:1rem;overflow:hidden;margin:.38rem 0}
#evcalc-old {background:var(--ink-soft)}
#evcalc-add {background:var(--sage)}
#evcalc-risk {background:var(--peach)}
#ev-prepaid #evcalc-warning {background:var(--peach-soft);border-left:4px solid var(--peach);padding:.25rem .38rem;border-radius:.6rem;margin-top:.35rem;font-size:.84rem}
#ev-prepaid #evcalc-use {flex-shrink:0}
#ev-prepaid #evcalc-note {text-align:center;font-size:.8rem}
#ev-prepaid table {width:100%;text-align:right;font-variant-numeric:tabular-nums}
#ev-prepaid :is(th,td) {padding:.4rem .1rem;border-bottom:1px solid var(--border-warm)}
#ev-prepaid tr>:first-child {text-align:left}
#ev-prepaid dialog {position:fixed;inset:auto 0 var(--ev-bottom,0px);margin:0 auto;width:min(100%,30rem);max-width:100%;max-height:min(85dvh,var(--ev-height,85vh));border:0;border-radius:1.4rem 1.4rem 0 0;padding:1rem 1rem max(1rem,env(safe-area-inset-bottom));color:var(--ink-main);background:var(--card-bg);overscroll-behavior:contain;overflow-y:auto}
#ev-prepaid dialog::backdrop {background:rgba(32,26,19,.48)}
body.dark-mode.eye-shield-on #ev-prepaid dialog::after {content:"";position:fixed;inset:0;background:rgba(48,28,10,.16);pointer-events:none}
#ev-prepaid dialog input[type=text] {text-align:left;padding:.65rem}
#ev-prepaid dialog h3 {font-weight:700;font-size:1.1rem}
#ev-prepaid .choices {display:grid;gap:.28rem;overflow:auto;max-height:calc(6 * 52px);overscroll-behavior:contain}
#ev-prepaid .choices button {padding:.35rem .55rem;text-align:left}
#ev-prepaid .choices button span:last-child {white-space:nowrap;font-size:.84rem}
#ev-prepaid .choices button[aria-selected=true] {border-color:var(--sage);background:var(--sage-soft)}
#ev-prepaid .stations {display:grid;gap:.4rem;grid-template-columns:repeat(2,minmax(0,1fr))}
#ev-prepaid .stations button:first-child {grid-column:1/-1}
#ev-prepaid button:disabled {opacity:.55;cursor:default}
#ev-prepaid dialog input::placeholder {color:var(--ink-soft)}
#ev-prepaid #evcalc-send {background:var(--sage-soft);box-shadow:0 2px 4px #4028140d}
html:is(.vroomi-font-lg,.vroomi-font-md) #ev-prepaid :is(section,.stack) {gap:5px}
html:is(.vroomi-font-lg,.vroomi-font-md) #ev-prepaid section {padding:9px}
html:is(.vroomi-font-lg,.vroomi-font-md) #ev-prepaid aside {padding:7px 10px}
@media(max-width:359px) {
  #ev-prepaid section {padding:.5rem}
  #ev-prepaid .row {gap:.16rem}
  #ev-prepaid .tight, #ev-prepaid .modes {font-size:.8rem}
  #ev-prepaid .row button:not(.pick) {padding:.1rem}
  #ev-prepaid .step input {width:2.8rem}
  #ev-prepaid .step {gap:.08rem}
  #ev-prepaid .step button {padding:0}
  #ev-prepaid .step input {width:44px}
  #ev-prepaid .pick {padding:.35rem;font-size:.81rem}
  #ev-prepaid .pick small {font-size:.75rem}
  #ev-prepaid #evcalc-note {font-size:.75rem}
}
`;

function template() {
  return `<style>${style}</style>
  <details class="cozy-card">
    <summary><svg class="v-ico v-ico-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true"><use href="#v-bolt"/></svg> คำนวณเติมเงินตู้ชาร์จ EV</summary>
    <section>
      <div class="row">
        <button type="button" class="pick" id="evcalc-edit" aria-haspopup="dialog"><span id="evcalc-model"></span><small id="evcalc-cap"></small></button>
        <button type="button" class="pick" id="evcalc-station" aria-haspopup="dialog"><span><svg class="v-ico v-ico-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true"><use href="#v-bolt"/></svg> <b id="evcalc-network"></b></span><small id="evcalc-summary"></small></button>
      </div>
      <div class="row modes">
        <button type="button" data-mode="target">อยากได้กี่ %</button>
        <button type="button" data-mode="budget">ใส่เงินกี่บาท</button>
      </div>
      <div>
        <div class="line"><label for="evcalc-current">แบตตอนนี้</label>
          <div class="step"><button type="button" data-step="-1" aria-label="ลดแบต 1%">−</button>
          ${input('current','แบตตอนนี้ (%)',20)}%<button type="button" data-step="1" aria-label="เพิ่มแบต 1%">+</button></div>
        </div>
        <input id="evcalc-slider" type="range" min="0" max="100" step="1" value="20" aria-label="เลื่อนระดับแบต (%)">
        <div class="row tight">${chips('current',[10,20,30,40,50],'%')}</div>
      </div>
      <div id="evcalc-goal" class="stack divider">
        <div class="line"><label for="evcalc-target">อยากให้แบตถึง (%)</label><div class="number">${input('target','เป้าหมาย (%)',80)}</div></div>
        <div class="row">${chips('target',[80,90,100],'%')}</div>
      </div>
      <div id="evcalc-cash" class="stack divider" hidden>
        <div class="line"><label for="evcalc-budget">เติมเงิน (บาท)</label><div class="number">${input('budget','เงินที่จะเติม',200,'0.01')}</div></div>
        <div class="row">${chips('budget',amounts)}</div>
        <div class="line tight"><label for="evcalc-stop">รถตั้งหยุดชาร์จที่</label>
          <div class="number" id="evcalc-custom" hidden>${input('stop','กำหนดจุดหยุด (%)',100)}</div>
        </div>
        <div class="row tight">${chips('stop',[80,90,100],'%')}<button type="button" data-stop="custom">ระบุเอง</button></div>
      </div>
      <aside aria-live="polite" aria-atomic="true">
        <small id="evcalc-rate"></small>
        <div><strong id="evcalc-answer"></strong></div>
        <div id="evcalc-detail">
          <div id="evcalc-bar" aria-hidden="true"><i id="evcalc-old"></i><i id="evcalc-add"></i><i id="evcalc-risk"></i></div>
          <div class="tight" id="evcalc-breakdown"></div>
          <div id="evcalc-warning" class="line" hidden><b id="evcalc-excess"></b><button type="button" id="evcalc-use">ใช้ยอดแนะนำ</button></div>
        </div>
      </aside>
      <small id="evcalc-note" role="status"></small>
      <button id="evcalc-send" class="primary" type="button"><svg class="v-ico v-ico-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true"><use href="#v-bolt"/></svg> ส่งยอดไปสมุดชาร์จไฟ</button>
      <table id="evcalc-table" hidden><caption>เทียบเร็วจากแบตตอนนี้</caption>
        <thead><tr><th>เติม</th><th>แบตถึง</th><th>จ่ายเกิน</th></tr></thead><tbody></tbody></table>
    </section>
  </details>
  <dialog aria-labelledby="evcalc-title">
    <div class="stack">
      <div class="line"><h3 id="evcalc-title"></h3><button type="button" id="evcalc-close" aria-label="ปิด" autofocus>✕</button></div>
      <div id="evcalc-car-panel" class="stack">
        <input id="evcalc-car" type="text" maxlength="60" autocomplete="off" role="combobox" aria-label="ชื่อรถของฉัน" aria-autocomplete="list" aria-controls="evcalc-list" placeholder="ชื่อรถของฉัน หรือค้นหารุ่นรถ">
        <div id="evcalc-list" class="choices" role="listbox" aria-label="รุ่นรถแนะนำ"></div>
        <small id="evcalc-reference"></small>
        <div class="line"><label for="evcalc-capacity">ความจุแบต (kWh)</label><div class="number">${input('capacity','ความจุแบต','','any')}</div></div>
      </div>
      <div id="evcalc-station-panel" class="stack" hidden>
        <div class="stations">${chips('station',stations)}</div>
        <div class="row tight"><button type="button" data-period="auto">อัตโนมัติ</button><button type="button" data-period="on">On-Peak</button><button type="button" data-period="off">Off-Peak</button></div>
        <small>On-Peak จ.–ศ. 09:00 ถึงก่อน 22:00 น. เวลาไทย</small>
        <div class="row"><label>On-Peak${input('on','ราคา On-Peak','','0.01')}</label><label>Off-Peak${input('off','ราคา Off-Peak','','0.01')}</label></div>
        <small id="evcalc-source"></small>
      </div>
      <button type="button" class="primary" id="evcalc-done">ใช้ค่านี้</button>
    </div>
  </dialog>`;
}

const peakNow = period => period === 'auto' ? onPeak() : period === 'on';
const wholePercent = n => Number.isInteger(n) && n > 0 && n <= 100;
const source = manual => manual ? 'ราคาที่คุณตั้งไว้' : 'ราคาตัวอย่าง • เช็กหน้าตู้';

function mount(root) {
  root.innerHTML = template();
  const panel = root.querySelector('details');
  const dialog = root.querySelector('dialog');
  const log = id => document.getElementById(id);
  const el = id => log('evcalc-' + id);
  const num = id => el(id).valueAsNumber;
  const put = (id,value) => { el(id).textContent = value; };
  const press = (name,value) => root.querySelectorAll('[data-'+name+']').forEach(btn =>
    btn.setAttribute('aria-pressed', String(btn.dataset[name] === String(value))));
  let raw;
  try { raw = JSON.parse(localStorage.getItem(key)); } catch { /* device preference unavailable */ }
  const state = preferences(raw);
  function save() {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* session only */ }
  }
  let mode = 'target';
  let custom = ![80,90,100].includes(state.stop);
  el('stop').value = state.stop;
  function render() {
    const cash = mode === 'budget';
    const peak = peakNow(state.period);
    const i = stations.indexOf(state.station);
    const j = peak ? 0 : 1;
    const rate = state.rates[i]?.[j];
    const current = num('current');
    const stop = num('stop');
    const capacity = state.capacityKwh;
    const base = { capacity, current, rate, stop };
    const validLevel = Number.isInteger(current) && current >= 0 && current <= 100;
    const result = validLevel && wholePercent(cash ? stop : num('target')) &&
      calculate({ ...base, [mode]: num(mode) });
    const preset = models.find(m => m.id === state.modelId && m.name === state.displayName);
    const shortName = preset ? preset.name.replace(/ (Standard|Extended|Premium|51 kWh).*$/, '') : state.displayName;
    put('model', '🚗 ' + (shortName || 'เลือกรถ'));
    el('edit').setAttribute('aria-label', state.displayName ? 'แก้ไข ' + state.displayName + ' ' + capacity + ' kWh' : 'เลือกรถ');
    put('cap', (capacity ? capacity + ' kWh' : 'ระบุความจุ') + ' ▾');
    const shortStation = state.station === 'EV Station PluZ' ? 'PluZ' : state.station;
    put('network',(shortStation || 'เลือกตู้ชาร์จ'));
    put('summary', (rate ? money(rate) + '/หน่วย' : 'เลือกราคา') + ' ▾');
    for (const id of ['current',mode]) press(id,num(id));
    press('mode',mode);
    press('stop',custom ? 'custom' : stop);
    el('custom').hidden = !custom;
    el('cash').hidden = !cash;
    el('goal').hidden = cash;
    if (validLevel) el('slider').value = current;
    el('detail').hidden = !result;
    el('table').hidden = !cash || !result;
    el('send').hidden = true;
    put('rate', rate ? (peak ? 'On-Peak' : 'Off-Peak') + ' · ' + source(state.manual[i][j]) : '');
    put('note','');
    if (!result) {
      put('answer', !capacity ? 'เลือกรถเพื่อเริ่มคำนวณ' : !rate ? 'เลือกตู้ชาร์จ' :
        !validLevel ? 'ระบุแบต 0–100%' : current === 100 ? 'แบตเต็มแล้ว' :
        !(cash ? wholePercent(stop) : wholePercent(num('target'))) ? 'ระบุเป้า 1–100%' :
        (cash ? stop : num('target')) <= current ? 'แบตถึงเป้าแล้ว' : 'ตรวจยอดเงินอีกครั้ง');
      return;
    }
    const {gain,end,charge,excess,recommended,recommendedEnd} = result;
    put('answer', cash ? 'แบตถึง ' + rounded(end) + '%' :
      recommended ? 'แนะนำ ฿' + recommended.toLocaleString('th-TH') : 'ต่ำกว่า ฿1');
    const risk = excess ? Math.min(32,Math.max(3,excess / num('budget') * 100)) : 0;
    el('old').style.width = current * (1-risk/100) + '%';
    el('add').style.width = gain * (1-risk/100) + '%';
    el('risk').style.width = risk + '%';
    el('warning').hidden = !excess;
    put('excess','เสี่ยงเงินค้าง ' + money(excess));
    el('use').hidden = recommended < 1;
    put('breakdown', 'ค่าชาร์จ ' + money(charge) + (recommended && (!cash || excess)
      ? ' · ฿' + recommended + ' ได้ ' + recommendedEnd + '%' : ' · ' + result.units.toFixed(2) + ' kWh'));
    if (cash) el('table').querySelector('tbody').innerHTML = amounts.map(budget => {
      const row = calculate({ ...base,budget });
      return `<tr><td>฿${budget}</td><td>${rounded(row.end)}%</td><td>${row.excess ? money(row.excess) : '—'}</td></tr>`;
    }).join('');
    const open = !log('fl-form-wrap').classList.contains('hidden');
    const reason = root.hidden || log('fl-date-row').style.display !== 'none' ? 'เลือกพลังงานไฟฟ้าก่อน' :
      open && (log('btn-fl-save').textContent.includes('แก้ไข') || log('inp-fl-baht').value || log('inp-fl-odo').value)
        ? 'มีรายการค้างอยู่ในสมุด' : charge < 1 ? 'สมุดรับยอดตั้งแต่ 1 บาท' : '';
    el('send').hidden = Boolean(reason);
    put('note',reason || 'เผื่อเสียไฟ 9% • เช็กยอดก่อนบันทึก');
    return {charge,rate,recommended,send:!reason};
  }

  // Drafts stay separate until the driver picks a preset or confirms an edit.
  let draft, carSheet, active, matches;
  const car = el('car');
  const list = el('list');
  function showMatches(query) {
    active = -1;
    car.removeAttribute('aria-activedescendant');
    matches = suggestions(query);
    list.hidden = !matches.length;
    car.setAttribute('aria-expanded', String(!list.hidden));
    list.replaceChildren(...matches.map((m,index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'line';
      btn.setAttribute('role','option');
      btn.id = 'evcalc-option-' + index;
      btn.dataset.option = index;
      btn.tabIndex = -1;
      for (const value of [m.name, m.kwh ? m.kwh + ' kWh' : 'ระบุ kWh']) {
        const span = document.createElement('span');
        span.textContent = value;
        btn.append(span);
      }
      return btn;
    }));
    list.scrollTop = 0;
  }
  function validateSheet() {
    const pair = [num('on'),num('off')];
    el('done').disabled = carSheet ? !car.value.trim() || !validCapacity(num('capacity')) : !pair.every(validPrice);
    if (!carSheet) {
      press('station',draft.station);
      press('period',draft.period);
      put('source',source(draft.manual[stations.indexOf(draft.station)][peakNow(draft.period) ? 0 : 1]));
    }
  }
  function loadStation() {
    [el('on').value,el('off').value] = draft.rates[stations.indexOf(draft.station)];
    validateSheet();
  }
  function fitSheet() {
    if (!dialog.open) return;
    const v = window.visualViewport;
    const height = v?.height ?? innerHeight;
    dialog.style.setProperty('--ev-height',Math.floor(height-6)+'px');
    dialog.style.setProperty('--ev-bottom',Math.max(0,innerHeight-height-(v?.offsetTop || 0))+'px');
    list.style.maxHeight = Math.max(144,Math.min(312,height-168))+'px';
    if (document.activeElement === car) dialog.scrollTop = Math.max(0,car.offsetTop-10);
  }
  window.visualViewport?.addEventListener('resize',fitSheet);
  window.visualViewport?.addEventListener('scroll',fitSheet);
  function openSheet(vehicle) {
    carSheet = vehicle;
    draft = preferences(state);
    el('car-panel').hidden = !vehicle;
    el('station-panel').hidden = vehicle;
    put('title',vehicle ? 'รถของฉัน' : 'ตู้ชาร์จ · บาท/หน่วย');
    if (vehicle) {
      car.value = state.displayName;
      el('capacity').value = state.capacityKwh ?? '';
      const model = models.find(m => m.id === state.modelId);
      put('reference',model ? 'รุ่นอ้างอิง · ' + model.name : 'เลือกรุ่น หรือพิมพ์ชื่อและระบุ kWh เอง');
      showMatches('');
      validateSheet();
    } else {
      draft.station ||= stations[0];
      loadStation();
    }
    dialog.showModal();
    dialog.scrollTop = 0;
    fitSheet();
    try { history.pushState({...history.state,evCalcSheet:true},''); } catch { /* native dialog still handles Escape */ }
  }
  function dismiss() {
    if (!dialog.open) return;
    dialog.close();
    if (history.state?.evCalcSheet) history.back();
  }
  window.addEventListener('popstate',() => { if (dialog.open) dialog.close(); });
  dialog.addEventListener('cancel',e => { e.preventDefault(); dismiss(); });
  function applySheet() {
    if (el('done').disabled) return;
    if (carSheet) {
      state.modelId = draft.modelId;
      state.displayName = car.value.trim();
      state.capacityKwh = num('capacity');
    } else {
      draft.rates[stations.indexOf(draft.station)] = [num('on'),num('off')];
      Object.assign(state,draft);
    }
    save();
    dismiss();
    render();
  }
  function choose(index) {
    const model = matches[index];
    draft.modelId = model.id;
    car.value = model.name;
    el('capacity').value = model.kwh ?? '';
    active = -1;
    car.removeAttribute('aria-activedescendant');
    list.hidden = true;
    car.setAttribute('aria-expanded','false');
    put('reference','รุ่นอ้างอิง · ' + model.name);
    validateSheet();
    if (model.kwh) applySheet();
    else el('capacity').focus();
  }
  car.addEventListener('keydown',e => {
    if (e.isComposing || list.hidden) return;
    if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      [...list.children].forEach((btn,i) => btn.setAttribute('aria-selected',String(i === active)));
      car.setAttribute('aria-activedescendant',list.children[active].id);
      list.children[active].scrollIntoView({block:'nearest'});
    }
  });
  dialog.addEventListener('input',e => {
    if (e.target === car) { showMatches(car.value); fitSheet(); }
    if (!carSheet) {
      const i = stations.indexOf(draft.station);
      const j = e.target === el('on') ? 0 : 1;
      draft.manual[i][j] = true;
      if (validPrice(e.target.valueAsNumber)) draft.rates[i][j] = e.target.valueAsNumber;
    }
    validateSheet();
  });
  dialog.addEventListener('click',e => {
    const btn = e.target.closest('button');
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) dismiss();
    }
    if (!btn) return;
    if (btn === el('close')) return dismiss();
    if (btn === el('done')) return applySheet();
    if (btn.dataset.option !== undefined) return choose(Number(btn.dataset.option));
    if (btn.dataset.station) {
      draft.station = btn.dataset.station;
      loadStation();
      if (!state.station && draft.station !== stations[0]) applySheet();
    }
    if (btn.dataset.period) {
      draft.period = btn.dataset.period;
      validateSheet();
    }
  });

  function setLevel(n) {
    el('current').value = Math.min(100,Math.max(0,n));
  }
  function rememberStop() {
    if (wholePercent(num('stop'))) {
      state.stop = num('stop');
      save();
    }
  }
  panel.addEventListener('input',e => {
    if (e.target === el('slider')) setLevel(num('slider'));
    if (e.target === el('stop')) rememberStop();
    render();
  });
  panel.addEventListener('click',e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn === el('edit') || btn === el('station')) return openSheet(btn === el('edit'));
    const data = btn.dataset;
    if (data.mode) mode = data.mode;
    if (data.step) setLevel(Math.round(num('current') || 0) + Number(data.step));
    if (data.current) setLevel(Number(data.current));
    if (data[mode]) el(mode).value = data[mode];
    if (data.stop) {
      custom = data.stop === 'custom';
      if (custom) {
        el('custom').hidden = false;
        el('stop').focus();
        el('stop').select();
      } else {
        el('stop').value = data.stop;
        rememberStop();
      }
    }
    if (btn === el('use')) {
      const amount = render()?.recommended;
      if (amount) el('budget').value = amount;
    }
    const transfer = render();
    if (btn !== el('send') || !transfer?.send) return;
    if (log('fl-form-wrap').classList.contains('hidden')) log('btn-fl-toggle-form').click();
    for (const [id,value] of [['inp-fl-price',transfer.rate],['inp-fl-baht',transfer.charge]]) {
      log(id).value = value.toFixed(2);
      log(id).dispatchEvent(new Event('input',{bubbles:true}));
    }
    panel.open = false;
    log('inp-fl-odo').focus();
    log('fl-form-wrap').scrollIntoView({block:'center'});
  });
  let timer;
  function refresh() {
    clearTimeout(timer);
    if (root.hidden || log('sub-panel-fuellog').classList.contains('hidden')) {
      dismiss();
      return;
    }
    if (!panel.open || document.hidden) return;
    render();
    timer = setTimeout(refresh,60000 - Date.now() % 60000);
  }
  panel.addEventListener('toggle',() => {
    refresh();
    if (panel.open) panel.scrollIntoView({block:'start',behavior:'instant'});
  });
  document.addEventListener('visibilitychange',refresh);
  const observer = new MutationObserver(refresh);
  for (const node of [root,log('sub-panel-fuellog'),log('fl-form-wrap'),log('fl-date-row')])
    observer.observe(node,{attributes:true,attributeFilter:['hidden','class','style']});
  log('fl-form-wrap').addEventListener('input',refresh);
  render();
}

if (typeof document !== 'undefined') mount(document.getElementById('ev-prepaid'));
