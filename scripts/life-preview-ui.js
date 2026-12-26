// Vroomi Life V3.2 — Cozy Minimal UI + Quick-Log (2-Tap + Custom Presets) & Voice Quick-Log
import {
  requireValue, validate, validMonth, types, categories, lifeStore, bangkok, dueDate,
  post, removeEntry, unpayBill, deleteBill, saveBill, payBill, satang, statement,
  reconcile, setOpening, driverNet
} from '../public/vroomi-life.js';
import {
  EXPENSE_CATEGORIES, VOICE_FREE_LIMIT, PRESET_ICON_IDS,
  quickAmountsFor, loadPresets, savePresets, resetPresets,
  readVoiceQuota, consumeVoiceQuota, parseLifeVoice, parseLifeVoiceBatch,
  SUB_CATEGORIES, loadLearned, learnCorrections, classifyLifeSubCategory,
  subCategoryNote, splitLifeNote, ledgerCategory
} from './life-voice-parser.js';
import { calendarWeek, lifeInsight, topPurchases } from './life-insight.js';
import { buildLifeCsv, renderLifePrintSheet } from './life-export.js';

const thb = n => {
  const frac = Math.abs(n) % 100 === 0 ? 0 : 2;
  return (n < 0 ? '-฿' : '฿') + (Math.abs(n) / 100).toLocaleString('th-TH', { minimumFractionDigits: frac, maximumFractionDigits: frac });
};
const thbWhole = n => thb(Math.round(n / 100) * 100);
const fmt = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', ...o });
const thai = d => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' });
const thaiM = m => fmt(m + '-01', { month: 'long', year: 'numeric' });
const at = (n, o) => { for (const [k, v] of Object.entries(o)) n.setAttribute(k, v); return n; };
const el = (t, txt, c, a) => { const n = document.createElement(t); if (txt != null) n.textContent = txt; if (c) n.className = c; return a ? at(n, a) : n; };
const bx = (c, ...ch) => { const d = el('div', null, c); d.append(...ch); return d; };
const bt = (lbl, fn, c, a) => { const b = el('button', lbl, c, a); b.type = 'button'; b.onclick = fn; return b; };
const pl = (t, c) => el('span', t, 'l-pill ' + c);
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (t, a) => at(document.createElementNS(NS, t), a);
const mkIco = (cls, parts, vb = '0 0 20 20') => {
  const s = svgEl('svg', { viewBox: vb, class: 'l-svg ' + cls, 'aria-hidden': 'true', focusable: 'false' });
  for (const [t, a] of parts) s.append(svgEl(t, a));
  return s;
};
const mkThin = (cls, parts) => {
  const s = svgEl('svg', {
    viewBox: '0 0 24 24', class: 'l-svg ' + cls, fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true', focusable: 'false'
  });
  for (const [t, a] of parts) s.append(svgEl(t, a));
  return s;
};
const helpIco = () => mkIco('l-hico', [
  ['circle', { cx: 10, cy: 10, r: 8.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7 }],
  ['path', { d: 'M7.7 7.6a2.35 2.35 0 0 1 4.55.8c0 1.4-2.25 1.85-2.25 3.15', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round' }],
  ['circle', { cx: 10, cy: 14.5, r: 1.05, fill: 'currentColor' }]
]);
const infoIco = () => mkIco('l-iico', [
  ['circle', { cx: 10, cy: 10, r: 8.2, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7 }],
  ['path', { d: 'M10 9.1v4.4', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' }],
  ['circle', { cx: 10, cy: 6.2, r: 1.05, fill: 'currentColor' }]
]);
const pencilIco = () => mkIco('l-pico', [
  ['path', { d: 'M13.7 3.7a1.7 1.7 0 0 1 2.4 2.4l-8.4 8.4-3.4.9.9-3.4 8.5-8.3Z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
  ['path', { d: 'M12.2 5.2l2.6 2.6', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round' }]
]);
const sparkleIco = () => mkIco('l-sico', [
  ['path', { d: 'M10 2.5 11.9 8.1 17.5 10 11.9 11.9 10 17.5 8.1 11.9 2.5 10 8.1 8.1Z', fill: 'currentColor' }]
]);
const plusIco = () => mkThin('l-fab-ico', [
  ['path', { d: 'M12 5v14' }],
  ['path', { d: 'M5 12h14' }]
]);
const micIco = () => mkThin('l-mico', [
  ['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }],
  ['path', { d: 'M5 11a7 7 0 0 0 14 0' }],
  ['path', { d: 'M12 18v3' }],
  ['path', { d: 'M9 21h6' }]
]);
const gearIco = () => mkThin('l-gico', [
  ['circle', { cx: 12, cy: 12, r: 3 }],
  ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z' }]
]);
const receiptIco = () => mkThin('l-ql-ico', [
  ['path', { d: 'M5 3h14v18l-2.5-1.6L14 21l-2-1.6L10 21l-2.5-1.6L5 21V3Z' }],
  ['path', { d: 'M8.5 8.5h7' }],
  ['path', { d: 'M8.5 12.5h5' }]
]);
const trashIco = () => mkThin('l-tico', [
  ['path', { d: 'M4 7h16' }],
  ['path', { d: 'M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7' }],
  ['path', { d: 'M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5L17.5 7' }],
  ['path', { d: 'M10 11v6' }],
  ['path', { d: 'M14 11v6' }]
]);
const undoIco = () => mkThin('l-tico', [
  ['path', { d: 'M9 14L4 9l5-5' }],
  ['path', { d: 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11' }]
]);
const PRESET_SVG = {
  food: [['path', { d: 'M4 12h16' }], ['path', { d: 'M6 12a6 6 0 0 0 12 0' }], ['path', { d: 'M9 18h6' }], ['path', { d: 'M8 8V6' }], ['path', { d: 'M12 8V5' }], ['path', { d: 'M16 8V6' }]],
  coffee: [['path', { d: 'M5 8h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8Z' }], ['path', { d: 'M16 9h2a2 2 0 0 1 0 4h-2' }], ['path', { d: 'M8 4v2' }], ['path', { d: 'M12 4v2' }]],
  home: [['path', { d: 'M4 11l8-6 8 6' }], ['path', { d: 'M6 10v9h12v-9' }], ['path', { d: 'M10 19v-5h4v5' }]],
  card: [['rect', { x: 3, y: 6, width: 18, height: 12, rx: 2.5 }], ['path', { d: 'M3 10h18' }], ['path', { d: 'M7 14.5h3.5' }]],
  saving: [['path', { d: 'M7 9h10l1 9a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2l1-9Z' }], ['path', { d: 'M9 6h6' }], ['circle', { cx: 12, cy: 14.5, r: 2.2 }]],
  other: [['path', { d: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z' }]],
  bolt: [['path', { d: 'M13 3L5 14h6l-1 7 9-11h-6Z' }]],
  bag: [['path', { d: 'M6 8h12l1 12H5L6 8Z' }], ['path', { d: 'M9 8V6a3 3 0 0 1 6 0v2' }]],
  heart: [['path', { d: 'M12 20s-7-4.5-8.5-9A4.6 4.6 0 0 1 12 6.8 4.6 4.6 0 0 1 20.5 11C19 15.5 12 20 12 20Z' }]],
  bus: [['rect', { x: 5, y: 4, width: 14, height: 13, rx: 2.5 }], ['path', { d: 'M5 11h14' }], ['path', { d: 'M8 17v2' }], ['path', { d: 'M16 17v2' }], ['circle', { cx: 8.5, cy: 14, r: 0.8 }], ['circle', { cx: 15.5, cy: 14, r: 0.8 }]]
};
const PRESET_ICON_LABELS = {
  food: 'อาหาร', coffee: 'กาแฟ', home: 'บ้าน', card: 'บัตร', saving: 'ออมเงิน',
  other: 'อื่นๆ', bolt: 'น้ำไฟเน็ต', bag: 'ซื้อของ', heart: 'สุขภาพ', bus: 'เดินทาง'
};
const presetIco = icon => PRESET_SVG[icon]
  ? mkThin('l-ql-ico', PRESET_SVG[icon])
  : el('span', icon, 'l-ql-emo', { 'aria-hidden': 'true' });
const infoHint = (txt, cls = '') => {
  const p = el('p', null, 'l-hint' + (cls ? ' ' + cls : ''));
  p.append(infoIco(), el('span', txt));
  return p;
};

const RC = 'l-hd', G2 = 'grid grid-cols-2 gap-2', TB = 'tabular whitespace-nowrap';
const T_DRV = 'กำไรสุทธิจากการขับรถ', T_AUTO = 'ซิงก์อัตโนมัติ · อ่านอย่างเดียว', T_AMT = 'จำนวนเงิน (บาท)', T_CARD = 'รูดบัตรเป็นช่วยจำ นับเงินสดเมื่อจ่ายบิลจริง';
const bMeta = [['home', 'ที่พัก'], ['family', 'ค่ากินอยู่'], ['utilities', 'น้ำไฟเน็ต'], ['saving', 'เงินออมเป้าหมาย']];
const stCls = { 'จ่ายแล้ว': 'l-p-ok', 'รอจ่าย': 'l-p-w', 'เลยกำหนด': 'l-p-l', 'หยุดใช้แล้ว': 'l-p-o' };
const incK = ['salary', 'expected', 'freelance', 'income', 'other'];
const expK = [['expense', 'รายจ่าย'], ['deposit', 'ออมเงิน'], ['withdraw', 'ถอนออม'], ['refund', 'คืนเงิน'], ['card', 'รูดบัตร (ช่วยจำ)']];

function fld(lbl, val = '', type = 'text', opts = []) {
  const wrap = el('label', lbl), inp = el(opts.length ? 'select' : 'input');
  if (opts.length) for (const [k, nm] of opts) inp.add(new Option(nm, k));
  else if (type === 'money' || type === 'days') inp.inputMode = type === 'money' ? 'decimal' : 'numeric';
  else inp.type = type === 'note' ? 'text' : type;
  inp.value = val; inp.autocomplete = 'off'; inp.maxLength = type === 'text' ? 80 : 200;
  wrap.append(inp);
  if (type === 'date' || type === 'month') {
    at(inp, { 'aria-label': lbl });
    const h = el('small'), u = () => { h.textContent = inp.value ? (type === 'date' ? thai(inp.value) : thaiM(inp.value)) : ''; };
    inp.oninput = u; u(); wrap.append(h);
  }
  return { wrap, inp, get v() { return inp.value.trim(); } };
}

function mount(dr) {
  const root = dr.root, panel = el('div', null, 'grid gap-3'), toast = el('div', null, 'l-toast', { role: 'status', 'aria-live': 'polite' });
  const fab = bt('', () => openQuickLog(fab), 'l-fab', { 'aria-label': 'จดไว', 'aria-haspopup': 'dialog' });
  fab.append(plusIco(), el('span', 'จดไว'));
  root.replaceChildren(panel, toast, fab);
  let store, state, draft, tab = 'bills', expFilter = 'all', busy = 0, timer, open = 0, closeQG = null, closeQL = null, abortQLMic = null;
  const syncFab = () => {
    fab.hidden = !open || Boolean(closeQG || closeQL || panel.querySelector('form[data-m="1"]') || panel.querySelector('.l-file-hide'));
  };
  const cur = () => bangkok().slice(0, 7);
  let month = cur();
  const defD = () => month === cur() ? bangkok() : month + '-01';
  function clrT() {
    clearTimeout(timer);
    toast.replaceChildren();
    toast.className = 'l-toast';
  }
  const warn = e => { clrT(); toast.className = 'l-warn'; toast.textContent = e.name === 'Error' ? e.message : 'ทำรายการไม่ได้ กรุณาตรวจข้อมูลหรือพื้นที่'; };
  const hasDraft = () => {
    const f = panel.querySelector('form');
    return Boolean(f && (f.dataset.m || [...f.querySelectorAll('input')].some(i => i.type !== 'date' && i.type !== 'month' && i.value.trim())));
  };
  // Keep only this view's last targets. Forms replace the panel between edits.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduced.matches;
  let previous, activeRoll, deltaTimer;
  function stopMotion() {
    clearTimeout(deltaTimer);
    panel.querySelector('.l-delta')?.remove();
    if (activeRoll) {
      cancelAnimationFrame(activeRoll.frame);
      activeRoll.paint(1);
      activeRoll = null;
    }
  }
  function updateVisuals(amount, cash, bars, batchFrom) {
    const from = batchFrom || previous;
    const pockets = cash ? [cash.daily * 100, cash.available, cash.bills, cash.saving] : [];
    previous = { month, amount, pockets, bars: bars.map(b => b.pct) };
    // A refresh can replace the whole panel during the scroll delay or the roll.
    // Keep one frame clock and repaint its current progress on the new nodes.
    if (activeRoll?.quick && !batchFrom && !still() && state.revision && from.month === month &&
        from.amount === amount && from.pockets.length === pockets.length &&
        pockets.every((v, i) => v === from.pockets[i]) && previous.bars.every((v, i) => v === from.bars[i])) {
      activeRoll.attach(bars);
      return;
    }
    stopMotion();
    if (from?.month !== month || !state.revision) return;
    let counter = panel.querySelector('.life-amount'), badge;
    const delta = amount - from.amount;
    const saved = cash && from.pockets.length ? from.pockets[3] - pockets[3] : 0;
    function showDelta() {
      if (!batchFrom || !(delta || saved)) return;
      const diff = delta || saved;
      badge = el('span', (delta ? '' : 'ออม ') + (diff > 0 ? '+' : '') + thb(diff), 'l-delta tabular');
      counter.after(badge);
      deltaTimer = setTimeout(() => badge.remove(), 1800);
    }
    if (still()) { showDelta(); return; }
    const changed = bars.map((b, i) => ({ ...b, i, start: from.bars[i] })).filter(b => b.pct !== b.start);
    const getFields = () => batchFrom && from.pockets.length === pockets.length ? [...panel.querySelectorAll('.l-dpill,.l-glass b')] : [];
    let fields = getFields();
    if (!delta && !changed.length && !fields.some((_, i) => pockets[i] !== from.pockets[i])) return;
    // Size once for both endpoints so intermediate satang cannot shift the layout.
    const digits = Math.max(...[from.amount, amount].map(v => thb(v).split('.')[0].length)) + 2;
    const paint = t => {
      roll.progress = t;
      if (delta) drawAmount(counter, Math.round(from.amount + delta * t), t < 1 ? digits : 0);
      fields.forEach((node, i) => {
        const start = from.pockets[i];
        if (start === pockets[i]) return;
        const value = start + (pockets[i] - start) * t;
        node.textContent = i ? thb(Math.round(value)) : 'ใช้ได้วันละ ' + thb(Math.round(value / 100) * 100);
      });
      for (const { fil, pct, start } of changed) fil.style.width = (start + (pct - start) * t) + '%';
    };
    // Hold the original balances through the sheet dismissal and any smooth scroll.
    let y = window.scrollY, begin = performance.now(), waiting = !!batchFrom;
    const roll = activeRoll = {
      quick: !!batchFrom, paint,
      attach(nextBars) {
        counter = panel.querySelector('.life-amount');
        fields = getFields();
        for (const b of changed) b.fil = nextBars[b.i].fil;
        if (badge) counter.after(badge);
        paint(roll.progress);
      }
    };
    function tick(now) {
      if (activeRoll !== roll) return;
      if (still()) { stopMotion(); return; }
      if (waiting) {
        if (window.scrollY !== y) { y = window.scrollY; begin = now; }
        if (now - begin < 260) { roll.frame = requestAnimationFrame(tick); return; }
        waiting = false;
        begin = now;
        showDelta();
        if (delta) counter.classList.add('l-pulse');
        fields.forEach((node, i) => {
          if (i && from.pockets[i] !== pockets[i]) node.classList.add('l-pulse');
        });
      }
      const t = Math.max(0, (now - begin) / (batchFrom ? 850 : 240));
      if (t >= 1) { paint(1); activeRoll = null; return; }
      paint(batchFrom ? 1 - 2 ** (-10 * t) : 1 - (1 - t) ** 3);
      roll.frame = requestAnimationFrame(tick);
    }
    paint(0);
    roll.frame = requestAnimationFrame(tick);
  }
  const fonts = document.getElementById('life-fonts');
  function setOpen(next) {
    if (open === next) return;
    open = next;
    if (fonts) fonts.disabled = !open;
    document.body.classList.toggle('life-open', !!open);
    root.classList.toggle('hidden', !open);
    dr.tab.classList.toggle('active', !!open);
    at(dr.tab, { 'aria-current': open ? 'page' : 'false' });
    if (!open) {
      stopMotion(); previous = null;
      closeQG?.(0);
      closeQL?.(0);
      draft = dr.active() && hasDraft() ? Array.from(panel.childNodes) : null;
      panel.replaceChildren(); clrT(); syncFab(); return;
    }
    dr.hideDriver(); panel.replaceChildren(); clrT();
    try {
      store = lifeStore(dr); const loaded = store.read();
      if (draft && loaded.revision === state?.revision) { panel.append(...draft); syncFab(); }
      else { state = loaded; render(); }
      draft = null;
    } catch (e) { warn(e); syncFab(); }
  }
  function clearLifePrint() {
    document.body.classList.remove('vroomi-life-print');
    document.getElementById('life-print-sheet')?.replaceChildren();
  }
  function release() {
    clearLifePrint();
    if (fonts) fonts.disabled = true;
    stopMotion(); previous = null;
    closeQG?.(0);
    closeQL?.(0);
    clearTimeout(timer); const was = open; open = 0;
    document.body.classList.remove('life-open'); root.classList.add('hidden');
    dr.tab.classList.remove('active'); at(dr.tab, { 'aria-current': 'false' });
    panel.replaceChildren(); clrT(); syncFab(); state = store = draft = null;
    if (was) dr.leave();
  }
  dr.onLeave(() => open && setOpen(0));
  addEventListener('vroomi-life-open', () => setOpen(1));
  addEventListener('afterprint', clearLifePrint);
  addEventListener('pagehide', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) abortQLMic?.(); });
  addEventListener('storage', e => { if (!dr.active() || e.key === store?.key || e.key === null) release(); });

  function show(ns, keepScroll = 0, refresh = false) {
    if (!refresh) stopMotion();
    const y = keepScroll ? window.scrollY : 0;
    panel.replaceChildren(...ns);
    syncFab();
    if (keepScroll) {
      window.scrollTo({ top: y, behavior: 'instant' });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const h = panel.querySelector('h1');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    }
  }
  async function save(chg, msg = 'บันทึกแล้ว', undo = 0, next = render, onQuickSave = null) {
    if (busy) return false;
    busy = 1; root.inert = true; const prev = state;
    try {
      const saved = await store.write(state.revision, chg);
      if (!dr.active() || !open) return false;
      state = saved; clrT();
      toast.replaceChildren(el('span', msg));
      let undoFn = null, exp;
      if (undo) {
        undoFn = () => {
          if (Date.now() < exp && state === saved) {
            return save(() => structuredClone(prev), 'คืนรายการแล้ว', 0, next, onQuickSave);
          }
          return false;
        };
        const rev = bt(onQuickSave ? 'เลิกทำ' : 'ย้อนกลับ', undoFn);
        toast.append(rev);
      }
      root.inert = false;
      if (onQuickSave) onQuickSave(Boolean(undoFn));
      else next();
      exp = Date.now() + 5000;
      timer = setTimeout(clrT, 5000);
      return true;
    } catch (e) { warn(e); return false; } finally { busy = 0; root.inert = false; }
  }
  function mForm(title, flds, okLbl, fn, back = render, help = '', ex = []) {
    clrT();
    const f = el('form', null, 'l-card l-frm grid gap-2'); f.dataset.m = '1'; f.autocomplete = 'off';
    const ok = el('button', okLbl, 'l-pri'); ok.type = 'submit';
    f.append(...flds.map(x => x.wrap), ...(help ? [typeof help === 'string' ? el('p', help, 'l-sub') : help] : []), bx(G2, bt('ยกเลิก', back, 'l-gho'), ok), ...ex);
    f.onsubmit = e => { e.preventDefault(); try { fn(); } catch (err) { warn(err); } };
    show([bx('flex items-center gap-2', bt('‹ กลับ', back, 'l-gho'), el('h1', title)), f]);
  }
  const unpayAsk = r => {
    const y = window.scrollY, back = () => { render(1); window.scrollTo({ top: y, behavior: 'instant' }); };
    mForm('ยกเลิกการจ่าย ' + r.name, [], 'ยืนยันยกเลิกการจ่าย',
      () => save(d => unpayBill(d, r.bill, r.month, true), 'ยกเลิกการจ่ายแล้ว', 1, back), back, 'ยอด ' + thb(r.amount) + ' จะกลับเป็นรอจ่าย');
  };

  const itemRow = (t, m, a, b, bc, acts, l) => bx('l-it',
    bx('flex items-start gap-2', ...(l ? [l] : []), bx('flex-1', el('div', t, 'font-bold text-sm'), el('div', m, 'l-sub')),
      bx('shrink-0 text-right flex flex-col items-end gap-1', el('strong', thb(a), TB), pl(b, bc))),
    ...(acts.length ? [bx('l-acts', ...acts)] : []));

  function entryCtl(kind, prior, cfm = 0) {
    const isInc = incK.includes(kind);
    const tSel = fld(isInc ? 'ประเภทรายได้' : 'ประเภท', kind, 'text', isInc ? incK.map(k => [k, k === 'salary' ? 'เงินเดือนที่ได้รับแล้ว' : types[k]]) : expK);
    const nm = fld('ชื่อรายการ', prior?.name ?? (kind === 'salary' || kind === 'expected' ? 'เงินเดือน' : ''));
    const cats = categories.filter(c => c !== categories[3]);
    if (prior?.category && !cats.includes(prior.category)) cats.push(prior.category);
    const group = prior && ['expense', 'refund'].includes(kind) ? classifyLifeSubCategory(prior, loadLearned(dr.scope)) : '';
    const cat = fld('หมวดรายจ่าย', group || prior?.category || categories[1], 'text',
      (group ? SUB_CATEGORIES : cats).map(c => [c, c]));
    const budget = group ? fld('หมวดงบ', prior.category, 'text', cats.map(c => [c, c])) : null;
    const amt = fld(T_AMT, prior ? prior.amount / 100 : '', 'money');
    const dt = fld('วันที่', cfm ? bangkok() : (prior?.date || defD()), 'date');
    const note = isInc ? { text: prior?.note || '' } : splitLifeNote(prior?.note);
    const nt = fld('หมายเหตุ (ไม่บังคับ)', note.text, 'note');

    const hp = el('p', '', 'l-sub');
    const sync = () => {
      const k = cfm ? 'salary' : tSel.v;
      const showCat = k === 'expense' || k === 'refund';
      cat.wrap.hidden = !showCat;
      cat.wrap.style.display = showCat ? '' : 'none';
      cat.inp.disabled = !showCat;
      if (budget) budget.wrap.hidden = !showCat;
      nt.inp.maxLength = 200 - (showCat && group && (note.group || cat.v !== group) ? subCategoryNote(cat.v).length : 0);
      hp.textContent = k === 'card' ? T_CARD : k === 'deposit' ? 'เก็บออมไม่นับเป็นรายจ่าย' : '';
    };
    if (budget) cat.inp.onchange = () => {
      budget.inp.value = cat.v === group ? prior.category : ledgerCategory(cat.v, prior.category);
      sync();
    };
    tSel.inp.onchange = sync;
    tSel.inp.oninput = sync;
    sync();
    const submit = tg => {
      const k = cfm ? 'salary' : tSel.v, val = satang(amt.v);
      requireValue(val > 0, 'กรอกมากกว่า 0 บาท');
      requireValue(dt.v && dt.v.slice(0, 7) <= cur(), 'ตรวจวันที่');
      const it = { kind: k, name: nm.v || (k === 'expected' || k === 'salary' ? 'เงินเดือน' : types[k]), amount: val, date: dt.v, note: nt.v, category: k === 'expense' || k === 'refund' ? cat.v : '' };
      if (budget && it.category) {
        it.category = budget.v;
        if (note.group || cat.v !== group || it.name !== prior.name || it.category !== prior.category) {
          it.note = subCategoryNote(cat.v) + it.note;
          requireValue(it.note.length <= 200, 'หมายเหตุยาวเกินไป กรุณาย่อข้อความ');
        }
      }
      save(d => post(d, it, prior?.id), 'บันทึก ' + it.name + ' ' + thb(val) + ' แล้ว', !prior, () => { month = it.date.slice(0, 7); if (tg) tab = tg; render(); });
    };
    return { tSel, nm, cat, budget, amt, dt, nt, hp, sync, submit };
  }

  function editEntry(kind, prior, cfm = 0) {
    const y = window.scrollY;
    const back = () => { render(1); window.scrollTo({ top: y, behavior: 'instant' }); };
    const c = entryCtl(kind, prior, cfm), isInc = incK.includes(kind);
    mForm(cfm ? 'ยืนยันเงินเดือนที่ได้รับ' : prior ? 'แก้ไขรายการ' : 'เพิ่มรายได้อื่น',
      [...(cfm ? [] : [c.tSel]), c.nm, ...(isInc ? [] : [c.cat]), ...(c.budget ? [c.budget] : []), c.amt, c.dt, c.nt], cfm ? 'ยืนยันรับเงิน' : 'บันทึก', () => c.submit(), back,
      isInc ? 'รอรับเงินเดือนยังไม่นับเป็นเงินสด' : c.hp);
  }

  function openRec(m) {
    const act = fld('เงินสดที่มีอยู่จริงตอนนี้ (บาท)', Math.max(0, m.cash.available) / 100, 'money');
    const det = el('details'), od = fld('วันที่เริ่มใช้ Vroomi Life', bangkok(), 'date'), oa = fld('เงินที่มีติดบัญชีวันเริ่มใช้ (บาท)', '0', 'money');
    od.inp.max = bangkok();
    const sum = el('summary', 'เงินติดกระเป๋าวันเริ่มใช้ (ไม่บังคับ)', 'l-sub'); sum.style.cursor = 'pointer';
    det.append(sum, bx('l-frm grid gap-2 mt-2', el('p', 'ใส่เงินเก่าที่มีอยู่แล้วในวันที่เริ่มใช้ เพื่อไม่นับยอดก่อนหน้านั้น', 'l-sub'), od.wrap, oa.wrap, bt('บันทึกเงินตั้งต้น', () => {
      try { const v = satang(oa.v); requireValue(od.v && od.v <= bangkok(), 'เลือกวันที่ไม่เกินวันนี้'); save(d => setOpening(d, od.v, v, bangkok()), 'บันทึกเงินตั้งต้นแล้ว', 1); } catch (e) { warn(e); }
    }, 'l-sec w-full')));
    mForm('ปรับยอดให้ตรงเงินจริง', [act], 'ยืนยันยอดจริง',
      () => save(d => reconcile(d, dr.read().days, satang(act.v), bangkok()), 'ปรับยอดตรงเงินจริงแล้ว', 1),
      render, 'ระบบคำนวณ ' + thb(m.cash.available) + ' · ปรับเฉพาะผลต่างวันนี้', [det]);
  }

  function editBill(b) {
    const v = b?.version, nm = fld('ชื่อบิล', v?.name || ''), cat = fld('หมวดบิล', v?.category ?? categories[0], 'text', categories.map(c => [c, c]));
    const amt = fld('ยอดตามแผน (บาท)', v ? v.amount / 100 : '', 'money'), dy = fld('ครบกำหนดวันที่ (1–31)', v?.day ?? 25, 'days');
    const fr = fld('ความถี่', v?.once ? 'once' : 'rep', 'text', [['rep', 'ประจำทุกเดือน'], ['once', 'ครั้งเดียว']]);
    const st = fld('เริ่มเดือน', b?.month ?? month, 'month'), ac = fld('สถานะ', v?.active === false ? 'off' : 'on', 'text', [['on', 'ใช้งาน'], ['off', 'หยุดใช้']]);
    st.inp.max = cur();
    const ex = b ? [bt('ลบบิลนี้', () => mForm('ลบบิล ' + v.name, [], 'ยืนยันลบบิล', () => save(d => deleteBill(d, b.template.id, true), 'ลบบิลแล้ว', 1), render), 'l-dng w-full')] : [];
    mForm(v ? 'แก้ไขบิล' : 'เพิ่มบิล', [nm, cat, amt, dy, fr, ...(v ? [] : [st]), ac], 'บันทึกบิล', () => {
      const from = b?.month ?? st.v;
      requireValue(validMonth(from) && from <= cur(), 'เลือกเดือนไม่เกินเดือนนี้');
      requireValue(/^\d{1,2}$/.test(dy.v) && +dy.v >= 1 && +dy.v <= 31, 'วันที่ 1–31');
      save(d => saveBill(d, { category: cat.v, name: nm.v, amount: satang(amt.v), day: +dy.v, start: from, active: ac.v === 'on', ...(fr.v === 'once' ? { once: true } : {}) }, b?.template),
        'บันทึกบิลแล้ว', 0, () => { month = from; tab = 'bills'; render(); });
    }, render, 'มีผลตั้งแต่ ' + thaiM(b?.month ?? month), ex);
  }

  function payForm(b, ed = 0) {
    const amt = fld('ยอดจ่ายจริง (บาท)', (ed ? b.paid.amount : b.version.amount) / 100, 'money'), dt = fld('วันที่จ่ายจริง', ed ? b.paid.date : bangkok(), 'date');
    dt.inp.max = bangkok();
    const ex = ed ? [bt('แก้ไขรายละเอียดบิลประจำ', () => editBill(b), 'l-gho w-full')] : [];
    mForm((ed ? 'แก้ยอดจ่าย ' : 'จ่าย ') + b.version.name, [amt, dt], ed ? 'บันทึกยอดจ่าย' : 'ยืนยันจ่ายแล้ว',
      () => save(d => payBill(d, b.template.id, b.month, dt.v, satang(amt.v), !!ed), ed ? 'แก้ยอดจ่ายแล้ว' : 'บันทึกการจ่ายแล้ว', 0, () => render(1)),
      () => render(1), 'บิล ' + thaiM(b.month), ex);
  }

  function openFiles() {
    clrT();
    const dl = bt('สำรองเป็นไฟล์ JSON', () => {
      try {
        const u = URL.createObjectURL(new Blob([store.backup()], { type: 'application/json' })), a = el('a');
        a.href = u; a.download = 'vroomi-life-' + bangkok() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
      } catch (e) { warn(e); }
    }, 'l-sec w-full');
    const inp = el('input', null, 'l-file-hide', { type: 'file', accept: '.json', 'aria-hidden': 'true', tabindex: '-1' });
    inp.disabled = !!state.revision;
    inp.onchange = async () => {
      const s = inp.files[0]; if (!s) return;
      try {
        requireValue(s.size <= 16 * 1024 * 1024, 'ไฟล์ใหญ่เกินไป');
        const res = validate(JSON.parse(await s.text()), dr.scope);
        if (!dr.active() || !inp.isConnected || state.revision !== null) return;
        mForm('กู้คืนข้อมูลชีวิตส่วนตัว', [], 'ยืนยันกู้คืน', () => save(d => { requireValue(d.revision === null, 'กู้คืนได้เฉพาะสมุดว่าง'); return res; }, 'กู้คืนแล้ว'),
          openFiles, res.entries.length + ' รายการ · ' + res.bills.length + ' บิล');
      } catch (e) { warn(e); }
    };
    const pick = bt('เลือกไฟล์สำรอง (.json)', () => inp.click(), 'l-gho w-full');
    pick.disabled = !!state.revision;
    const restoreBox = bx('grid gap-1', pick, inp,
      el('small', state.revision ? 'กู้คืนได้เฉพาะสมุดว่างเท่านั้น (ลบข้อมูลเดิมก่อนหากต้องการนำเข้า)' : 'เลือกไฟล์ .json ที่สำรองไว้จากโปรไฟล์เดิม', 'l-sub'));
    const clr = bt('ลบข้อมูลชีวิตส่วนตัว', () => {
      const w = fld('พิมพ์ ลบ เพื่อยืนยัน');
      mForm('ลบเฉพาะสมุดชีวิตส่วนตัว', [w], 'ยืนยันลบ', () => { requireValue(w.v === 'ลบ', 'พิมพ์ ลบ เพื่อยืนยัน'); save(() => null, 'ลบแล้ว'); },
        openFiles, 'ลบทุกเดือน ไม่กระทบงานขับรถ');
    }, 'l-dng w-full');
    show([bx('flex items-center gap-2', bt('‹ กลับ', render, 'l-gho'), el('h1', 'ข้อมูลบนเครื่อง')),
      bx('l-card l-frm grid gap-2.5', el('p', 'ไฟล์สำรองไม่เข้ารหัส กู้คืนได้เฉพาะโปรไฟล์เดิม', 'l-sub'), dl, restoreBox, clr)]);
  }

  function drawAmount(node, value, digits) {
    const [whole, cents] = thb(value).split('.');
    node.style.setProperty('--digits', digits || whole.length + (cents ? 2 : 0));
    node.firstChild.textContent = whole;
    node.lastChild.textContent = cents ? '.' + cents : '';
    node.classList.toggle('neg', value < 0);
  }
  function buildHero(m, amount) {
    const c = m.cash;
    const counter = el('strong', null, 'life-amount tabular', { 'aria-label': thb(amount) });
    counter.append(el('span'), el('small'));
    drawAmount(counter, amount);
    const lbl = bx('inline-flex items-center gap-1.5 flex-wrap text-sm font-semibold l-sub',
      bx('inline-flex items-center gap-2', el('span', null, 'status-dot', { 'aria-hidden': 'true' }),
        el('span', c ? c.label : 'ยอดสุทธิของเดือน')));
    if (c?.verified) lbl.append(pl('✓ ตรงเงินจริง', 'l-p-ok'));
    const recBtn = c ? bt('', () => openRec(m), 'l-rec', { 'aria-label': 'ปรับยอดให้ตรงเงินจริง' }) : null;
    if (recBtn) recBtn.append(pencilIco(), el('span', 'ปรับยอด'));
    const card = bx('l-card l-hero' + (amount < 0 ? ' l-short' : ''),
      bx(RC, lbl, ...(recBtn ? [recBtn] : [])),
      bx('l-total', counter));
    if (c) {
      card.append(bx(RC, el('span', 'ใช้ได้วันละ ' + thb(c.daily * 100), 'l-dpill tabular'), el('span', 'เหลือ ' + c.remaining + ' วัน', 'l-sub tabular')));
      const chip = (name, n) => bx('', el('span', name), el('b', thb(n), 'tabular'));
      card.append(bx('l-glass', chip('เงินสด', c.available), chip('กันจ่ายบิล', c.bills), chip('ออมที่ยังขาด', c.saving)));
      if (c.raw < 0) card.append(bx('l-sf mt-2', el('strong', (c.reserves > 0 ? 'ขาดเงินสำรองอีก ' : 'รายจ่ายเกินเงินสด ') + thb(c.shortfall), 'block'), el('span', 'ใช้ได้วันละ ฿0 จนกว่าจะมีรายรับเพิ่ม')));
    }
    const resParts = c?.reserves > 0 ? [
      ...(c.bills > 0 ? ['บิลรอจ่าย ' + thb(c.bills)] : []),
      ...(c.saving > 0 ? ['เป้าออมที่ยังขาด ' + thb(c.saving)] : [])
    ] : [];
    // The three chips show the parts visually. Describe the total as one sum for assistive tech.
    const showSaving = m.savings || m.actual.some(r => r.kind === 'deposit');
    const status = bx('l-hft',
      ...(resParts.length ? [
        at(el('strong', 'กันไว้ ' + thb(c.reserves), 'tabular'), { 'aria-describedby': 'l-reserves' }),
        el('div', resParts.join(' + '), 'l-rhint sr-only', { id: 'l-reserves' }),
        infoHint('เงินที่เตรียมไว้จ่ายบิลและออมให้ถึงเป้า', 'l-hft-hint')
      ] : []),
      ...(!resParts.length || showSaving ? [el('div', 'รับ ' + thb(m.profit + m.income + m.salary)
        + ' · จ่าย ' + thb(m.expenses) + (showSaving ? ' · ออม ' + thb(m.savings) : ''), 'l-flow tabular')] : []),
      el('span', 'เก็บในเครื่อง · ยังไม่ได้ซิงก์', 'l-local'));
    return [card, status];
  }

  // The selected ledger month pins the newest visible week and month.
  let byMonth = false, chartAnchor, offset = 0, picked = null;
  function profitChart(days, today) {
    const anchor = month === today.slice(0, 7) ? today : dueDate(month, 31);
    const changedMonth = chartAnchor && chartAnchor !== anchor;
    if (chartAnchor !== anchor) {
      chartAnchor = anchor;
      offset = 0;
      picked = null;
    }
    let week, selected;
    const range = el('span', null, 'tabular', { 'aria-live': 'polite' });
    const move = step => { offset += step; picked = null; draw(); };
    const prev = bt('‹', () => move(-1), 'l-ico', { 'aria-label': 'สัปดาห์ก่อน' });
    const next = bt('›', () => move(1), 'l-ico', { 'aria-label': 'สัปดาห์ถัดไป' });
    const nav = bx('l-week', prev, range, next);
    const total = el('strong', '', 'l-period-total tabular', { 'aria-live': 'polite' });
    const signed = n => (n > 0 ? '+' : '') + thb(n);
    function monthDay(i) {
      const d = new Date(month + '-01');
      d.setUTCMonth(d.getUTCMonth() + 6 * offset + i - 5, 1);
      return d.toISOString().slice(0, 10);
    }
    const net = driverNet(days), totals = new Map();
    for (const [date, profit] of net) {
      if (date > today) continue;
      const key = date.slice(0, 7);
      totals.set(key, (totals.get(key) || 0) + profit);
    }
    const tip = el('span'), value = el('strong', null, TB);
    const modes = ['สัปดาห์', 'เดือน'].map((text, i) => bt(text, () => {
      byMonth = !!i;
      offset = 0;
      picked = null;
      draw();
    }));
    const bars = Array.from({ length: 7 }, (_, i) => {
      const fill = el('span', null, 'bar-fill'), label = el('span');
      const button = bt('', () => {
        picked = selected = i;
        select();
      }, 'bar-col');
      button.style.setProperty('--inset', (3 - i) * 3 + 'px');
      const track = el('span', null, 'bar-track');
      track.append(fill);
      button.append(track, label);
      return { button, fill, label };
    });
    const plot = bx('bar-chart', ...bars.map(b => b.button));
    function select() {
      bars.forEach(({ button }, i) => button.setAttribute('aria-pressed', i === selected));
      const bar = bars[selected];
      tip.textContent = bar.title;
      value.textContent = bar.money;
    }
    function draw() {
      modes.forEach((b, i) => b.setAttribute('aria-pressed', !!i === byMonth));
      const count = byMonth ? 6 : 7;
      plot.classList.toggle('l-months', byMonth);
      if (byMonth) bars[6].button.remove();
      else if (plot.childElementCount === 6) plot.append(bars[6].button);
      prev.setAttribute('aria-label', byMonth ? '6 เดือนก่อน' : 'สัปดาห์ก่อน');
      next.setAttribute('aria-label', byMonth ? '6 เดือนถัดไป' : 'สัปดาห์ถัดไป');
      next.disabled = offset === 0;
      if (byMonth) {
        const short = { month: 'short', year: '2-digit' };
        range.textContent = fmt(monthDay(0), short) + ' – ' + fmt(monthDay(5), short);
        prev.disabled = monthDay(0) <= '1900-01-01';
      } else {
        week = calendarWeek(anchor, today, offset);
        const first = week[0].day, last = week[6].day;
        const short = { day: 'numeric', month: 'short' };
        range.textContent = fmt(first, first.slice(0, 7) === last.slice(0, 7) ? { day: 'numeric' } : short) + '–' + fmt(last, short);
        prev.disabled = first <= '1900-01-01';
      }
      selected = picked ?? (byMonth || offset ? count - 1 : week.findIndex(d => d.day === anchor));
      let max = 1, sum = 0;
      const visible = bars.slice(0, count);
      visible.forEach((bar, i) => {
        const day = byMonth ? monthDay(i) : week[i].day;
        const key = day.slice(0, 7), future = !byMonth && week[i].future;
        const n = future ? 0 : (byMonth ? totals.get(key) : net.get(day)) || 0;
        bar.button.disabled = future;
        if (!byMonth && week[i].today) bar.button.setAttribute('aria-current', 'date');
        else bar.button.removeAttribute('aria-current');
        bar.label.textContent = byMonth ? fmt(day, { month: 'short' }) : week[i].label;
        bar.title = byMonth ? thaiM(key) : day === today
          ? 'วันนี้ (' + bar.label.textContent + ' ' + fmt(day, { day: 'numeric', month: 'short' }) + ')' : thai(day);
        sum += n;
        bar.money = future ? 'ยังไม่ถึงวัน' : signed(n);
        bar.button.setAttribute('aria-label', bar.title + ' ' + bar.money);
        bar.button.classList.toggle('neg', n < 0);
        bar.size = Math.abs(n);
        max = Math.max(max, bar.size);
      });
      total.textContent = (byMonth ? 'รวม 6 เดือน: ' : 'รวม 7 วัน: ') + signed(sum);
      for (const [i, bar] of visible.entries()) {
        bar.fill.style.height = bar.button.disabled ? '0%' : Math.max(12, 100 * bar.size / max) + '%';
        bar.fill.style.animationDelay = i * 15 + 'ms';
      }
      // Flush the previous animation before replaying on the same plot, even
      // for equal heights and rapid taps. A rebuilt month starts on insertion.
      plot.classList.remove('l-rise');
      if (!still() && (plot.isConnected || changedMonth)) {
        if (plot.isConnected) void plot.offsetHeight;
        plot.classList.add('l-rise');
      }
      select();
    }
    draw();
    return bx('l-card l-profit',
      bx(RC, bx('', el('h2', 'กำไรขับรถสุทธิ'), el('div', 'แตะแท่งกราฟเพื่อดูยอดจริง', 'l-sub')), bx('seg-mini', ...modes)),
      nav, total, at(bx('chart-tooltip', tip, value), { role: 'status' }), plot);
  }

  function buildIncomeCard(m) {
    const per = m.salary + m.income;
    const r = (t, s, v, whole = false) => bx('flex items-center justify-between gap-2 py-2 text-sm', bx('', el('div', t), el('div', s, 'l-sub')), el('strong', (whole ? thbWhole : thb)(v), TB));
    return bx('l-card', bx(RC, el('h2', 'เงินเข้าเดือนนี้'), el('strong', thb(m.profit + per), TB)),
      bx('l-split', r(T_DRV, T_AUTO, m.profit, true), r('รายได้ส่วนตัวอื่นๆ', m.expected ? 'รอรับ ' + thb(m.expected) : 'เงินเดือน ฟรีแลนซ์ อื่นๆ', per)));
  }

  function buildBudgetCard(m, today, bars) {
    const list = bx('l-budgets'), dayN = +today.slice(8), maxD = +dueDate(month, 31).slice(8);
    const pace = Math.min(98, Math.max(2, dayN / maxD * 100));
    for (const [k, lbl] of bMeta) {
      const p = m.progress.find(x => x.key === k), lb = bx('inline-flex items-center gap-1.5 flex-wrap font-semibold text-sm', el('span', lbl));
      if (p.over) lb.append(pl('เกินงบ ' + thb(p.actual - p.target), 'l-p-w'));
      else if (k === 'saving' && p.target > 0 && p.actual >= p.target) lb.append(pl('ถึงเป้า', 'l-p-ok'));
      const rt = el('span', p.target !== null ? thb(p.actual) + ' / ' + thb(p.target) : thb(p.actual) + ' · ยังไม่ตั้งงบ', 'l-sub tabular');
      const pct = p.target > 0 ? Math.min(100, Math.max(0, Math.round(p.actual / p.target * 100))) : (p.over ? 100 : 0);
      const fil = el('div', null, 'l-fil'); fil.style.width = pct + '%';
      bars.push({ fil, pct });
      const trk = bx('l-trk' + (p.over ? ' ov' : ''), fil);
      if (m.cash) { const mk = el('span', null, 'l-pace', { 'aria-hidden': 'true' }); mk.style.left = pace.toFixed(1) + '%'; trk.append(mk); }
      list.append(bx('', bx(RC, lb, rt), trk, ...(k === 'saving' ? [infoHint('เก็บเงินจริงแล้ว กด + ออมเงิน', 'l-sav-hint')] : [])));
    }
    return bx('l-card', bx(RC, el('h2', 'งบชีวิตเดือนนี้'), bt('ดูแผนเดิม >', () => { setOpen(0); dr.planner(); }, 'l-lnk')), list,
      el('p', !m.budget ? 'แตะ "ดูแผนเดิม >" เพื่อตั้งงบ' : m.cash ? 'เส้นตั้ง = วันที่ ' + dayN + '/' + maxD + ' ของเดือน' : '', 'l-sub mt-2'));
  }

  function compactRow(name, meta, amount, status, style, edit, extra, custom) {
    const label = edit.textContent;
    edit.className = 'l-edit';
    edit.replaceChildren(pencilIco(), el('span', label, 'sr-only'));
    for (const action of [edit, extra, custom]) {
      if (!action) continue;
      const verb = action.getAttribute('aria-label') || action.textContent;
      at(action, { 'aria-description': action === custom ? [name, thb(amount), status].join(' · ') : name,
        title: verb.endsWith(name) ? verb : verb + ' · ' + name });
    }
    const value = custom || bx('l-value');
    const money = thb(amount);
    if (money.length > 9) value.classList.add('l-wide');
    value.append(el('strong', money, TB), pl(status, style));
    return bx('l-it item-row',
      bx('l-desc', el('strong', name), el('div', meta, 'l-sub')),
      value, bx('l-acts', edit, ...(extra ? [extra] : [])));
  }

  function buildBills(m) {
    const all = [...m.carry, ...m.bills];
    const w = bx('l-card',
      bx(RC, bx('', el('h2', 'บิลจริง'), el('div', m.outstanding ? 'รอจ่าย ' + thb(m.outstanding) : all.length ? 'จ่ายครบแล้ว' : '', 'l-sub tabular'))),
      infoHint('เพิ่มเฉพาะบิลส่วนตัวที่ยังไม่ได้หักในหน้าจดวันนี้'),
      bt('+ เพิ่มบิล', () => editBill(), 'l-pri l-add-btn w-full mt-2.5'));
    if (!all.length) { w.append(el('p', 'ยังไม่มีบิล แตะ "+ เพิ่มบิล"', 'l-sub mt-2')); return w; }
    const list = bx('l-list');
    for (const b of all) {
      const { paid, version: v } = b;
      const name = paid?.name || v.name;
      const meta = [v.category, paid ? 'จ่าย ' + thai(paid.date) : v.active ? 'ครบ ' + thai(b.due) : 'หยุดใช้', b.month !== month ? 'ค้าง ' + thaiM(b.month) : ''].filter(Boolean).join(' · ');
      const edit = paid ? bt('แก้ไข', () => payForm(b, 1)) : bt('แก้ไขบิล', () => editBill(b));
      let check, custom;
      if (paid || v.active) {
        const action = paid ? 'ยกเลิกการจ่าย' : 'จ่ายบิล ' + name;
        check = bt('', () => paid ? unpayAsk(paid) : save(d => payBill(d, b.template.id, b.month, bangkok(), v.amount), 'จ่ายบิล ' + name + ' แล้ว', 0, () => render(1)),
          'l-chk', { 'aria-pressed': String(!!paid), 'aria-label': action });
        check.append(el('span', action, 'sr-only'));
        if (!paid) {
          custom = bt('', () => payForm(b), 'l-value', { 'aria-label': 'จ่ายระบุยอด' });
        }
      }
      list.append(compactRow(name, meta, paid?.amount ?? v.amount, b.status, stCls[b.status] || 'l-p-o', edit, check, custom));
    }
    w.append(list); return w;
  }

  function buildIncomes(m) {
    const w = bx('l-card', bx(RC, el('h2', 'รายได้หลายทาง')), bt('+ เพิ่มรายได้อื่น', () => editEntry('income'), 'l-pri l-add-btn w-full mt-2'));
    const list = bx('l-list', bx('l-it', bx(RC, bx('', el('div', T_DRV, 'font-bold text-sm'), el('div', T_AUTO, 'l-sub')), el('strong', thbWhole(m.profit), TB))));
    for (const r of m.actual.filter(r => incK.includes(r.kind)).sort((a, b) => b.date.localeCompare(a.date) || b.updated - a.updated)) {
      const pending = r.kind === 'expected';
      const confirm = pending ? bt('ยืนยันรับเงิน', () => editEntry('salary', r, 1), 'l-value', { 'aria-label': 'ยืนยันรับเงิน' }) : null;
      list.append(compactRow(r.name, [thai(r.date), r.note].filter(Boolean).join(' · '), r.amount,
        types[r.kind], pending ? 'l-p-w' : 'l-p-ok', bt('แก้ไข', () => editEntry(r.kind, r)),
        bt('ลบ', () => save(d => removeEntry(d, r.id), 'ลบแล้ว', 1), 'l-remove'), confirm));
    }
    w.append(list); return w;
  }

  function buildExpenses(m, learned) {
    const w = bx('l-card', bx(RC, el('h2', 'จดรายจ่าย')), infoHint('จดเฉพาะยอดที่ยังไม่ได้หักในจดวันนี้หรือบิลจริง', 'l-exp-hint')), c = entryCtl('expense'), chs = [], chips = bx('flex flex-wrap gap-1.5 my-2.5');
    for (const [lbl, k, n, cat] of [['+ 🍜 อาหาร', 'expense', 'อาหาร', categories[1]], ['+ ☕ กาแฟ', 'expense', 'กาแฟ', categories[1]], ['+ 💳 บัตรเครดิต/ผ่อนของ', 'card', 'บัตรเครดิต/ผ่อนของ', ''], ['+ 🐷 ออมเงิน', 'deposit', 'ออมเงิน', '']]) {
      const b = bt(lbl, () => { c.tSel.inp.value = k; c.nm.inp.value = n; if (cat) c.cat.inp.value = cat; c.sync(); for (const x of chs) at(x, { 'aria-pressed': String(x === b) }); c.amt.inp.focus(); }, 'l-chip', { 'aria-pressed': 'false' });
      chs.push(b); chips.append(b);
    }
    const f = el('form', null, 'l-frm grid gap-2'), sub = el('button', 'บันทึกรายการ', 'l-pri'); f.autocomplete = 'off'; sub.type = 'submit';
    f.append(bx(G2, c.tSel.wrap, c.amt.wrap), c.nm.wrap, c.cat.wrap, bx(G2, c.dt.wrap, c.nt.wrap), c.hp, sub);
    f.onsubmit = e => { e.preventDefault(); try { c.submit('expense'); } catch (err) { warn(err); } };
    w.append(chips, f);
    const rows = m.actual.filter(r => !incK.includes(r.kind) && !['adjust', 'opening'].includes(r.kind)).sort((a, b) => b.date.localeCompare(a.date) || b.updated - a.updated);
    if (rows.length) {
      const today = bangkok();
      const thaiFull = d => fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
      const filters = [
        ['all', 'ทั้งหมด'],
        ['expense', 'รายจ่าย'],
        ['payment', 'จ่ายบิล'],
        ['deposit', 'ฝากออม']
      ];
      const fRow = bx('l-st-filters');
      at(fRow, { role: 'group', 'aria-label': 'กรองรายการเดือนนี้' });
      for (const [fid, flbl] of filters) {
        fRow.append(bt(flbl, () => { expFilter = fid; render(1); }, 'l-st-fpill', { 'aria-pressed': String(expFilter === fid) }));
      }
      const matchFilter = r => expFilter === 'all'
        || (expFilter === 'expense' && ['expense', 'card', 'refund'].includes(r.kind))
        || (expFilter === 'payment' && r.kind === 'payment')
        || (expFilter === 'deposit' && ['deposit', 'withdraw'].includes(r.kind));
      const filtered = rows.filter(matchFilter);
      const wrap = bx('l-st-wrap mt-3', bx('l-st-hd', el('div', 'รายการเดือนนี้ (' + rows.length + ')', 'l-st-ttl'), fRow));

      if (!filtered.length) {
        wrap.append(el('p', 'ไม่มีรายการในหมวดนี้', 'l-sub l-st-empty'));
      } else {
        const byDay = new Map();
        for (const r of filtered) {
          if (!byDay.has(r.date)) byDay.set(r.date, []);
          byDay.get(r.date).push(r);
        }
        const rowIcon = (r, group) => {
          if (r.kind === 'payment') return ['is-bill', receiptIco()];
          if (r.kind === 'deposit' || r.kind === 'withdraw') return ['is-sav', presetIco('saving')];
          if (r.kind === 'card') return ['is-exp', presetIco('card')];
          const icons = ['food', 'bus', 'bag', 'home', 'heart', 'other'];
          return ['is-exp', presetIco(icons[SUB_CATEGORIES.indexOf(group)] || 'other')];
        };
        const mkAct = (lbl, ico, cls, fn, name) => {
          const b = bt('', fn, 'l-st-btn ' + cls, { 'aria-label': lbl, title: lbl + ' · ' + name });
          b.append(ico, el('span', lbl, 'sr-only'));
          return b;
        };

        for (const [date, dayRows] of byDay) {
          let spent = 0, saved = 0, refund = 0, withdrawn = 0, card = 0;
          for (const r of dayRows) {
            if (r.kind === 'expense' || r.kind === 'payment') spent += r.amount;
            else if (r.kind === 'deposit') saved += r.amount;
            else if (r.kind === 'refund') refund += r.amount;
            else if (r.kind === 'withdraw') withdrawn += r.amount;
            else if (r.kind === 'card') card += r.amount;
          }
          const parts = [
            ...(spent > 0 ? ['จ่าย ' + thb(spent)] : []),
            ...(saved > 0 ? ['ออม ' + thb(saved)] : []),
            ...(refund > 0 ? ['คืน ' + thb(refund)] : []),
            ...(withdrawn > 0 ? ['ถอนออม ' + thb(withdrawn)] : []),
            ...(card > 0 ? ['รูดบัตร ' + thb(card)] : [])
          ];
          const dayLbl = date === today ? 'วันนี้ · ' + thaiFull(date) : thaiFull(date);
          const grp = bx('l-st-grp',
            bx('l-st-day', el('span', dayLbl, 'l-st-dlbl'), el('span', [dayRows.length + ' รายการ', ...parts].join(' · '), 'l-st-dsum tabular')));
          for (const r of dayRows) {
            const group = ['expense', 'payment', 'refund'].includes(r.kind) ? classifyLifeSubCategory(r, learned) : '';
            const [icoCls, icoSvg] = rowIcon(r, group);
            const icoBox = bx('l-st-ico ' + icoCls, icoSvg);
            at(icoBox, { 'aria-hidden': 'true' });
            const isPos = r.kind === 'deposit' || r.kind === 'refund';
            const isMemo = r.kind === 'card';
            const tagCls = isPos ? 'l-p-ok' : r.kind === 'payment' ? 'l-p-w' : 'l-p-o';
            const subInfo = [group || r.category, splitLifeNote(r.note).text].filter(Boolean).join(' · ');
            const meta = bx('l-st-meta', pl(types[r.kind], 'l-st-tag ' + tagCls), ...(subInfo ? [el('span', subInfo, 'l-st-sub')] : []));
            const amtStr = isPos ? '+' + thb(r.amount) : isMemo ? thb(r.amount) : '-' + thb(r.amount);
            const amtEl = el('strong', amtStr, 'l-st-amt ' + TB + (isPos ? ' is-pos' : isMemo ? ' is-memo' : ''));
            if (amtStr.length > 10) amtEl.classList.add('l-wide');
            const acts = r.kind === 'payment'
              ? [mkAct('ยกเลิกการจ่าย', undoIco(), 'l-st-del', () => unpayAsk(r), r.name)]
              : [
                mkAct('แก้ไข', pencilIco(), 'l-st-ed', () => editEntry(r.kind, r), r.name),
                mkAct('ลบ', trashIco(), 'l-st-del', () => save(d => removeEntry(d, r.id), 'ลบแล้ว', 1, () => render(1)), r.name)
              ];
            grp.append(bx('l-st-row', icoBox, bx('l-st-mid', el('strong', r.name, 'l-st-name'), meta), bx('l-st-right', amtEl, bx('l-st-acts', ...acts))));
          }
          wrap.append(grp);
        }
      }
      w.append(wrap);
    }
    return w;
  }

  let allocationMode = false;
  function buildPlusCard(m, isPlus, learned, today) {
    const cC = categories[3], bLbl = Object.fromEntries(bMeta), over = m.progress.filter(p => p.over);
    const insight = lifeInsight(m, learned, month, today);
    const { spent, biggest, days, income, retained, net, refunds } = insight;
    const percent = (value, total) => (total ? Math.round(100 * value / total) : 0) + '%';
    const period = month === today.slice(0, 7) ? 'เดือนนี้' : thaiM(month);
    const fact = spent ? period + (refunds ? ' ก่อนหักเงินคืน' : '') + 'หนักสุดที่ ' + biggest.label + ' ' + percent(biggest.value, spent)
      + ' (' + thb(biggest.value) + ' · เฉลี่ยวันละ ' + thb(Math.round(biggest.value / days / 100) * 100) + ')'
      : 'ยังไม่มีรายจ่าย ลองจดรายการแรกเพื่อดูสัดส่วน';
    const splitFact = income <= 0 ? 'ยังไม่มีเงินเข้าสุทธิให้เทียบสัดส่วน'
      : net > income ? 'จ่ายเกินเงินเข้า ' + thb(net - income) + ' · แสดงสัดส่วนจากยอดจ่ายจริง'
        : 'เก็บออมและเงินเหลือคิดเป็น ' + percent(retained, income) + ' ของเงินเข้า' + period;
    const pb = el('span', null, 'l-pb');
    pb.append(sparkleIco(), el('span', 'Life Insight · Plus'));
    const card = bx('l-card l-plus', bx(RC, pb, el('span', isPlus ? 'สมาชิก Plus' : '฿249/ปี', 'l-sub ' + TB)));
    const colors = ['#30B087', '#829FCC', '#F18474', '#DEB668', '#75CFBF', '#ADA0D4'];
    if (!isPlus) {
      const preview = ['ค่ากินอยู่', 'บิล/ค่าบ้าน', 'อื่นๆ'].map((label, i) => ({ label, value: [420000, 300000, 280000][i] }));
      const cta = bt('', () => dr.openPlus(), 'l-gold');
      cta.append(sparkleIco(), el('span', 'ปลดล็อก Life Insight · ฿249/ปี'));
      card.append(at(bx('l-blur', donut(preview, colors, false)), { 'aria-hidden': 'true', inert: '' }),
        el('p', fact, 'l-fact'), cta);
      return card;
    }
    const body = bx('l-insight');
    const modes = ['จ่ายไปกับอะไร', 'แบ่งเงินเดือนนี้'].map((label, index) => bt(label, () => {
      allocationMode = Boolean(index);
      draw();
    }));
    const switches = at(bx('l-switch', ...modes), { role: 'group', 'aria-label': 'มุมมอง Life Insight' });
    function draw() {
      modes.forEach((button, i) => at(button, { 'aria-pressed': String(Boolean(i) === allocationMode) }));
      const summary = el('p', allocationMode ? splitFact : fact, 'l-fact', { role: 'status' });
      const parts = allocationMode ? insight.allocation : insight.groups;
      const palette = allocationMode ? [colors[1], colors[3], colors[0]] : colors;
      body.replaceChildren(donut(parts, palette, !allocationMode), summary);
    }
    card.append(switches, body);
    draw();

    function donut(parts, palette, drill) {
      const total = parts.reduce((sum, p) => sum + p.value, 0);
      const svg = svgEl('svg', { viewBox: '0 0 140 140', class: 'l-donut', role: 'group',
        'aria-label': drill ? 'รายจ่ายแยกตามหมวด' : 'สัดส่วนการแบ่งเงิน' });
      const defs = svgEl('defs', {});
      svg.append(defs);
      if (!total) svg.append(svgEl('circle', { cx: 70, cy: 70, r: 52, fill: 'none', stroke: 'var(--lf)', 'stroke-width': 17 }));
      const title = el('span'), amount = el('b', null, TB), pct = el('span');
      const center = at(bx('l-dcen', title, amount, pct), { 'aria-live': 'polite' });
      const legend = bx('l-legend'), detail = bx('l-top-payments');
      const chart = bx('l-chart', bx('l-dwrap', svg, center), legend);
      const controls = [];
      let selected = null;
      function select(part) {
        selected = part === selected ? null : part;
        for (const { item, arc, pill, shape } of controls) {
          const active = item === selected;
          at(pill, { 'aria-pressed': String(active) });
          if (arc) at(arc, { d: shape(active ? 11 : 8.5), 'aria-pressed': String(active) });
        }
        title.textContent = selected?.label || (drill ? (refunds ? 'ก่อนหักคืน' : 'จ่ายรวม') : 'รวม');
        amount.textContent = thb(selected?.value ?? total);
        amount.style.setProperty('--chars', amount.textContent.length);
        pct.textContent = selected ? percent(selected.value, total) : '';
        detail.replaceChildren();
        if (!selected || !drill) return;
        detail.append(el('strong', 'จ่ายมากสุด · ' + selected.label));
        for (const item of topPurchases(selected.rows)) {
          detail.append(bx('l-top-line', el('span', item.title), el('span', item.count + ' ครั้ง', TB),
            el('b', thb(item.amount), TB)));
        }
      }
      // Filled sectors with rounded corners leave true gaps, even over a gradient card.
      const pt = (a, r = 52) => [(70 + r * Math.cos(a)).toFixed(3), (70 + r * Math.sin(a)).toFixed(3)];
      function sector(start, span, half) {
        const outer = 52 + half, inner = 52 - half;
        const full = span === 2 * Math.PI;
        const gap = full ? 0 : Math.min(.028, span * .12);
        const a = start + gap, b = start + span - gap;
        const corner = full ? 0 : Math.min(4, (b - a) * inner * .28);
        const u = corner / outer, v = corner / inner;
        const arc = (r, trim, sweep, end) => 'A' + r + ' ' + r + ' 0 ' +
          (b - a - 2 * trim > Math.PI ? 1 : 0) + ' ' + sweep + ' ' + pt(end, r);
        if (full) return [outer, inner].map(r => 'M70 ' + (70 - r) + 'a' + r + ' ' + r + ' 0 1 1 0 ' +
          2 * r + 'a' + r + ' ' + r + ' 0 1 1 0 ' + (-2 * r) + 'Z').join('');
        return 'M' + pt(a + u, outer) + arc(outer, u, 1, b - u)
          + 'Q' + pt(b, outer) + ' ' + pt(b, outer - corner)
          + 'L' + pt(b, inner + corner) + 'Q' + pt(b, inner) + ' ' + pt(b - v, inner)
          + arc(inner, v, 0, a + v) + 'Q' + pt(a, inner) + ' ' + pt(a, inner + corner)
          + 'L' + pt(a, outer - corner) + 'Q' + pt(a, outer) + ' ' + pt(a + u, outer) + 'Z';
      }
      let a0 = -Math.PI / 2;
      parts.forEach((item, i) => {
        const { label, value } = item;
        if (drill && !value) return;
        const color = palette[i], ratio = percent(value, total);
        let arc, shape;
        if (value) {
          const span = value / total * 2 * Math.PI, start = a0;
          const [mx, my] = pt(start + span / 2);
          shape = half => sector(start, span, half);
          const id = 'life-slice-' + i;
          const gradient = svgEl('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 40, y1: 8, x2: 90, y2: 132 });
          for (const [offset, tone] of [[0, 'white'], [.52, ''], [1, '#586DA0']]) {
            gradient.append(svgEl('stop', { offset, 'stop-color': tone ? 'color-mix(in srgb,' + color + ' 78%,' + tone + ')' : color }));
          }
          defs.append(gradient);
          arc = svgEl('path', {
            fill: 'url(#' + id + ') ' + color, color, stroke: 'none', 'fill-rule': 'evenodd',
            'data-mid': [mx * 120 / 140, my * 120 / 140], class: isPlus ? 'l-darc' : ''
          });
          if (isPlus) {
            at(arc, { role: 'button', tabindex: '0', 'aria-label': label + ' ' + ratio + ' ' + thb(value) });
            arc.onclick = () => select(item);
            arc.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(item); } };
          }
          a0 += span;
          svg.append(arc);
        }
        const dot = el('span', null, 'l-dot');
        dot.style.background = color;
        const pill = bt('', () => select(item), 'l-mp leg-row');
        pill.append(dot, el('span', label), el('span', ratio, TB), el('span', thb(value), TB));
        if (!isPlus) { pill.disabled = true; pill.tabIndex = -1; }
        controls.push({ item, arc, pill, shape });
        legend.append(pill);
      });
      if (drill && !total) legend.append(el('strong', 'เริ่มจากจดไว'), el('span', 'เช่น กาแฟ 60', 'l-sub'));
      select(null);
      return bx('l-chart-block', chart, detail);
    }

    const burden = m.bills.reduce((a, b) => a + (b.paid ? b.paid.amount : 0), 0) + m.outstanding;
    const creditB = [...m.carry, ...m.bills].reduce((a, b) => a + (b.version.category === cC && (b.paid || b.version.active) ? (b.paid?.amount ?? b.version.amount) : 0), 0);
    const ratio = income > 0 && burden ? Math.round(burden / income * 100) + '% ของเงินเข้า' : '', savT = m.budget?.saving ?? 0;
    const savSub = savT ? (m.savings >= savT ? 'ถึงเป้าออม ' + thb(savT) + ' แล้ว ✓' : Math.round(Math.max(0, m.savings) / savT * 100) + '% ของเป้า ' + thb(savT) + ' · เหลือ ' + thb(savT - m.savings)) : 'ตั้งเป้าออมในแผนเดิมเพื่อติดตาม';
    const r2 = (t, s, v) => bx('flex items-center justify-between gap-2 py-2 text-sm', bx('', el('div', t, 'font-bold'), el('div', s, 'l-sub')), el('strong', thb(v), TB));
    card.append(bx('l-split',
      bx('py-2 text-sm', el('div', 'หมวดเกินงบเดือนนี้', 'font-bold'),
        over.length ? bx('flex flex-wrap gap-1.5 mt-1', ...over.map(p => pl(bLbl[p.key] + ' +' + thb(p.actual - p.target), 'l-p-l ' + TB)))
          : el('div', m.budget ? 'ยังไม่เกินงบทุกหมวด ✓' : 'ยังไม่ตั้งงบในแผนเดิม', 'l-sub')),
      r2('ภาระบิลและผ่อน', [creditB ? 'บัตร/ผ่อน ' + thb(creditB) : '', m.outstanding ? 'รอจ่าย ' + thb(m.outstanding) : 'จ่ายบิลครบแล้ว', ratio].filter(Boolean).join(' · '), burden),
      r2('ความคืบหน้าเงินออมจริง', savSub, m.savings)
    ));
    return card;
  }

  const guideKey = () => 'vroomi_life_guide_v1:' + dr.scope;
  let guideOff = 0;
  try { guideOff = localStorage.getItem(guideKey()) === '1' ? 1 : 0; } catch { /* optional */ }
  function buildGuide() {
    if (guideOff || state.bills.length || state.entries.length || state.opening) return null;
    const hide = bt('✕', () => {
      guideOff = 1;
      try { localStorage.setItem(guideKey(), '1'); } catch { /* optional */ }
      render(1);
    }, 'l-gcls', { 'aria-label': 'ปิดคำแนะนำเริ่มต้น' });
    const list = el('ol', null, 'l-glist');
    for (const step of ['1) เช็กงบ 4 หมวดในหน้าแผนเดิม', '2) เพิ่มบิลส่วนตัว (ไม่รวมค่างวดรถ)', '3) จดรายจ่ายนอกงาน']) list.append(el('li', step));
    return bx('l-card l-guide', bx(RC, el('h2', 'เริ่มใช้งานง่ายๆ 3 ขั้นตอน'), hide), list);
  }

  function openQuickGuide(trigger) {
    closeQG?.(0);
    closeQL?.(0);
    let idx = 0;
    const prevFocus = trigger || document.activeElement;
    const ttl = el('h2', '', 'l-qg-ttl', { id: 'l-qg-title' });
    const clsBtn = bt('×', () => close(1), 'l-qg-cls', { 'aria-label': 'ปิดวิธีใช้' });
    const dots = [];
    const dotRow = bx('l-qg-dots');
    at(dotRow, { role: 'group', 'aria-label': 'ความคืบหน้าวิธีใช้' });
    for (let i = 0; i < 4; i++) {
      const db = bt('', () => draw(i), 'l-qg-dot', { 'aria-label': 'ขั้นตอน ' + (i + 1) + ' จาก 4' });
      db.append(el('span', null, 'l-qg-dot-in', { 'aria-hidden': 'true' }));
      dots.push(db);
      dotRow.append(db);
    }
    const body = bx('l-qg-body');
    const backBtn = bt('ย้อนกลับ', () => idx > 0 && draw(idx - 1), 'l-gho');
    const nextBtn = bt('ถัดไป →', () => idx < 3 ? draw(idx + 1) : close(1), 'l-pri');
    const sheet = bx('l-qg',
      bx('l-qg-hd', el('span', null, 'l-qg-grab', { 'aria-hidden': 'true' }), bx('l-qg-top', ttl, clsBtn), dotRow),
      body,
      bx('l-qg-ft', backBtn, nextBtn));
    at(sheet, { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'l-qg-title' });
    const ov = bx('l-qg-ov', sheet);
    ov.onclick = e => { if (e.target === ov) close(1); };

    const exBadge = () => pl('ตัวอย่าง', 'l-qg-ex');
    const tipBox = txt => bx('l-qg-tip', el('span', '💡', 'l-qg-tip-ico', { 'aria-hidden': 'true' }), el('span', txt));
    const stepNodes = [
      () => {
        const row = (l, v, c = '') => bx('l-qg-row' + (c ? ' ' + c : ''), el('span', l), el('strong', v, TB));
        const demo = bx('l-qg-demo', exBadge(),
          bx('l-qg-calc',
            row('เงินที่มี', '฿3,000'),
            row('บิลที่ต้องกันไว้', '฿3,500'),
            row('เป้าออมที่ยังขาด', '฿500'),
            row('ยังขาดอีก', '−฿1,000', 'l-qg-res')));
        return [
          el('h3', 'มีเงินอยู่ ทำไมยังติดลบ?', 'l-qg-sttl'),
          demo,
          el('p', 'Vroomi ช่วยกันเงินไว้จ่ายบิลและเก็บออมตามเป้า ถ้ายอดติดลบ แปลว่ายังหาเงินไม่ครบตามแผนเดือนนี้', 'l-qg-desc'),
          tipBox('เงินยังอยู่ในมือ แต่มีส่วนที่ต้องเก็บไว้ใช้แล้วนะ')
        ];
      },
      () => {
        const col = (hd, items, cls = '') => {
          const ul = el('ul', null, 'l-qg-ul');
          for (const it of items) ul.append(el('li', it));
          return bx('l-qg-col' + (cls ? ' ' + cls : ''), el('div', hd, 'l-qg-col-h'), ul);
        };
        const demo = bx('l-qg-demo', exBadge(),
          bx('l-qg-cols',
            col('🚗 จดวันนี้', ['ค่าน้ำมัน', 'ค่างวดรถที่หักแล้ว', 'ค่าดูแลรถ']),
            col('🌱 ชีวิต', ['ค่าเช่าห้อง', 'ค่ากินอยู่ส่วนตัว', 'ผ่อนประกันส่วนตัว'], 'l-qg-col-life')),
          el('div', 'เงินก้อนเดียว จดแค่ครั้งเดียว', 'l-qg-note'));
        return [
          el('h3', 'จดตรงไหน เงินถึงไม่หักซ้ำ?', 'l-qg-sttl'),
          demo,
          el('p', 'กำไรจากการขับรถส่งมาหน้าชีวิตให้อัตโนมัติแล้ว จดเพิ่มเฉพาะค่าใช้จ่ายส่วนตัวที่ยังไม่เคยหัก', 'l-qg-desc'),
          tipBox('ค่าข้าวระหว่างวิ่ง ถ้าจดในหน้าแรกแล้ว ไม่ต้องจดที่นี่อีก')
        ];
      },
      () => {
        const bars = bx('l-qg-bars');
        for (const [nm, val, pct] of [
          ['ที่พัก', '฿3,000/3,000 (100%)', 100],
          ['ค่ากินอยู่', '฿1,500/5,000 (30%)', 30],
          ['น้ำไฟเน็ต', '฿400/1,000 (40%)', 40],
          ['เงินออมเป้าหมาย', '฿500/2,000 (25%)', 25]
        ]) {
          const fil = el('div', null, 'l-fil'); fil.style.width = pct + '%';
          bars.append(bx('l-qg-bar', bx('l-qg-brow', el('span', nm, 'font-semibold'), el('span', val, 'l-sub ' + TB)), bx('l-trk', fil)));
        }
        const demo = bx('l-qg-demo', exBadge(), bars, el('div', 'ตั้งเป้าออม ≠ ออมแล้ว', 'l-qg-cap'));
        return [
          el('h3', 'หลอดงบขยับยังไง?', 'l-qg-sttl'),
          demo,
          el('p', 'งบมาจากหน้าวางแผนเป้าหมายชีวิต เมื่อจดรายจ่ายหรือจ่ายบิล หลอดหมวดนั้นจะเพิ่มขึ้น ส่วนเงินออมต้องจดเมื่อเก็บเงินจริง', 'l-qg-desc'),
          tipBox('เก็บเงินแล้ว กด จดรายจ่าย → + 🐷 ออมเงิน เพื่อให้หลอดออมขยับ')
        ];
      },
      () => {
        const tl = el('ol', null, 'l-qg-tl');
        for (const [k, d] of [
          ['🚗 หลังเลิกวิ่ง', 'จดยอดหน้าแรก กำไรเข้าชีวิตอัตโนมัติ'],
          ['☀️ ระหว่างวัน', 'กดจดรายจ่ายส่วนตัว'],
          ['🧾 วันบิลออก', 'เพิ่มบิลจริง จ่ายแล้วกดยืนยันจ่ายแล้ว'],
          ['💰 เงินเดือนเข้า', 'กดรายได้หลายทางแล้วบันทึกรับแล้ว'],
          ['🌱 วันที่เก็บเงิน', 'กดออมเงินตามยอดจริง']
        ]) {
          const li = el('li', null, 'l-qg-tli');
          li.append(el('span', null, 'l-qg-tldot', { 'aria-hidden': 'true' }),
            bx('l-qg-tlt', el('strong', k), el('span', d)));
          tl.append(li);
        }
        const demo = bx('l-qg-demo', exBadge(), tl);
        return [
          el('h3', 'ใช้ทุกวัน ง่ายแค่นี้', 'l-qg-sttl'),
          demo,
          el('p', 'จดตามจังหวะชีวิต แล้วเปิดดูว่าวันนี้ยังใช้เงินได้อีกเท่าไร', 'l-qg-desc'),
          tipBox('สร้างบิลไว้แล้ว ให้กดจ่ายที่บิลเดิม ไม่ต้องจดรายจ่ายซ้ำ')
        ];
      }
    ];

    function draw(next) {
      idx = Math.max(0, Math.min(3, next));
      ttl.textContent = 'วิธีใช้สมุดชีวิต · ' + (idx + 1) + '/4';
      dots.forEach((d, i) => {
        d.classList.toggle('active', i === idx);
        if (i === idx) d.setAttribute('aria-current', 'step');
        else d.removeAttribute('aria-current');
      });
      backBtn.disabled = idx === 0;
      nextBtn.textContent = idx === 3 ? 'เข้าใจแล้ว ✓' : 'ถัดไป →';
      body.replaceChildren(bx('l-qg-slide', ...stepNodes[idx]()));
      body.scrollTop = 0;
    }

    let sx = 0, sy = 0, swiping = 0;
    body.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; swiping = 1;
    }, { passive: true });
    body.addEventListener('touchcancel', () => { swiping = 0; }, { passive: true });
    body.addEventListener('touchend', e => {
      if (!swiping || !e.changedTouches.length) return;
      swiping = 0;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (dx < 0 && idx < 3) draw(idx + 1);
        else if (dx > 0 && idx > 0) draw(idx - 1);
      }
    }, { passive: true });

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(1); return; }
      if (e.key === 'ArrowRight' && idx < 3) { e.preventDefault(); draw(idx + 1); return; }
      if (e.key === 'ArrowLeft' && idx > 0) { e.preventDefault(); draw(idx - 1); return; }
      if (e.key !== 'Tab') return;
      const fs = [...sheet.querySelectorAll('button:not(:disabled), [tabindex]:not([tabindex="-1"])')];
      if (!fs.length) return;
      const first = fs[0], last = fs[fs.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !sheet.contains(document.activeElement)) { e.preventDefault(); last.focus(); }
      } else if (document.activeElement === last || !sheet.contains(document.activeElement)) {
        e.preventDefault(); first.focus();
      }
    }

    function close(restore = 1) {
      removeEventListener('keydown', onKey, true);
      document.body.classList.remove('l-qg-lock');
      ov.remove();
      closeQG = null;
      syncFab();
      if (restore && prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') prevFocus.focus();
    }

    closeQG = close;
    draw(0);
    document.body.classList.add('l-qg-lock');
    root.append(ov);
    syncFab();
    addEventListener('keydown', onKey, true);
    clsBtn.focus();
  }

  function rollToHero(from) {
    render(1, from);
    const hero = panel.querySelector('.l-hero');
    const rect = hero.getBoundingClientRect();
    const space = (toast.getBoundingClientRect().top || innerHeight) - 12;
    if (rect.top < 8 || rect.bottom > space) {
      const top = window.scrollY + rect.top - Math.max(8, (space - rect.height) / 2);
      window.scrollTo({ top, behavior: still() ? 'instant' : 'smooth' });
    }
  }

  function openQuickLog(trigger) {
    closeQG?.(0);
    closeQL?.(0);
    const prevFocus = trigger || document.activeElement;
    let presets = loadPresets(dr.scope);
    let selectedIdx = 0;
    let editing = false;
    let voiceOverride = null;
    let batch = [];
    let voiceStatusText = '';
    let voiceStatusErr = false;
    let voiceSid = 0;
    let rec = null;
    let listening = false;
    let sheetToastTimer = null;
    let sheetErrText = '';
    let activeChipVal = null;

    const isPlusNow = () => {
      try { return Boolean(dr.read().plus); } catch { return false; }
    };

    const ttl = el('h2', 'จดไว', 'l-qg-ttl', { id: 'l-ql-title' });
    const dateChip = pl(month === cur() ? 'วันนี้' : thai(defD()), 'l-ql-date');
    const cfgBtn = bt('', () => {
      stopVoice(false);
      editing = !editing;
      setErr('');
      renderBody();
    }, 'l-ql-cfg', { 'aria-pressed': 'false', 'aria-label': 'ปรับปุ่มลัด' });
    cfgBtn.append(gearIco(), el('span', 'ปรับปุ่มลัด'));
    const clsBtn = bt('×', () => close(1), 'l-qg-cls', { 'aria-label': 'ปิดหน้าต่างจดไว' });

    const sheetToast = el('div', null, 'l-ql-toast', { role: 'status', 'aria-live': 'polite' });
    const sheetErr = el('div', null, 'l-ql-err', { role: 'alert' });
    const body = bx('l-qg-body l-ql-body');
    const sheet = bx('l-qg l-ql',
      bx('l-qg-hd l-ql-hd',
        el('span', null, 'l-qg-grab', { 'aria-hidden': 'true' }),
        bx('l-qg-top', bx('inline-flex items-center gap-1.5 flex-wrap', ttl, dateChip), bx('inline-flex items-center gap-1.5 shrink-0', cfgBtn, clsBtn))),
      sheetToast,
      sheetErr,
      body);
    at(sheet, { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'l-ql-title' });
    const ov = bx('l-qg-ov l-ql-ov', sheet);
    ov.onclick = e => { if (e.target === ov) close(1); };

    function setErr(msg) {
      sheetErrText = msg || '';
      sheetErr.textContent = sheetErrText;
    }

    function showSheetToast(msg) {
      clearTimeout(sheetToastTimer);
      sheetToast.replaceChildren(el('span', msg));
      sheetToastTimer = setTimeout(() => sheetToast.replaceChildren(), 3200);
    }

    function openPlusFromSheet() {
      close(0);
      dr.openPlus();
    }

    let micBtnRef = null, vStatRef = null, vBadgeWrapRef = null, amtInpRef = null;

    function syncVoiceUI() {
      if (micBtnRef) {
        micBtnRef.classList.toggle('l-vbtn-live', listening);
        at(micBtnRef, { 'aria-pressed': String(listening) });
        micBtnRef.replaceChildren(micIco(), el('span', listening ? 'กำลังฟัง... แตะหยุด' : 'พูดจด'));
      }
      if (vStatRef) {
        vStatRef.textContent = voiceStatusText;
        vStatRef.className = 'l-ql-vstat' + (voiceStatusErr ? ' is-err' : '');
      }
      if (vBadgeWrapRef) {
        vBadgeWrapRef.replaceChildren();
        if (isPlusNow()) {
          const pill = el('span', null, 'l-pill l-ql-vpill');
          pill.append(sparkleIco(), el('span', 'Plus · ไม่จำกัด'));
          vBadgeWrapRef.append(pill);
        } else {
          const q = readVoiceQuota(dr.scope, cur());
          if (q.remaining > 0) {
            const pill = el('span', null, 'l-pill l-ql-vpill');
            pill.append(sparkleIco(), el('span', 'ฟรีเหลือ ' + q.remaining + '/' + VOICE_FREE_LIMIT + ' เดือนนี้'));
            vBadgeWrapRef.append(pill);
          } else {
            const up = bt('', openPlusFromSheet, 'l-ql-vup');
            up.append(sparkleIco(), el('span', 'ครบ ' + VOICE_FREE_LIMIT + '/' + VOICE_FREE_LIMIT + ' · ปลดล็อก Plus'));
            vBadgeWrapRef.append(up);
          }
        }
      }
    }

    function stopVoice(keepStatus = true) {
      voiceSid++;
      listening = false;
      if (rec) {
        try { rec.abort(); } catch { /* ignore */ }
        rec = null;
      }
      if (!keepStatus) {
        voiceStatusText = '';
        voiceStatusErr = false;
      }
      syncVoiceUI();
    }

    const textInput = el('input', null, 'l-ql-fbinp', {
      type: 'text', maxLength: 1000, autocomplete: 'off', enterkeyhint: 'go',
      placeholder: 'เช่น ข้าวมันไก่ 60 กาแฟ 85 ออมเงิน 500',
      'aria-label': 'พิมพ์หรือใช้ไมค์คีย์บอร์ด'
    });
    const split = () => applyTranscript(textInput.value);
    textInput.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); split(); }
    };

    function cancelBatch() {
      stopVoice(false);
      batch = [];
      textInput.value = '';
      setErr('');
      renderBody();
      body.scrollTop = 0;
    }

    const choice = row => row.kind + '|' + (row.subCategory || '');
    function renderBatch() {
      const card = bx('l-batch');
      const heading = el('h3', 'พบ ' + batch.length + ' รายการ · ตรวจแล้วกดบันทึกทีเดียว', '', { tabindex: '-1' });
      card.append(heading, el('p', 'ถ้าเปลี่ยนหมวด ครั้งหน้าจะจำให้'));
      const summary = el('div', '', 'l-batch-total tabular', { 'aria-live': 'polite' });
      const confirm = bt('✓ บันทึกทั้งหมด (' + batch.length + ' รายการ)', saveBatch, 'l-batch-save');
      function updateTotals() {
        const sums = { expense: 0, deposit: 0, card: 0 };
        let valid = true;
        for (const row of batch) {
          try {
            const amount = satang(row.amount);
            if (!row.title.trim() || !amount) valid = false;
            sums[row.kind] += amount;
          } catch { valid = false; }
        }
        confirm.disabled = !valid;
        summary.textContent = valid ? [
          sums.expense && 'จ่าย ' + thb(sums.expense),
          sums.deposit && 'ออม ' + thb(sums.deposit),
          sums.card && 'บัตร (ช่วยจำ) ' + thb(sums.card)
        ].filter(Boolean).join(' · ') : 'ตรวจชื่อและยอดเงินให้ครบ ทศนิยมไม่เกิน 2 ตำแหน่ง';
      }
      for (const [i, row] of batch.entries()) {
        const suffix = batch.length > 1 ? ' รายการที่ ' + (i + 1) : '';
        const name = el('input', null, '', { 'aria-label': 'ชื่อรายการ' + suffix, maxlength: 80, autocomplete: 'off' });
        name.value = row.title;
        name.oninput = () => { row.title = name.value; updateTotals(); };
        const amount = el('input', null, 'tabular', { 'aria-label': T_AMT + suffix, inputmode: 'decimal', maxlength: 12, autocomplete: 'off' });
        amount.value = row.amount;
        const price = bx('l-batch-price', el('span', '฿'), amount);
        const line = bx('l-batch-line', name, price);
        const fitAmount = () => line.classList.toggle('is-long', amount.value.length > 5);
        fitAmount();
        amount.oninput = () => { row.amount = amount.value.trim(); fitAmount(); updateTotals(); };
        const select = el('select', null, '', { 'aria-label': 'ประเภทและหมวด รายการที่ ' + (i + 1) });
        for (const cat of SUB_CATEGORIES) select.add(new Option('รายจ่าย · ' + cat, 'expense|' + cat));
        select.add(new Option('บัตร/ผ่อน', 'card|'));
        select.add(new Option('ฝากออม', 'deposit|'));
        select.value = choice(row);
        // Keep the original housing and utility budgets distinct under a single UI label.
        const budget = el('select', null, 'l-batch-budget', { 'aria-label': 'หมวดงบสำหรับบิล รายการที่ ' + (i + 1) });
        for (const c of [categories[0], categories[2], categories[5]]) budget.add(new Option('งบ · ' + c, c));
        const previewRow = bx('l-batch-row', line);
        const syncBudget = () => {
          if (row.subCategory !== 'บิล/ค่าบ้าน') { budget.remove(); return; }
          budget.value = row.category;
          previewRow.append(budget);
        };
        budget.onchange = () => { row.category = budget.value; };
        select.onchange = () => {
          [row.kind, row.subCategory] = select.value.split('|');
          row.category = row.kind === 'expense' ? ledgerCategory(row.subCategory, row.originalBudget) : '';
          syncBudget();
          updateTotals();
        };
        const remove = bt('', () => {
          batch.splice(i, 1);
          if (!batch.length) { cancelBatch(); return; }
          const next = renderBatch();
          card.replaceWith(next);
          next.querySelectorAll('.l-batch-line select')[Math.min(i, batch.length - 1)].focus({ preventScroll: true });
        }, 'l-batch-cut', { 'aria-label': 'ตัดรายการที่ ' + (i + 1) + ' ออก' });
        remove.append(mkThin('l-tico', [['path', { d: 'M6 6l12 12M18 6 6 18' }]]));
        previewRow.append(bx('l-batch-line', select, remove));
        syncBudget();
        card.append(previewRow);
      }
      updateTotals();
      card.append(summary, confirm, bt('ยกเลิก', cancelBatch, 'l-gho'));
      return card;
    }

    function saveBatch() {
      if (!batch.length || busy || !dr.active()) return;
      stopVoice(false);
      setErr('');
      const date = defD();
      const items = batch.map(({ title, amount, kind, category, subCategory }) => ({
        name: title.trim(), amount: satang(amount), kind, category, date, note: subCategoryNote(subCategory)
      }));
      const edits = batch.filter(r => r.initial !== choice(r) || r.originalBudget !== r.category);
      return saveQuick(items, 'บันทึกแล้ว ' + items.length + ' รายการ', edits);
    }

    async function saveQuick(items, message, edits = []) {
      const before = previous;
      let undoLearn;
      const ok = await save(data => {
        for (const item of items) post(data, item);
        return data;
      }, message, 1, null, isSave => {
        if (isSave) {
          undoLearn = learnCorrections(dr.scope, edits);
          if (undoLearn === false) toast.firstChild.append(' · จำหมวดในเครื่องไม่ได้');
          if (ov.isConnected) close(0);
        } else if (undoLearn) undoLearn();
        rollToHero(isSave ? before : previous);
        (toast.querySelector('button') || fab).focus({ preventScroll: true });
      });
      if (!ok) setErr(toast.textContent || 'บันทึกไม่ได้ กรุณาลองอีกครั้ง');
    }

    function applyTranscript(rawText) {
      stopVoice(false);
      textInput.value = rawText;
      setErr('');
      batch = parseLifeVoiceBatch(rawText, loadLearned(dr.scope)).map(row => ({
        ...row, initial: choice(row), originalBudget: row.category
      }));
      if (batch.length) {
        voiceOverride = null;
        activeChipVal = null;
        renderBody();
        body.scrollTop = 0;
        body.querySelector('.l-batch h3').focus({ preventScroll: true });
        return;
      }
      // Preserve the preset/chip fallback when the user only supplied a name.
      const parsed = parseLifeVoice(rawText);
      if (!parsed.transcript) {
        voiceStatusText = 'ยังไม่มีข้อความให้แกะ กรุณาลองพูดหรือพิมพ์อีกครั้ง';
        voiceStatusErr = true;
        syncVoiceUI();
        return;
      }
      let nextIdx = selectedIdx;
      if (parsed.kind === 'deposit') {
        const i = presets.findIndex(p => p.kind === 'deposit');
        if (i >= 0) nextIdx = i;
      } else if (parsed.kind === 'card') {
        const i = presets.findIndex(p => p.kind === 'card');
        if (i >= 0) nextIdx = i;
      } else {
        const byLbl = presets.findIndex(p => p.kind === 'expense' && !p.custom && parsed.name.includes(p.label));
        const byOther = presets.findIndex(p => p.custom);
        const byCat = presets.findIndex(p => p.kind === 'expense' && p.category === parsed.category);
        nextIdx = byLbl >= 0 ? byLbl : byOther >= 0 ? byOther : byCat >= 0 ? byCat : 0;
      }
      selectedIdx = nextIdx;
      activeChipVal = null;
      voiceOverride = parsed;
      voiceStatusText = 'ยังไม่พบจำนวนเงิน กรุณากดชิปหรือพิมพ์ยอดด้านล่าง';
      voiceStatusErr = true;
      setErr('');
      renderBody();
      if (amtInpRef) amtInpRef.focus({ preventScroll: true });
    }

    function startVoice() {
      setErr('');
      if (listening) {
        stopVoice(false);
        return;
      }
      if (!isPlusNow()) {
        const q = readVoiceQuota(dr.scope, cur());
        if (q.remaining <= 0) {
          openPlusFromSheet();
          return;
        }
      }
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        voiceStatusText = 'แตะช่องข้อความแล้วกดรูปไมค์บนคีย์บอร์ดมือถือเพื่อพูดแทนได้เลย';
        voiceStatusErr = false;
        syncVoiceUI();
        textInput.focus();
        return;
      }
      if (!navigator.onLine) {
        voiceStatusText = 'ขณะนี้ออฟไลน์ การแปลงเสียงอาจไม่ทำงาน กรุณากรอกยอดเองได้ทันที';
        voiceStatusErr = true;
        syncVoiceUI();
        return;
      }
      stopVoice(false);
      const sid = ++voiceSid;
      try {
        const r = new SpeechRec();
        r.lang = 'th-TH';
        r.continuous = false;
        r.interimResults = true;
        let lastInterim = '';
        const finishSpeech = text => {
          if (sid !== voiceSid || !dr.active()) return;
          if (!text) { stopVoice(true); return; }
          if (!isPlusNow()) consumeVoiceQuota(dr.scope, cur());
          // applyTranscript invalidates this session before rendering any rows.
          applyTranscript(text);
        };
        r.onstart = () => {
          if (sid !== voiceSid) return;
          listening = true;
          voiceStatusText = 'กำลังฟังภาษาไทย... พูดรายการและยอดเงินได้เลยครับ';
          voiceStatusErr = false;
          syncVoiceUI();
        };
        r.onresult = ev => {
          if (sid !== voiceSid) return;
          // Web Speech results contain the complete recognition session, including
          // unchanged segments. Preserve repeated purchases, even at the same price.
          const parts = Array.from(ev.results);
          const text = parts.map(p => p[0]?.transcript?.trim()).filter(Boolean).join(' ');
          if (!text) return;
          if (parts.every(p => p.isFinal)) { finishSpeech(text); return; }
          lastInterim = text;
          voiceStatusText = 'ได้ยิน: ' + text;
          voiceStatusErr = false;
          syncVoiceUI();
        };
        r.onerror = ev => {
          if (sid !== voiceSid) return;
          const code = ev?.error || 'unknown';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            voiceStatusText = 'ไม่ได้รับอนุญาตใช้ไมโครโฟน กรุณาเปิดสิทธิ์ไมค์หรือกรอกเอง';
          } else if (code === 'no-speech') {
            voiceStatusText = 'ไม่ได้ยินเสียงพูด กรุณาลองใหม่อีกครั้งหรือกรอกเอง';
          } else if (code === 'audio-capture') {
            voiceStatusText = 'ไม่พบไมโครโฟน กรุณากรอกยอดในฟอร์มเอง';
          } else if (code !== 'aborted') {
            voiceStatusText = 'แปลงเสียงไม่สำเร็จ กรุณาลองใหม่หรือกรอกเอง';
          }
          voiceStatusErr = code !== 'aborted';
          stopVoice(true);
        };
        r.onend = () => finishSpeech(lastInterim);
        rec = r;
        r.start();
      } catch {
        if (sid === voiceSid) {
          voiceStatusText = 'ไม่สามารถเริ่มฟังเสียงได้ กรุณากรอกยอดเอง';
          voiceStatusErr = true;
          stopVoice(true);
        }
      }
    }

    const kindOptPairs = [
      ...EXPENSE_CATEGORIES.map(c => ['expense|' + c, 'รายจ่าย · ' + c]),
      ['card|', 'รูดบัตร (ช่วยจำ)'],
      ['deposit|', 'ออมเงิน']
    ];

    function renderEditor() {
      at(cfgBtn, { 'aria-pressed': 'true' });
      const drafts = presets.map(p => ({ ...p }));
      const list = bx('l-ql-edlist');
      drafts.forEach((item, idx) => {
        const lblInp = el('input', null, 'l-ql-edinp', {
          type: 'text', maxLength: 24, placeholder: 'ชื่อปุ่มลัด',
          'aria-label': 'ชื่อปุ่มที่ ' + (idx + 1)
        });
        lblInp.value = item.label;
        lblInp.oninput = () => { item.label = lblInp.value; };

        const emoInp = el('input', null, 'l-ql-emo-inp', {
          type: 'text', maxLength: 8, placeholder: 'อิโมจิ',
          'aria-label': 'อิโมจิ ปุ่มที่ ' + (idx + 1)
        });
        emoInp.value = PRESET_ICON_IDS.includes(item.icon) ? '' : item.icon;

        const ipick = bx('l-ql-ipick');
        const iconBtns = [];
        const syncIcons = () => {
          iconBtns.forEach(({ btn, id }) => at(btn, { 'aria-pressed': String(item.icon === id) }));
        };
        for (const id of PRESET_ICON_IDS) {
          const ib = bt('', () => {
            item.icon = id;
            emoInp.value = '';
            syncIcons();
          }, 'l-ql-ibtn', { 'aria-label': 'ไอคอน ' + PRESET_ICON_LABELS[id], 'aria-pressed': String(item.icon === id) });
          ib.append(presetIco(id));
          iconBtns.push({ btn: ib, id });
          ipick.append(ib);
        }
        emoInp.oninput = () => {
          const v = emoInp.value.trim();
          if (v) { item.icon = v; syncIcons(); }
        };

        const kSel = el('select', null, 'l-ql-eds', { 'aria-label': 'ประเภทและหมวด ปุ่มที่ ' + (idx + 1) });
        for (const [val, text] of kindOptPairs) kSel.add(new Option(text, val));
        kSel.value = item.kind + '|' + (item.kind === 'expense' ? item.category : '');
        kSel.onchange = () => {
          const [k, c] = kSel.value.split('|');
          item.kind = k;
          item.category = k === 'expense' ? c : '';
        };

        list.append(bx('l-ql-edcard',
          bx('l-ql-edtop', el('strong', 'ปุ่มที่ ' + (idx + 1), 'text-xs'), lblInp),
          kSel,
          bx('l-ql-irow', ipick, emoInp)));
      });

      const resetBtn = bt('คืนค่าเริ่มต้น', () => {
        presets = resetPresets(dr.scope);
        selectedIdx = 0;
        editing = false;
        setErr('');
        showSheetToast('คืนค่าปุ่มลัดเริ่มต้นแล้ว');
        renderBody();
      }, 'l-dng');
      const cancelBtn = bt('ยกเลิก', () => {
        editing = false;
        setErr('');
        renderBody();
      }, 'l-gho');
      const saveBtn = bt('บันทึกปุ่มลัด', () => {
        const res = savePresets(dr.scope, drafts);
        presets = res.presets;
        if (!res.ok) { setErr(res.error); return; }
        editing = false;
        setErr('');
        showSheetToast('บันทึกปุ่มลัดแล้ว');
        renderBody();
      }, 'l-pri');

      body.replaceChildren(
        el('p', 'แก้ชื่อ เลือกไอคอนหรือพิมพ์อิโมจิ และตั้งหมวดสำหรับปุ่มลัดทั้ง 6 ปุ่มได้เอง', 'l-sub'),
        list,
        bx('l-ql-edft', resetBtn, cancelBtn, saveBtn)
      );
      body.scrollTop = 0;
    }

    function renderQuickForm() {
      at(cfgBtn, { 'aria-pressed': 'false' });
      const activePreset = presets[selectedIdx] || presets[0];
      const activeKind = voiceOverride ? voiceOverride.kind : activePreset.kind;
      const activeCatInit = voiceOverride
        ? (voiceOverride.kind === 'expense' ? voiceOverride.category : '')
        : (activePreset.kind === 'expense' ? activePreset.category : '');
      const showNameBox = Boolean(activePreset.custom || voiceOverride);

      const micBtn = bt('', startVoice, 'l-vbtn', { 'aria-pressed': String(listening) });
      micBtn.append(micIco(), el('span', listening ? 'กำลังฟัง... แตะหยุด' : 'พูดจด'));
      micBtnRef = micBtn;
      const vBadgeWrap = bx('l-ql-vbadge');
      vBadgeWrapRef = vBadgeWrap;
      const vStat = el('div', voiceStatusText, 'l-ql-vstat' + (voiceStatusErr ? ' is-err' : ''), { role: 'status', 'aria-live': 'polite' });
      vStatRef = vStat;
      const voiceSection = bx('l-ql-vbox', bx('l-ql-vbar', micBtn, vBadgeWrap), vStat);

      voiceSection.append(bx('l-ql-fbrow', textInput, bt('แยกดู', split, 'l-sec')));
      textInput.oninput = () => {
        if (rec || voiceStatusText) stopVoice(false);
        setErr('');
        if (batch.length) {
          batch = [];
          body.querySelector('.l-batch').replaceWith(form);
        }
      };

      const grid = bx('l-ql-grid');
      presets.forEach((p, idx) => {
        const b = bt('', () => {
          selectedIdx = idx;
          voiceOverride = null;
          activeChipVal = null;
          setErr('');
          renderBody();
        }, 'l-ql-pbtn', { 'aria-pressed': String(idx === selectedIdx) });
        b.append(presetIco(p.icon), el('span', p.label, 'l-ql-plbl'));
        grid.append(b);
      });

      const nameInp = el('input', null, '', {
        type: 'text', maxLength: 80, autocomplete: 'off',
        placeholder: activeKind === 'deposit'
          ? 'ชื่อรายการออม เช่น ออมฉุกเฉิน'
          : activePreset.label === 'อื่นๆ'
            ? 'ระบุรายการ เช่น ค่าของใช้, ค่าตัดผม'
            : 'ระบุเพิ่มเติม (เว้นว่างใช้ "' + activePreset.label + '")',
        'aria-label': 'ชื่อรายการ'
      });
      nameInp.value = voiceOverride ? voiceOverride.name : '';

      const allowIncome = activePreset.custom && !voiceOverride && activeKind === 'expense';
      const catSel = el('select', null, '', { 'aria-label': allowIncome ? 'ประเภทและหมวด' : 'หมวดรายจ่าย' });
      for (const c of EXPENSE_CATEGORIES) catSel.add(new Option(allowIncome ? 'รายจ่าย · ' + c : c, c));
      if (allowIncome) catSel.add(new Option('รายรับ · ' + types.income, 'income'));
      catSel.value = EXPENSE_CATEGORIES.includes(activeCatInit) ? activeCatInit : EXPENSE_CATEGORIES[0];

      const extraWrap = bx('l-ql-extra grid gap-2');
      if (showNameBox) {
        extraWrap.append(nameInp);
        if (activeKind === 'expense') extraWrap.append(catSel);
      }

      const chipVals = quickAmountsFor(activeKind);
      const amtInp = el('input', null, 'tabular', {
        inputMode: 'decimal', autocomplete: 'off', maxLength: 14,
        placeholder: activeKind === 'deposit' ? 'ยอดออม เช่น 500' : 'จำนวนเงิน (บาท)',
        'aria-label': T_AMT
      });
      if (activeChipVal != null) amtInp.value = String(activeChipVal);
      amtInpRef = amtInp;

      const chipRow = bx('l-ql-amts');
      const chipBtns = [];
      const syncChips = () => {
        const curNum = amtInp.value.trim();
        chipBtns.forEach(({ btn, val }) => at(btn, { 'aria-pressed': String(curNum === String(val)) }));
      };
      for (const val of chipVals) {
        const cb = bt('฿' + val.toLocaleString('th-TH'), () => {
          activeChipVal = val;
          amtInp.value = String(val);
          setErr('');
          syncChips();
        }, 'l-ql-amt tabular', { 'aria-pressed': 'false' });
        chipBtns.push({ btn: cb, val });
        chipRow.append(cb);
      }
      amtInp.oninput = () => { activeChipVal = null; setErr(''); syncChips(); };
      syncChips();

      const subLabel = activeKind === 'deposit' ? 'บันทึกออม' : activeKind === 'card' ? 'บันทึกรูดบัตร' : 'บันทึกจ่าย';
      const subBtn = el('button', subLabel, 'l-pri l-ql-sub');
      subBtn.type = 'submit';

      const hintTxt = activeKind === 'card'
        ? T_CARD
        : activeKind === 'deposit'
          ? 'เก็บออมจริงไม่นับเป็นรายจ่าย · หลอดเป้าออมจะขยับทันที'
          : 'จดเฉพาะยอดที่ยังไม่ได้หักในหน้าจดวันนี้หรือบิลจริง';

      const hint = infoHint(hintTxt, 'l-ql-hint');
      const isIncome = () => allowIncome && catSel.value === 'income';
      if (allowIncome) {
        const placeholder = nameInp.placeholder;
        catSel.onchange = () => {
          subBtn.textContent = isIncome() ? 'บันทึกรับ' : subLabel;
          nameInp.placeholder = isIncome() ? 'ชื่อรายรับ เช่น ค่าจ้างพิเศษ' : placeholder;
          hint.lastChild.textContent = isIncome() ? 'จดเฉพาะเงินที่ได้รับแล้วและยังไม่ได้จดในยอดขับรถ' : hintTxt;
          setErr('');
        };
      }

      const form = el('form', null, 'l-frm grid gap-2.5');
      form.autocomplete = 'off';
      form.append(
        grid,
        ...(showNameBox ? [extraWrap] : []),
        chipRow,
        bx('l-ql-act', amtInp, subBtn),
        hint
      );

      form.onsubmit = async e => {
        e.preventDefault();
        setErr('');
        try {
          stopVoice(false);
          const rawAmt = amtInp.value.trim();
          const val = satang(rawAmt);
          requireValue(val > 0, 'กรอกมากกว่า 0 บาท');
          const dStr = defD();
          requireValue(dStr && dStr.slice(0, 7) <= cur(), 'ตรวจวันที่');
          const kind = isIncome() ? 'income' : activeKind;
          const fallbackName = kind === 'income' ? types.income : kind === 'deposit' ? 'ออมเงิน' : kind === 'card' ? 'บัตรเครดิต/ผ่อนของ' : activePreset.label;
          const name = (showNameBox ? nameInp.value.trim() : activePreset.label) || fallbackName;
          const category = kind === 'expense' ? (showNameBox ? catSel.value : activePreset.category) : '';
          const item = { kind, name, amount: val, date: dStr, note: '', category };
          await saveQuick([item], 'บันทึก ' + name + ' ' + thb(val) + ' แล้ว');
        } catch (err) {
          setErr(err?.name === 'Error' ? err.message : 'ทำรายการไม่ได้ กรุณาตรวจข้อมูล');
        }
      };

      body.replaceChildren(voiceSection, batch.length ? renderBatch() : form);
      syncVoiceUI();
    }

    function renderBody() {
      if (editing) renderEditor();
      else renderQuickForm();
    }

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(1); return; }
      if (e.key !== 'Tab') return;
      const fs = [...sheet.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')]
        .filter(n => n.offsetParent !== null);
      if (!fs.length) return;
      const first = fs[0], last = fs[fs.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !sheet.contains(document.activeElement)) { e.preventDefault(); last.focus(); }
      } else if (document.activeElement === last || !sheet.contains(document.activeElement)) {
        e.preventDefault(); first.focus();
      }
    }

    function close(restore = 1) {
      stopVoice(false);
      clearTimeout(sheetToastTimer);
      removeEventListener('keydown', onKey, true);
      document.body.classList.remove('l-qg-lock');
      ov.remove();
      closeQL = null;
      abortQLMic = null;
      syncFab();
      if (restore && prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true });
    }

    closeQL = close;
    abortQLMic = () => stopVoice(false);
    renderBody();
    document.body.classList.add('l-qg-lock');
    root.append(ov);
    syncFab();
    addEventListener('keydown', onKey, true);
    clsBtn.focus();
  }

  function showNotice(msg) {
    clrT();
    toast.className = 'l-toast';
    toast.replaceChildren(el('span', msg));
    timer = setTimeout(clrT, 4000);
  }

  function buildExportCard(m, isPlus, today, days) {
    const card = bx('l-card l-export');
    const hd = bx(RC, el('h2', 'ส่งออกข้อมูลสมุดชีวิต'), pl('CSV / PDF', 'l-p-o'));

    // 1.1 Free Tier (Forever): CSV Export (100% local, UTF-8 BOM + Formula Injection Guard)
    const csvSec = bx('l-exp-sec');
    const csvHead = bx('l-exp-row', el('strong', 'ไฟล์ตารางสำหรับ Excel / Google Sheets', 'text-sm'), pl('ฟรีตลอดไป', 'l-p-ok'));
    const csvBtn = bt('ดาวน์โหลด CSV (เปิดใน Excel ได้)', () => {
      if (!dr.active()) return;
      try {
        const { csv, filename, rowCount } = buildLifeCsv(m, month, today);
        if (!rowCount) {
          showNotice('ยังไม่มีข้อมูลในเดือนนี้ให้ส่งออก');
          return;
        }
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
        const a = el('a');
        a.href = url;
        a.download = filename;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showNotice('ดาวน์โหลด CSV เดือน' + thaiM(month) + ' แล้ว');
      } catch (e) {
        warn(e);
      }
    }, 'l-sec l-exp-csv', { id: 'life-btn-export-csv' });
    csvSec.append(csvHead, csvBtn, el('p', 'ทำงานบนเครื่อง 100% ไม่ส่งข้อมูลขึ้นเซิร์ฟเวอร์ รองรับภาษาไทยใน Excel', 'l-exp-note'));

    // 1.2 Plus Tier: A4 PDF Print "สรุปชีวิตการเงิน"
    const pdfSec = bx('l-exp-sec');
    const pb = el('span', null, 'l-pb');
    pb.append(sparkleIco(), el('span', isPlus ? 'Vroomi Plus' : 'Plus'));
    const pdfHead = bx('l-exp-row', el('strong', 'สรุปชีวิตการเงิน (PDF A4)', 'text-sm'), pb);

    const txChk = el('input', null, '', { type: 'checkbox', id: 'life-pdf-opt-tx' });
    txChk.checked = false;
    const txLbl = el('label', null, 'l-exp-chk', { for: 'life-pdf-opt-tx' });
    txLbl.append(txChk, el('span', 'แนบตารางรายการรับ–จ่ายทั้งหมดต่อท้าย'));

    const noteChk = el('input', null, '', { type: 'checkbox', id: 'life-pdf-opt-notes' });
    noteChk.checked = false;
    const noteLbl = el('label', null, 'l-exp-chk', { for: 'life-pdf-opt-notes' });
    noteLbl.append(noteChk, el('span', 'รวมหมายเหตุส่วนตัวในรายงาน'));

    const optsBox = bx('l-exp-opts', txLbl, noteLbl);

    const pdfBtn = bt('พิมพ์สรุปชีวิตการเงิน (PDF)', () => {
      if (!dr.active()) return;
      let plusAllowed = isPlus;
      try { plusAllowed = Boolean(dr.read().plus); } catch { /* fallback to snapshot */ }
      if (!plusAllowed) {
        dr.openPlus();
        return;
      }
      clearLifePrint();
      try {
        if (typeof window.print !== 'function') throw Error('เบราว์เซอร์นี้ยังไม่รองรับหน้าต่างพิมพ์');
        let sheet = document.getElementById('life-print-sheet');
        if (!sheet) {
          sheet = document.createElement('section');
          sheet.id = 'life-print-sheet';
          document.body.append(sheet);
        }
        renderLifePrintSheet(sheet, m, month, today, {
          includeTransactions: Boolean(txChk.checked),
          includeNotes: Boolean(noteChk.checked)
        }, days);
        if (!dr.active()) { clearLifePrint(); return; }
        document.body.classList.add('vroomi-life-print');
        showNotice('ในหน้าต่างพิมพ์ เลือกขนาด A4 แล้วบันทึกเป็น PDF');
        window.print();
      } catch (e) {
        clearLifePrint();
        warn(e);
      }
    }, isPlus ? 'l-pri l-exp-pdf' : 'l-gold l-exp-pdf', { id: 'life-btn-print-pdf' });

    pdfSec.append(
      pdfHead,
      optsBox,
      pdfBtn,
      el('p', 'เลือกปิดทั้งสองช่องไว้เป็นค่าเริ่มต้นเพื่อความเป็นส่วนตัว · เอกสารสำหรับวางแผนส่วนบุคคลเท่านั้น', 'l-exp-note')
    );

    card.append(hd, csvSec, el('div', null, 'l-exp-div'), pdfSec);
    return card;
  }

  function render(keepScroll = 0, batchFrom) {
    const today = bangkok(), snap = dr.read(), m = statement(state, { ...snap, today, month });
    const step = d => { const t = new Date(month + '-01T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + d); month = t.toISOString().slice(0, 7); render(); };
    const prev = bt('‹', () => step(-1), 'l-ico', { 'aria-label': 'เดือนก่อน' });
    const next = bt('›', () => step(1), 'l-ico', { 'aria-label': 'เดือนถัดไป' });
    const mgr = bt('', openFiles, 'l-ico inline-flex items-center justify-center', { 'aria-label': 'ข้อมูลบนเครื่อง' });
    mgr.append(gearIco());
    prev.disabled = month === '1900-01'; next.disabled = month === cur();
    const hd = el('h1', null, 'l-title');
    hd.append(el('span', '🌱 ชีวิต'), pl('Beta', 'l-beta'));
    const helpBtn = bt('', null, 'l-help', { 'aria-label': 'วิธีใช้สมุดชีวิต', 'aria-haspopup': 'dialog' });
    helpBtn.append(helpIco(), el('span', 'วิธีใช้'));
    helpBtn.onclick = () => openQuickGuide(helpBtn);
    const seg = bx('l-seg'); at(seg, { role: 'tablist', 'aria-label': 'หมวดจัดการชีวิต' });
    for (const [id, lbl] of [['bills', 'บิลจริง'], ['income', 'รายได้หลายทาง'], ['expense', 'จดรายจ่าย']]) {
      seg.append(bt(lbl, () => { tab = id; render(1); }, '', { role: 'tab', 'aria-selected': String(tab === id) }));
    }
    const learned = loadLearned(dr.scope);
    const actions = tab === 'bills' ? buildBills(m) : tab === 'income' ? buildIncomes(m) : buildExpenses(m, learned);
    actions.prepend(seg);
    const guide = buildGuide(), amount = m.cash?.raw ?? m.balance, bars = [];
    show([
      bx('l-top', hd, helpBtn),
      bx('l-top', bx('l-month', prev, el('div', thaiM(month), 'l-mlbl'), next), mgr),
      ...(month !== cur() ? [bt('กลับเดือนนี้', () => { month = cur(); render(); }, 'l-sec w-full text-sm')] : []),
      ...(guide ? [guide] : []),
      ...buildHero(m, amount), profitChart(snap.days, today), buildIncomeCard(m), buildBudgetCard(m, today, bars), actions,
      buildPlusCard(m, Boolean(snap.plus), learned, today),
      buildExportCard(m, Boolean(snap.plus), today, snap.days),
      bt('สำรอง / กู้คืน / ลบข้อมูล', openFiles, 'l-gho w-full text-sm')
    ], keepScroll, true);
    updateVisuals(amount, m.cash, bars, batchFrom);
  }
  setOpen(1);
}
addEventListener('vroomi-life-preview', e => mount(e.detail), { once: true });
