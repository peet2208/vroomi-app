// Vroomi Life V3.2 — Pure Local Thai Voice Parser, Custom Presets & Free Monthly Quota helpers
// Zero DOM / Zero Network / Zero mutations to public/vroomi-life.js
import { categories } from '../public/vroomi-life.js';

const [CAT_HOME, CAT_FAMILY, CAT_UTIL, CAT_CREDIT, CAT_LIFE, CAT_OTHER] = categories;
export const EXPENSE_CATEGORIES = categories.filter(c => c !== CAT_CREDIT);
export const VOICE_FREE_LIMIT = 5;
export const PRESET_ICON_IDS = ['food', 'coffee', 'home', 'card', 'saving', 'other', 'bolt', 'bag', 'heart', 'bus'];

export const DEFAULT_PRESETS = [
  { id: 'food', label: 'อาหาร', icon: 'food', kind: 'expense', category: CAT_FAMILY },
  { id: 'coffee', label: 'กาแฟ/น้ำ', icon: 'coffee', kind: 'expense', category: CAT_FAMILY },
  { id: 'home', label: 'ของใช้บ้าน', icon: 'home', kind: 'expense', category: CAT_FAMILY },
  { id: 'card', label: 'บัตร/ผ่อน', icon: 'card', kind: 'card', category: '' },
  { id: 'saving', label: 'ออมเงิน', icon: 'saving', kind: 'deposit', category: '' },
  { id: 'other', label: 'อื่นๆ', icon: 'other', kind: 'expense', category: CAT_OTHER, custom: true }
];

export const QUICK_AMOUNTS_EXPENSE = [40, 50, 80, 150];
export const QUICK_AMOUNTS_SAVING = [100, 500, 1000, 2000];

export function quickAmountsFor(kind) {
  return kind === 'deposit' ? QUICK_AMOUNTS_SAVING : QUICK_AMOUNTS_EXPENSE;
}

export function presetsKey(scope) {
  return 'vroomi_life_presets_v1:' + scope;
}

export function voiceQuotaKey(scope) {
  return 'vroomi_life_voice_v1:' + scope;
}

function firstGrapheme(str) {
  const clean = String(str ?? '').replace(/[<>]/g, '').trim();
  if (!clean) return '';
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter('th', { granularity: 'grapheme' });
    for (const part of seg.segment(clean)) return part.segment;
  }
  return Array.from(clean).slice(0, 2).join('');
}

export function sanitizeIcon(val, fallback) {
  const s = String(val ?? '').trim();
  if (PRESET_ICON_IDS.includes(s)) return s;
  const g = firstGrapheme(s);
  return g || fallback;
}

export function sanitizePreset(raw, idx) {
  const def = DEFAULT_PRESETS[idx] || DEFAULT_PRESETS[0];
  if (!raw || typeof raw !== 'object') return { ...def };
  const label = String(raw.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || def.label;
  const kind = ['expense', 'card', 'deposit'].includes(raw.kind) ? raw.kind : def.kind;
  const category = kind === 'expense'
    ? (EXPENSE_CATEGORIES.includes(raw.category) ? raw.category : (def.kind === 'expense' ? def.category : CAT_FAMILY))
    : '';
  const icon = sanitizeIcon(raw.icon, def.icon);
  const out = { id: def.id, label, icon, kind, category };
  if (def.custom) out.custom = true;
  return out;
}

export function sanitizePresets(raw) {
  if (!Array.isArray(raw) || raw.length !== DEFAULT_PRESETS.length) {
    return DEFAULT_PRESETS.map(p => ({ ...p }));
  }
  return DEFAULT_PRESETS.map((_, i) => sanitizePreset(raw[i], i));
}

export function loadPresets(scope, storage = localStorage) {
  try {
    const raw = storage.getItem(presetsKey(scope));
    if (!raw) return DEFAULT_PRESETS.map(p => ({ ...p }));
    return sanitizePresets(JSON.parse(raw));
  } catch {
    return DEFAULT_PRESETS.map(p => ({ ...p }));
  }
}

export function savePresets(scope, list, storage = localStorage) {
  const presets = sanitizePresets(list);
  try {
    storage.setItem(presetsKey(scope), JSON.stringify(presets));
    return { ok: true, presets };
  } catch {
    return { ok: false, presets, error: 'บันทึกปุ่มลัดไม่ได้ กรุณาตรวจพื้นที่จัดเก็บเบราว์เซอร์' };
  }
}

export function resetPresets(scope, storage = localStorage) {
  try { storage.removeItem(presetsKey(scope)); } catch { /* optional */ }
  return DEFAULT_PRESETS.map(p => ({ ...p }));
}

export function readVoiceQuota(scope, month, storage = localStorage) {
  const m = String(month || '');
  try {
    const raw = storage.getItem(voiceQuotaKey(scope));
    if (!raw) return { month: m, used: 0, limit: VOICE_FREE_LIMIT, remaining: VOICE_FREE_LIMIT };
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.month !== m || !Number.isSafeInteger(parsed.count) || parsed.count < 0) {
      return { month: m, used: 0, limit: VOICE_FREE_LIMIT, remaining: VOICE_FREE_LIMIT };
    }
    const used = Math.min(VOICE_FREE_LIMIT, parsed.count);
    return { month: m, used, limit: VOICE_FREE_LIMIT, remaining: Math.max(0, VOICE_FREE_LIMIT - used) };
  } catch {
    return { month: m, used: 0, limit: VOICE_FREE_LIMIT, remaining: VOICE_FREE_LIMIT };
  }
}

export function consumeVoiceQuota(scope, month, storage = localStorage) {
  const cur = readVoiceQuota(scope, month, storage);
  const used = Math.min(VOICE_FREE_LIMIT, cur.used + 1);
  try {
    storage.setItem(voiceQuotaKey(scope), JSON.stringify({ month: cur.month, count: used }));
  } catch { /* degrade gracefully if storage full */ }
  return { month: cur.month, used, limit: VOICE_FREE_LIMIT, remaining: Math.max(0, VOICE_FREE_LIMIT - used) };
}

// --- Local Thai Number & Amount Parser ---

const THAI_DIGITS = { '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4', '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9' };
const THAI_UNITS = { 'ศูนย์': 0, 'หนึ่ง': 1, 'เอ็ด': 1, 'สอง': 2, 'ยี่': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9 };
const THAI_MULTS = { 'สิบ': 10, 'ร้อย': 100, 'พัน': 1000, 'หมื่น': 10000, 'แสน': 100000, 'ล้าน': 1000000 };

function normalizeDigits(str) {
  return String(str ?? '').replace(/[๐-๙]/g, ch => THAI_DIGITS[ch] || ch);
}

function parseThaiDecimalDigits(raw) {
  const s = normalizeDigits(raw).replace(/\s+/g, '');
  if (!s) return null;
  if (/^\d+$/.test(s)) return s;
  const tokens = s.match(/(ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|\d)/g);
  if (!tokens || tokens.join('') !== s) return null;
  let out = '';
  for (const t of tokens) out += /^\d$/.test(t) ? t : String(THAI_UNITS[t]);
  return out;
}

export function parseThaiAmount(raw) {
  if (raw === null || raw === undefined) return null;
  let s = normalizeDigits(raw).replace(/,/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  s = s.replace(/\s*ถ้วน$/g, '').trim();

  // "X บาท Y สตางค์" or "X บาท Y" (spoken satang, e.g. "ห้าสิบบาทห้าสิบสตางค์")
  const bs = s.match(/^(.+?)\s*(?:บาท|บ\.)\s*(.+?)\s*(?:สตางค์|สต\.?)$/);
  if (bs) {
    const b = parseThaiAmount(bs[1]);
    const st = parseThaiAmount(bs[2]);
    if (b !== null && st !== null && Number.isInteger(b) && st >= 0 && st < 100) {
      return Math.round(b * 100 + st) / 100;
    }
    return null;
  }

  // "X บาทครึ่ง" -> X + 0.5
  const bh = s.match(/^(.+?)\s*(?:บาท|บ\.)\s*ครึ่ง$/);
  if (bh) {
    const b = parseThaiAmount(bh[1]);
    return b !== null ? Math.round((b + 0.5) * 100) / 100 : null;
  }

  s = s.replace(/\s*(?:บาท|บ\.)$/g, '').trim();
  if (!s) return null;

  // "X จุด Y" spoken decimal (e.g. "ร้อยยี่สิบจุดห้า", "45 จุด 25")
  const dot = s.match(/^(.+?)\s*จุด\s*(.+)$/);
  if (dot) {
    const whole = parseThaiAmount(dot[1]);
    const frac = parseThaiDecimalDigits(dot[2]);
    if (whole !== null && Number.isInteger(whole) && frac !== null) {
      const val = Number(String(whole) + '.' + frac);
      return Number.isFinite(val) ? Math.round(val * 100) / 100 : null;
    }
    return null;
  }

  // Plain Arabic number
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  // Arabic + "ครึ่ง" (e.g. "50 ครึ่ง" -> 50.5)
  const nh = s.match(/^(\d+(?:\.\d+)?)\s*ครึ่ง$/);
  if (nh) {
    const n = Number(nh[1]) + 0.5;
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  // Thai words (optionally mixed with Arabic + optional trailing "ครึ่ง")
  let hasHalf = false;
  if (s.endsWith('ครึ่ง') && s.length > 'ครึ่ง'.length) {
    hasHalf = true;
    s = s.slice(0, -'ครึ่ง'.length).trim();
  }

  const tokens = s.match(/(ล้าน|แสน|หมื่น|พัน|ร้อย|สิบ|ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|\d+(?:\.\d+)?)/g);
  if (!tokens || tokens.join('') !== s.replace(/\s+/g, '')) return null;

  let total = 0;
  let cur = null;
  let lastMult = Infinity;
  let endedOnMult = false;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\d+(?:\.\d+)?$/.test(t)) {
      if (cur !== null) return null;
      cur = Number(t);
      endedOnMult = false;
      continue;
    }
    if (Object.hasOwn(THAI_UNITS, t)) {
      const v = THAI_UNITS[t];
      const isLast = i === tokens.length - 1;
      if (cur === null && isLast && t === 'ยี่' && lastMult === 100) {
        // "ร้อยยี่" = 120
        total += 20;
      } else if (cur === null && isLast && t !== 'เอ็ด' && lastMult >= 1000 && lastMult <= 1000000 && v >= 1 && v <= 9) {
        // "พันสอง" = 1200, "สองพันห้า" = 2500, "หมื่นห้า" = 15000
        total += v * (lastMult / 10);
      } else if (cur !== null) {
        // Two consecutive unit words without multiplier -> reject ambiguous fragment
        return null;
      } else {
        cur = v;
      }
      endedOnMult = false;
      continue;
    }
    if (Object.hasOwn(THAI_MULTS, t)) {
      const m = THAI_MULTS[t];
      if (m === 1000000) {
        total = (total + (cur === null ? (total > 0 ? 0 : 1) : cur)) * m;
      } else {
        total += (cur === null ? 1 : cur) * m;
      }
      cur = null;
      lastMult = m;
      endedOnMult = true;
    }
  }
  if (cur !== null) total += cur;
  if (hasHalf) {
    // "ร้อยครึ่ง" = 150, "พันครึ่ง" = 1500; "ห้าสิบครึ่ง" = 50.5
    total += (endedOnMult && lastMult >= 100) ? (lastMult / 2) : 0.5;
  }
  return Number.isFinite(total) ? Math.round(total * 100) / 100 : null;
}

// --- Life Voice Utterance Parser ---

const THAI_WORD_NUM = '(?:ล้าน|แสน|หมื่น|พัน|ร้อย|สิบ|ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)';
const ARABIC_NUM = '\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?';
const MIXED_NUM = `(?:${ARABIC_NUM})\\s*(?:ล้าน|แสน|หมื่น|พัน|ร้อย)(?:\\s*(?:${ARABIC_NUM}|${THAI_WORD_NUM}+))*`;
const NUM_CORE = `(?:(?<![0-9.,])(?:${MIXED_NUM}|${ARABIC_NUM})(?![0-9.])|${THAI_WORD_NUM}(?:\\s*${THAI_WORD_NUM})*)(?:\\s*จุด\\s*(?:\\d+|${THAI_WORD_NUM}(?:\\s*${THAI_WORD_NUM})*))?`;
const AMOUNT_RE = new RegExp(
  `(${NUM_CORE}(?:\\s*(?:บาท|บ\\.)(?:\\s*(?:\\d{1,2}|${THAI_WORD_NUM}+)\\s*(?:สตางค์|สต\\.?)|\\s*ครึ่ง)?|\\s*ครึ่ง)?(?:\\s*ถ้วน)?)`,
  'g'
);

const CONTEXT_PATTERNS = [
  /\b\d{1,2}:\d{2}(?:\s*น\.?)?/g,
  /วันที่\s*\d{1,2}/g,
  /(?:\d{1,2}|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ)\s*(?:ทุ่ม|โมง(?:เช้า|เย็น)?|นาฬิกา)/g,
  new RegExp(`(?:\\d+|${THAI_WORD_NUM}+)\\s*(?:แก้ว|จาน|ชาม|กล่อง|ถุง|ขวด|ชิ้น|อัน|ใบ|ลูก|ตัว|เล่ม|แพ็ค|แพ็ก|ลัง|ห่อ|ซอง|คู่|ครั้ง|รอบ|คน|วัน|เดือน|ปี|กิโลกรัม|กิโล|กก\\.?|ลิตร|กม\\.?|ชั่วโมง|ชม\\.?|นาที)(?![ก-๙])`, 'g')
];

const MASK_PATTERNS = [
  /7\s*[-/]\s*11/g,
  /(?:หมู)?สามชั้น|สองแถว|สามล้อ|สิบล้อ|สี่แยก|ห้าแยก|ห้าง|พันธุ์|ยี่ห้อ/g,
  ...CONTEXT_PATTERNS
];

const SAVING_RE = /(?:ออมเงิน|เก็บออม|ฝากออม|หยอดกระปุก|เข้ากระปุก|เก็บเงิน|ฝากประจำ|ออม)/;
const CARD_RE = /(?:รูดบัตร|บัตรเครดิต|^บัตร$|ผ่อนของ|ผ่อนชำระ|ผ่อนสินค้า|ผ่อนมือถือ|ผ่อน)/;
const CAT_RULES = [
  [CAT_HOME, /(?:ค่าเช่า|ค่าห้อง|เช่าห้อง|ค่าหอ|หอพัก|คอนโด|ค่าบ้าน|ส่วนกลาง|ที่พัก|ซ่อมบ้าน)/],
  [CAT_UTIL, /(?:ค่าไฟ|ค่าน้ำ|ค่าเน็ต|ค่าอินเทอร์เน็ต|อินเทอร์เน็ต|ไวไฟ|wifi|ค่าโทร|เติมเน็ต|เติมเงินมือถือ|รายเดือนมือถือ)/i],
  [CAT_LIFE, /(?:ดูหนัง|ตั๋วหนัง|คอนเสิร์ต|เที่ยว|โรงแรม|เสื้อผ้า|รองเท้า|กระเป๋า|ทำผม|ตัดผม|เสริมสวย|สปา|นวด|เกม|สตรีม|netflix|spotify|ฟิตเนส|ของขวัญ|สังสรรค์|ปาร์ตี้|เบียร์|เหล้า)/i],
  [CAT_FAMILY, /(?:ข้าว|อาหาร|กิน|ก๋วยเตี๋ยว|ส้มตำ|ไก่ทอด|หมูกระทะ|หมูสามชั้น|ชาบู|บุฟเฟ่ต์|กาแฟ|ชาเย็น|ชานม|น้ำดื่ม|น้ำแข็ง|น้ำปั่น|ขนม|เบเกอรี่|ผลไม้|ตลาด|กับข้าว|เซเว่น|7\s*[-/]\s*11|ของใช้|สบู่|ยาสีฟัน|ผงซักฟอก|ทิชชู่|น้ำยา|ซักผ้า|ลูก|ครอบครัว|แม่|พ่อ|ยา|หาหมอ|คลินิก)/i]
];

function classifyKindAndCategory(text) {
  if (SAVING_RE.test(text) && !/ถอน/.test(text)) {
    return { kind: 'deposit', category: '' };
  }
  if (CARD_RE.test(text)) {
    return { kind: 'card', category: '' };
  }
  for (const [cat, re] of CAT_RULES) {
    if (re.test(text)) return { kind: 'expense', category: cat };
  }
  return { kind: 'expense', category: CAT_OTHER };
}

function cleanName(raw, kind) {
  let s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  // Remove leading action/filler phrases repeatedly (keep "ค่า..." intact for natural Thai names)
  const lead = /^(?:ช่วย|ขอ(?!ง)|จด|บันทึก|ลงบัญชี|แวะซื้อ|แวะกิน|แวะ|ซื้อ|จ่าย|เสีย|หมดไปกับ|หมดไป|หมด|กิน|เติม|รูดบัตรซื้อ|รูดบัตรจ่าย|รูดบัตร|วันนี้|เมื่อกี้|เมื่อเช้า|เมื่อเย็น)\s*/;
  let prev = '';
  while (s && s !== prev) {
    prev = s;
    s = s.replace(lead, '').trim();
  }
  // Remove trailing price connectors
  s = s.replace(/\s*(?:ราคา|เป็นเงิน|ทั้งหมด|รวม|ประมาณ|อยู่ที่|อยู่|ไป|มา|บาท|บ\.|ถ้วน|สตางค์)$/g, '').trim();
  s = s.replace(/^[,.\-–—:]+|[,.\-–—:]+$/g, '').trim();
  if (!s) {
    if (kind === 'deposit') return 'ออมเงิน';
    if (kind === 'card') return 'บัตรเครดิต/ผ่อนของ';
    return 'รายจ่าย';
  }
  return s.slice(0, 80);
}

export function formatAmountInput(baht) {
  const st = Math.round(baht * 100);
  return st % 100 === 0 ? String(st / 100) : (st / 100).toFixed(2);
}

function normalizeTranscript(text) {
  return normalizeDigits(text).replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
}

function amountCandidates(transcript) {
  // Mask non-currency numeric phrases (shop names like 7-11, timestamps, quantities)
  let masked = transcript;
  for (const re of MASK_PATTERNS) {
    masked = masked.replace(re, m => '#'.repeat(m.length));
  }

  const candidates = [];
  AMOUNT_RE.lastIndex = 0;
  let match;
  while ((match = AMOUNT_RE.exec(masked)) !== null) {
    const rawSpan = match[1].trim();
    if (!rawSpan) continue;
    const val = parseThaiAmount(rawSpan);
    if (val === null || val <= 0) continue;
    const satangVal = Math.round(val * 100);
    if (!Number.isSafeInteger(satangVal) || satangVal <= 0 || satangVal > 99999999999) continue;
    const hasCurrency = /(?:บาท|บ\.?|สตางค์|ถ้วน)/.test(rawSpan);
    candidates.push({
      raw: rawSpan,
      index: match.index + match[1].indexOf(rawSpan),
      length: rawSpan.length,
      baht: val,
      satang: satangVal,
      hasCurrency
    });
  }

  return candidates;
}

export function parseLifeVoice(text) {
  const transcript = normalizeTranscript(text);
  if (!transcript) {
    return { ok: false, transcript: '', reason: 'empty' };
  }

  const candidates = amountCandidates(transcript);
  const { kind, category } = classifyKindAndCategory(transcript);

  if (!candidates.length) {
    return {
      ok: false,
      transcript,
      kind,
      category,
      name: cleanName(transcript, kind),
      reason: 'no_amount'
    };
  }

  // Prefer the last candidate explicitly marked with currency; otherwise the last candidate overall.
  const currencyHits = candidates.filter(c => c.hasCurrency);
  const picked = currencyHits.length ? currencyHits[currencyHits.length - 1] : candidates[candidates.length - 1];

  const nameRaw = transcript.slice(0, picked.index) + ' ' + transcript.slice(picked.index + picked.length);
  const name = cleanName(nameRaw, kind);

  return {
    ok: true,
    transcript,
    kind,
    category,
    name,
    baht: picked.baht,
    satang: picked.satang,
    amountText: formatAmountInput(picked.baht)
  };
}

// UI labels are independent of the ledger's closed category list.
export const SUB_CATEGORIES = ['ค่ากินอยู่', 'รถ/เดินทาง', 'ช้อปปิ้ง', 'บิล/ค่าบ้าน', 'ครอบครัว/สุขภาพ', 'อื่นๆ'];
const [FOOD, TRAVEL, SHOP, BILLS, FAMILY, OTHER] = SUB_CATEGORIES;
const words = [
  [TRAVEL, 'น้ำมัน เติมน้ำมัน แก๊ส ชาร์จไฟ ชาร์จรถ ทางด่วน ทางพิเศษ โทลล์เวย์ ที่จอดรถ จอดรถ ล้างรถ ปะยาง ซ่อมรถ น้ำมันเครื่อง เปลี่ยนน้ำมันเครื่อง พรบ พ.ร.บ ประกันรถ ภาษีรถ ยางรถ เปลี่ยนยาง แบตเตอรี่ รถไฟฟ้า รถไฟ รถเมล์ รถตู้ แท็กซี่ วินมอเตอร์ไซค์ ค่าโดยสาร ค่ารถ ค่าเดินทาง bts mrt lpg ev'],
  [BILLS, 'ค่าไฟ ค่าน้ำ ค่าเน็ต ค่าห้อง ค่าเช่า ค่าเช่าห้อง ค่างวด ผ่อน บิล ค่าหอ หอพัก ค่าบ้าน ค่าส่วนกลาง อินเทอร์เน็ต อินเตอร์เน็ต ค่าโทร ค่าโทรศัพท์ เติมเน็ต ไวไฟ wifi คอนโด ค่าขยะ'],
  [FAMILY, 'ให้แม่ ให้พ่อ ลูก ที่บ้าน ค่ายา ร้านยา ยา หาหมอ รพ โรงพยาบาล คลินิก หมอฟัน ทำฟัน ตรวจสุขภาพ ประกันชีวิต ประกันสุขภาพ ค่าเทอม โรงเรียน ครอบครัว ส่งให้บ้าน พ่อ แม่ วิตามิน'],
  [FOOD, 'ข้าว ก๋วยเตี๋ยว ไก่ทอด kfc กาแฟ ชา ชานม ชาเย็น ขนม น้ำดื่ม เซเว่น 7-11 หมูกระทะ ส้มตำ มื้อเย็น มื้อเช้า มื้อกลางวัน อาหาร กินข้าว กะเพรา ตามสั่ง หมูสามชั้น น้ำแข็ง น้ำปั่น นมสด สุกี้ ชาบู บุฟเฟ่ต์ ผลไม้ เบเกอรี่ ก๋วยจั๊บ บะหมี่ กาแฟสด โกโก้ มื้อเที่ยง แซนด์วิช ลูกชิ้น'],
  [SHOP, 'ซื้อ เบาะ เบาะรองนั่ง เสื้อ เสื้อผ้า รองเท้า ของใช้ ช้อปปี้ ช้อปปิ้ง ชอปปิง shopee ลาซาด้า lazada อุปกรณ์ ห้าง กระเป๋า กางเกง เครื่องสำอาง สบู่ ยาสีฟัน ทิชชู่ น้ำยา ผงซักฟอก เคสมือถือ หูฟัง ของขวัญ พัสดุ']
].flatMap(([group, list]) => list.split(' ').map(word => [word, group]))
  .sort(([a], [b]) => b.length - a.length);

function dictionary(text) {
  if (!text) return '';
  const s = normalizeTranscript(text).toLowerCase().replace(/7\s*[-/]\s*11/g, '7-11');
  for (const [word, group] of words) {
    // Generic verbs and short words must not outrank the purchase itself.
    if (word === 'ซื้อ') continue;
    if (word === 'ยา' && !/(?:^|\s)ยา(?!ง|สี)/.test(s)) continue;
    if (word === 'ชา' && /ชาร์จ/.test(s)) continue;
    if (word === 'ev' && !/\bev\b/.test(s)) continue;
    if (s.includes(word)) return group;
  }
  return s.includes('ซื้อ') ? SHOP : '';
}

function fallbackGroup(category) {
  if ([CAT_HOME, CAT_UTIL, CAT_CREDIT, 'บ้านและที่พัก'].includes(category)) return BILLS;
  if (['ครอบครัว', 'สุขภาพ'].includes(category)) return FAMILY;
  if ([CAT_FAMILY, 'อาหารและเครื่องดื่ม'].includes(category)) return FOOD;
  if (category === 'ซื้อของ / ใช้จ่ายทั่วไป') return SHOP;
  return OTHER;
}

export function ledgerCategory(group, previous) {
  if (group === FOOD || group === FAMILY) return CAT_FAMILY;
  if (group === BILLS && [CAT_UTIL, CAT_HOME].includes(previous)) return previous;
  if (group === SHOP) return CAT_LIFE;
  return CAT_OTHER;
}

// Only new Quick-Log rows receive this prefix. Never rewrite historical notes.
export function subCategoryNote(group) {
  return SUB_CATEGORIES.includes(group) ? '[vroomi:sub=' + group + '] ' : '';
}

export function splitLifeNote(note = '') {
  const match = /^\[vroomi:sub=([^\]]+)\] /.exec(note);
  return match && SUB_CATEGORIES.includes(match[1])
    ? { group: match[1], text: note.slice(match[0].length) } : { group: '', text: note };
}

function learnedFor(title, map) {
  const key = keyword(title);
  return key && map && Object.hasOwn(map, key) ? suggestion(map[key]) : null;
}

export function classifyLifeSubCategory(tx, learnedMap) {
  if (tx.kind === 'deposit') return 'ฝากออม';
  if (tx.kind === 'card') return 'บัตร/ผ่อน';
  const { group, text } = splitLifeNote(tx.note);
  if (group) return group;
  if (tx.kind === 'payment') return BILLS;
  if (SUB_CATEGORIES.includes(tx.subCategory)) return tx.subCategory;
  const title = tx.title || tx.name || '';
  const learned = learnedFor(title, learnedMap);
  if (learned?.kind === 'expense') return learned.subCategory || fallbackGroup(learned.category);
  return dictionary(title) || dictionary(text) || fallbackGroup(tx.category);
}

export const learnedKey = scope => 'vroomi_life_cat_learn_v1:' + scope;

function keyword(title) {
  if (typeof title !== 'string' || title.length > 80 || /[<>\u0000-\u001f]/.test(title)) return '';
  let key = normalizeTranscript(title).toLowerCase();
  // Strip timestamps, dates and quantities, but retain names such as 7-11.
  for (const re of CONTEXT_PATTERNS) key = key.replace(re, ' ');
  key = key.replace(/\s+/g, ' ').trim();
  return ['__proto__', 'constructor', 'prototype', 'รายจ่าย'].includes(key) ? '' : key;
}

function suggestion(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { kind, category, subCategory } = value;
  if ((kind === 'deposit' || kind === 'card') && category === '') return { kind, category };
  if (kind !== 'expense' || !EXPENSE_CATEGORIES.includes(category)) return;
  if (subCategory === undefined) return { kind, category }; // V3.2.1 legacy preference
  if (SUB_CATEGORIES.includes(subCategory) && category === ledgerCategory(subCategory, category)) return { kind, category, subCategory };
}

export function loadLearned(scope, storage = localStorage) {
  const map = Object.create(null);
  try {
    const raw = JSON.parse(storage.getItem(learnedKey(scope)));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [title, value] of Object.entries(raw)) {
        const key = keyword(title), clean = suggestion(value);
        if (key && clean) map[key] = clean;
      }
    }
  } catch { /* Optional local preference, never block logging. */ }
  return map;
}

// Called only after the ledger write succeeds. Undo must not overwrite a
// later preference change from another tab.
export function learnCorrections(scope, corrections, storage = localStorage) {
  if (!corrections.length) return;
  const key = learnedKey(scope), map = loadLearned(scope, storage);
  const before = JSON.stringify(map);
  for (const row of corrections) {
    const word = keyword(row.title), clean = suggestion(row);
    if (word && clean) map[word] = clean;
  }
  const after = JSON.stringify(map);
  if (before === after) return;
  try {
    storage.setItem(key, after);
    return () => {
      try {
        if (storage.getItem(key) !== after) return;
        if (before === '{}') storage.removeItem(key);
        else storage.setItem(key, before);
      } catch { /* Ledger undo is independent of preferences. */ }
    };
  } catch { return false; }
}

// Amounts are baht as in parseThaiAmount. Convert to integer satang at the UI boundary.
export function parseLifeVoiceBatch(text, learnedMap = {}) {
  const transcript = normalizeTranscript(text);
  const amounts = amountCandidates(transcript);
  const rows = [];
  const priceFirst = amounts.length > 1 && !transcript.slice(0, amounts[0].index).replace(/[฿\s]/g, '');
  let start = 0;
  for (const [i, hit] of amounts.entries()) {
    const end = hit.index + hit.length;
    let label = priceFirst ? transcript.slice(end, amounts[i + 1]?.index) : transcript.slice(start, hit.index);
    if (amounts.length === 1) label += ' ' + transcript.slice(end);
    start = end;
    label = label.replace(/^[\s,;.+]+|[฿\s]+$/g, '').replace(/^(?:แล้วก็|แล้ว|และ|กับ(?!ข้าว)|อีก)\s*/, '');
    // Explicit credit purchases are memos. A paid installment is a bill.
    const inferred = /^(?:ผ่อน$|ค่าผ่อน|จ่ายค่าผ่อน)/.test(label)
      ? { kind: 'expense', category: CAT_OTHER } : classifyKindAndCategory(label);
    const title = cleanName(label, inferred.kind);
    const learned = learnedFor(title, learnedMap);
    const row = { title, amount: hit.baht, ...(learned || inferred) };
    if (row.kind === 'expense') {
      row.subCategory = classifyLifeSubCategory({ ...row, note: label }, learnedMap);
      row.category = learned?.category || ledgerCategory(row.subCategory, inferred.category);
    }
    rows.push(row);
  }
  return rows;
}
