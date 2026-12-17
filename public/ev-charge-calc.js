// Example trims and tariffs only. Drivers can override both on this device.
const cars = {
  'กำหนดเอง': 50, 'BYD Dolphin': 44.9, 'BYD Atto 3': 60.48, 'BYD Seal': 82.56,
  'NETA V': 38.54, 'NETA V-II': 36.1, 'AION Y Plus': 63.2, 'MG4': 51,
  'MG EP': 50.3, 'Ora Good Cat': 47.788, 'Deepal S07': 66.8
};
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
export function calculate({ capacity, current, rate, target, budget }) {
  if (!(capacity > 0 && capacity <= 1000 && current >= 0 && current < 100 &&
        [capacity, current].every(Number.isFinite) && validPrice(rate))) return null;
  const byMoney = budget !== undefined;
  if (byMoney ? !(budget >= 1 && budget <= 1000000 && rounded(budget) === budget)
              : !(Number.isFinite(target) && target > current && target <= 100)) return null;
  // 91% of metered energy reaches the battery. Keep full precision until display.
  const costPerPoint = capacity / 100 / 0.91 * rate;
  const gain = byMoney ? Math.min(100 - current, budget / costPerPoint) : target - current;
  const used = gain * costPerPoint;
  return { gain, end: current + gain, units: used / rate, charge: rounded(used),
    excess: byMoney ? rounded(budget - rounded(used)) : 0 };
}

const money = n => '฿' + n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const chips = (name, list, suffix = '') => list.map(v =>
  `<button type="button" data-${name}="${v}">${v}${suffix}</button>`).join('');
const field = (id, label, value) => `<label>${label}
  <input type="number" step="any" inputmode="decimal" id="evcalc-${id}" value="${value}"></label>`;

function mount(root) {
  root.innerHTML = `<style>
    #ev-prepaid {color:var(--ink-main);font-size:.9375rem;overflow-wrap:anywhere}
    #ev-prepaid [hidden] {display:none!important}
    #ev-prepaid summary {cursor:pointer;font-weight:700;padding:.85rem;color:var(--ink-main);background:var(--sage-soft);border-radius:1rem}
    #ev-prepaid section {display:grid;gap:.85rem;padding:.85rem;grid-template-columns:minmax(0,1fr)}
    #evcalc-settings {display:grid;gap:.65rem;grid-template-columns:minmax(0,1fr)}
    #ev-prepaid #evcalc-edit {display:flex;align-items:center;gap:.35rem;white-space:nowrap;font-size:.875rem;background:var(--sage-soft)}
    @media(max-width:359px) { #ev-prepaid #evcalc-edit {font-size:.8125rem;gap:.2rem;padding:.25rem} }
    #evcalc-model {overflow:hidden;text-overflow:ellipsis}
    #evcalc-edit b {margin-left:auto;text-decoration:underline}
    #ev-prepaid :is(label,button,select,input) {min-width:0;font-weight:600}
    #ev-prepaid :is(button,input,select) {font:inherit;color:var(--ink-main);background:var(--bg-cream);width:100%;border:1px solid var(--border-warm);border-radius:.85rem;min-height:2.85rem;padding:.4rem}
    #ev-prepaid :is(input,select) {display:block;font-size:1rem;margin-top:.2rem}
    #ev-prepaid button {cursor:pointer;line-height:1.35}
    #ev-prepaid :is(button[aria-pressed=true],#evcalc-send) {background:var(--sage-soft);border:2px solid var(--sage);font-weight:700}
    #ev-prepaid :focus-visible {outline:2px solid var(--ink-main);outline-offset:1px}
    #ev-prepaid .pair {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4rem}
    #ev-prepaid .chips {display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.35rem}
    #ev-prepaid .chips button {flex:1 0 auto;width:auto;min-width:2.8rem}
    #ev-prepaid small {display:block;font-size:.84rem;line-height:1.55}
    #ev-prepaid aside {padding:.8rem;background:var(--sage-soft);border-radius:1rem}
    #ev-prepaid strong {display:block;font-size:1.6rem;line-height:1.45;font-variant-numeric:tabular-nums}
    #evcalc-bar {display:flex;height:1rem;gap:0;background:var(--card-bg);border-radius:1rem;overflow:hidden;margin:.6rem 0}
    #evcalc-old {background:var(--ink-soft)}
    #evcalc-add {background:var(--sage)}
    #evcalc-risk {background:var(--peach)}
    #evcalc-warning {margin-top:.6rem;background:var(--peach-soft);border-left:.3rem solid var(--peach);padding:.55rem;border-radius:.55rem;font-weight:700}
    #ev-prepaid table {width:100%;font-size:.875rem;text-align:right;font-variant-numeric:tabular-nums}
    #ev-prepaid :is(th,td) {padding:.35rem .1rem;border-bottom:1px solid var(--border-warm)}
    #ev-prepaid tr>:first-child {text-align:left}
  </style>
  <details class="cozy-card">
    <summary>⚡ คำนวณเติมเงินตู้ชาร์จ EV <span style="display:inline-block">(กันเงินค้าง)</span></summary>
    <section>
      <button id="evcalc-edit" type="button" aria-controls="evcalc-settings" hidden>
        <span id="evcalc-model"></span><span id="evcalc-summary"></span><b>แก้ไข</b>
      </button>
      <div id="evcalc-settings">
        <label>รุ่นรถ<select id="evcalc-car">${Object.keys(cars).map(c => `<option>${c}</option>`).join('')}</select></label>
        ${field('capacity','ความจุแบต (kWh)',50)}
        <small>ความจุเป็นตัวอย่างรุ่นย่อย แก้ให้ตรงกับรถได้</small>
        <div><b>เลือกตู้ชาร์จ</b><div class="chips">${chips('station',stations)}</div></div>
        <div class="pair">${field('on','On-Peak',7)}${field('off','Off-Peak',6)}</div>
        <small>ราคาตัวอย่าง บาท/kWh เช็กหน้าตู้แล้วแก้ได้ทั้งสองช่วง</small>
        <label>ช่วงราคา<select id="evcalc-period"><option value="auto">อัตโนมัติ · เวลาไทย</option><option value="on">On-Peak</option><option value="off">Off-Peak</option></select></label>
        <small>จ.–ศ. 09:00 ถึงก่อน 22:00 น. เป็น On-Peak ใช้เรตเดียวตลอดครั้ง ไม่ปรับตามวันหยุดพิเศษ ไม่รวมค่าจอด</small>
        <button type="button" id="evcalc-done">ใช้ค่านี้และยุบ</button>
      </div>
      ${field('current','แบตตอนนี้ (%)',20)}
      <div class="pair">
        <button type="button" data-mode="target">อยากได้กี่ %<br>ต้องเติมกี่บาท</button>
        <button type="button" data-mode="budget">ใส่เงินกี่บาท<br>ได้แบตกี่ %</button>
      </div>
      <div id="evcalc-goal">${field('target','อยากให้แบตถึง (%)',80)}<div class="chips">${chips('target',[80,90,100],'%')}</div></div>
      <div id="evcalc-cash" hidden>${field('budget','เงินที่จะเติม (บาท)',200)}<div class="chips">${chips('budget',amounts)}</div></div>
      <aside aria-live="polite">
        <b id="evcalc-rate"></b>
        <strong id="evcalc-answer"></strong>
        <div id="evcalc-detail">
          <div id="evcalc-bar" aria-hidden="true"><i id="evcalc-old"></i><i id="evcalc-add"></i><i id="evcalc-risk"></i></div>
          <div id="evcalc-breakdown"></div><div id="evcalc-warning" hidden></div>
        </div>
      </aside>
      <small>เผื่อไฟสูญเสีย 9% จากตู้ถึงแบต ผลจริงขึ้นกับรถและอุณหภูมิ คิดเงินเกินเมื่อชาร์จถึง 100% ถ้าตั้งตัดก่อนเต็ม ให้ใช้โหมดเลือก %</small>
      <table id="evcalc-table" hidden><caption>เทียบเร็วจากแบตตอนนี้</caption>
        <thead><tr><th>เติม</th><th>แบตถึง</th><th>จ่ายเกิน</th></tr></thead><tbody></tbody></table>
      <button id="evcalc-send" type="button">⚡ บันทึกลงสมุดชาร์จไฟ</button>
      <small id="evcalc-note" role="status"></small>
    </section>
  </details>`;
  const el = id => root.querySelector('#evcalc-' + id);
  const num = id => el(id).valueAsNumber;
  const put = (id, value) => { el(id).textContent = value; };
  const press = (name, value) => root.querySelectorAll('[data-' + name + ']').forEach(btn =>
    btn.setAttribute('aria-pressed', String(btn.dataset[name] === String(value))));
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* optional preferences */ }
  const rates = defaults.map((pair, i) => pair.map((v, j) => {
    const n = saved?.rates?.[i]?.[j];
    return validPrice(n) ? n : v;
  }));
  if (Object.hasOwn(cars, saved?.car)) el('car').value = saved.car;
  if (Number.isFinite(saved?.capacity) && saved.capacity > 0 && saved.capacity <= 1000)
    el('capacity').value = saved.capacity;
  let station = stations.includes(saved?.station) ? saved.station : stations[0];
  const knownStation = stations.indexOf(saved?.station);
  const restored = Object.hasOwn(cars, saved?.car) && knownStation >= 0 &&
    Number.isFinite(saved.capacity) && saved.capacity > 0 && saved.capacity <= 1000 &&
    [0,1].every(j => validPrice(saved.rates?.[knownStation]?.[j]));
  let configured = restored && (saved.configured ?? (saved.car !== 'กำหนดเอง' && knownStation > 0));
  let compact = configured;
  let pickedCar = restored && saved.car !== 'กำหนดเอง';
  let pickedStation = knownStation > 0;
  if (configured && ['on','off'].includes(saved.period)) el('period').value = saved.period;
  let mode = 'target';
  function loadRates() {
    [el('on').value, el('off').value] = rates[stations.indexOf(station)];
    press('station', station);
  }
  function remember() {
    const capacity = num('capacity');
    if (!(capacity > 0 && capacity <= 1000)) return;
    const pair = [num('on'), num('off')];
    if (!pair.every(validPrice)) return;
    rates[stations.indexOf(station)] = pair;
    try {
      localStorage.setItem(key, JSON.stringify({ car: el('car').value, capacity, station, rates,
        configured, period: el('period').value }));
    } catch { /* calculations still work with blocked or full storage */ }
  }
  function settingsValid() {
    return num('capacity') > 0 && num('capacity') <= 1000 && validPrice(num('on')) && validPrice(num('off'));
  }
  function collapse() {
    if (!settingsValid()) return;
    configured = compact = true;
    remember();
    render();
    el('edit').focus({preventScroll:true});
    el('edit').scrollIntoView({block:'start',behavior:'instant'});
  }
  const log = id => document.getElementById(id);
  function render() {
    const cash = mode === 'budget';
    const period = el('period').value;
    const peak = period === 'auto' ? onPeak() : period === 'on';
    const rate = num(peak ? 'on' : 'off');
    el('settings').hidden = compact;
    el('edit').hidden = !compact;
    el('done').disabled = !settingsValid();
    put('model', el('car').value);
    put('summary', num('capacity') + ' kWh • ' + money(rate) + '/หน่วย');
    const current = num('current');
    const base = { capacity: num('capacity'), current, rate };
    const result = calculate({ ...base, [mode]: num(mode) });
    press('mode', mode);
    press(mode, num(mode));
    el('goal').hidden = cash;
    el('cash').hidden = !cash;
    el('detail').hidden = !result;
    el('table').hidden = !cash || !result;
    put('rate', (peak ? 'On-Peak' : 'Off-Peak') + (validPrice(rate) ? ' · ' + money(rate) + '/kWh' : ''));
    el('send').hidden = true;
    put('note', '');
    if (!result) {
      put('answer', 'ตรวจตัวเลขอีกครั้ง');
      put('note', !(base.capacity > 0 && base.capacity <= 1000) ? 'กรอกความจุ 0–1,000 kWh มากกว่า 0'
        : !(current >= 0 && current < 100) ? 'แบตตอนนี้ต้องอยู่ระหว่าง 0 ถึงน้อยกว่า 100%'
        : !validPrice(rate) ? 'ราคา 0.10–999 บาท ทศนิยมไม่เกิน 2 ตำแหน่ง'
        : cash ? 'กรอก 1–1,000,000 บาท ทศนิยมไม่เกิน 2 ตำแหน่ง' : 'เป้าต้องมากกว่าแบตตอนนี้และไม่เกิน 100%');
      return;
    }
    const { gain, end, units, charge, excess } = result;
    put('answer', cash ? 'แบตถึง ' + rounded(end) + '%' : 'เติมประมาณ ' + money(charge));
    put('breakdown', `เดิม ${current}% + เพิ่ม ${rounded(gain)}% · จากตู้ ${units.toFixed(2)} kWh · ค่าชาร์จ ${money(charge)}`);
    // Reserve a visible red end segment for unused credit without obscuring the original level.
    const risk = excess ? Math.min(35, Math.max(3, excess / num('budget') * 100)) : 0;
    el('old').style.width = current * (1 - risk / 100) + '%';
    el('add').style.width = gain * (1 - risk / 100) + '%';
    el('risk').style.width = risk + '%';
    el('warning').hidden = !excess;
    put('warning', `จ่ายเกิน ${money(excess)} เสี่ยงเงินค้างรอคืน`);
    if (cash) el('table').querySelector('tbody').innerHTML = amounts.map(budget => {
      const row = calculate({ ...base, budget });
      return `<tr><td>฿${budget}</td><td>${rounded(row.end)}%</td><td>${row.excess ? money(row.excess) : '—'}</td></tr>`;
    }).join('');
    const open = !log('fl-form-wrap').classList.contains('hidden');
    const reason = log('fl-date-row').style.display !== 'none' ? 'เลือกพลังงานไฟฟ้าในการตั้งค่ารถก่อนลงสมุด'
      : open && (log('btn-fl-save').textContent.includes('แก้ไข') || log('inp-fl-baht').value || log('inp-fl-odo').value) ? 'มีรายการค้างอยู่ กรุณาบันทึกหรือยกเลิกรายการเดิมก่อน'
      : charge < 1 ? 'สมุดรับยอดตั้งแต่ 1 บาท' : '';
    el('send').hidden = Boolean(reason);
    put('note', reason || 'กรอกเฉพาะค่าชาร์จ ไม่รวมเงินเกิน ตรวจยอดจริง เลือกเต็มหรือบางส่วน และใส่เลขไมล์ก่อนยืนยันเอง');
    if (!reason) return { charge, rate };
  }
  root.addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'evcalc-car') {
      el('capacity').value = cars[e.target.value];
      pickedCar = e.target.value !== 'กำหนดเอง';
      if (!configured && pickedCar && pickedStation && settingsValid()) return collapse();
    }
    if (id === 'evcalc-capacity') pickedCar = true;
    if (el('settings').contains(e.target)) remember();
    render();
  });
  root.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const data = btn.dataset;
    if (btn === el('edit')) {
      compact = false;
      render();
      el('car').focus({preventScroll:true});
      return;
    }
    if (btn === el('done')) return collapse();
    if (data.station) {
      station = data.station;
      pickedStation = station !== stations[0];
      loadRates();
      if (!configured && pickedCar && pickedStation && settingsValid()) return collapse();
      remember();
    }
    if (data.mode) mode = data.mode;
    if (data[mode]) el(mode).value = data[mode];
    const draft = render();
    if (btn !== el('send') || !draft) return;
    if (log('fl-form-wrap').classList.contains('hidden')) log('btn-fl-toggle-form').click();
    for (const [id, value] of [['inp-fl-price', draft.rate], ['inp-fl-baht', draft.charge]]) {
      log(id).value = value.toFixed(2);
      log(id).dispatchEvent(new Event('input', { bubbles: true }));
    }
    root.querySelector('details').open = false;
    log('inp-fl-odo').focus();
    log('fl-form-wrap').scrollIntoView({ block: 'center' });
  });
  const panel = root.querySelector('details');
  let timer;
  function refresh() {
    clearTimeout(timer);
    if (!panel.open || document.hidden || log('sub-panel-fuellog').classList.contains('hidden')) return;
    render();
    timer = setTimeout(refresh, 60000 - Date.now() % 60000);
  }
  panel.addEventListener('toggle', () => {
    if (panel.open && configured && settingsValid()) compact = true;
    refresh();
  });
  document.addEventListener('visibilitychange', refresh);
  const observer = new MutationObserver(refresh);
  for (const id of ['sub-panel-fuellog', 'fl-form-wrap', 'fl-date-row'])
    observer.observe(log(id), { attributes: true, attributeFilter: ['class', 'style'] });
  log('fl-form-wrap').addEventListener('input', refresh);
  loadRates();
  render();
}

if (typeof document !== 'undefined') mount(document.getElementById('ev-prepaid'));
