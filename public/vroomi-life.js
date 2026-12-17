// Vroomi Life · isolated local preview. No Driver mutations or network access.
function requireValue(ok, message = 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง') {
  if (!ok) throw new Error(message);
}
function shape(value, keys) {
  requireValue(value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).sort().join(' ') === keys.split(' ').sort().join(' '));
}
const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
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
function validateLedger(data) {
  requireValue(!data.entries.length && !data.bills.length);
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
  let store, state;
  function warn(error) {
    notice.className = 'life-warning';
    notice.textContent = error.name === 'Error' ? error.message : 'ทำรายการไม่ได้ กรุณาตรวจไฟล์หรือพื้นที่จัดเก็บ';
  }
  function switchBook(open) {
    document.body.classList.toggle('life-open', open);
    home.setAttribute('aria-pressed', String(!open));
    personal.setAttribute('aria-pressed', String(open));
    panel.replaceChildren();
    notice.replaceChildren();
    notice.className = '';
    if (open) {
      try {
        store = lifeStore(driver);
        state = store.read();
        render();
      } catch (error) { warn(error); }
    }
  }
  window.addEventListener('storage', event => {
    if (!driver.active() || event.key === store?.key || event.key === null) switchBook(false);
  });
  function render() {
    panel.replaceChildren(el('h1', 'ชีวิตส่วนตัว'));
    panel.append(el('p', 'ข้อมูลชีวิตส่วนตัวเก็บอยู่ในอุปกรณ์นี้ ยังไม่ได้ซิงก์ข้ามเครื่อง', 'life-muted'));
  }
  switchBook(false);
}
if (typeof window !== 'undefined' && location.hostname === '127.0.0.1') {
  window.addEventListener('vroomi-life-preview', event => mount(event.detail), { once:true });
}
