/**
 * Vroomi Plus Phase 1 — Deterministic Thai Voice Parser & Cash Quick-Add Satang Engine
 * Zero external API calls. 100% local deterministic parsing and integer satang math.
 */

const THAI_DIGITS = { '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4', '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9' };

const THAI_UNIT_VAL = {
  'ศูนย์': 0, 'หนึ่ง': 1, 'เอ็ด': 1, 'สอง': 2, 'ยี่': 2, 'สาม': 3, 'สี่': 4,
  'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9
};

const THAI_MULT = {
  'สิบ': 10, 'ร้อย': 100, 'พัน': 1000, 'หมื่น': 10000, 'แสน': 100000
};

export function normalizeThaiDigits(str) {
  return String(str || '').replace(/[๐-๙]/g, (c) => THAI_DIGITS[c] || c);
}

/**
 * Parse Thai spoken numbers including colloquial forms:
 * - "พันสอง" -> 1200, "สองพันห้า" -> 2500, "หมื่นสอง" -> 12000
 * - "สองร้อยห้าสิบ" -> 250, "ร้อยห้า" -> 150, "ยี่สิบเอ็ด" -> 21
 * - "ห้าร้อยบาทห้าสิบสตางค์" -> 500.50
 * - "แปดครึ่ง" / "แปดชั่วโมงครึ่ง" -> 8.5
 */
export function parseThaiNumber(raw) {
  if (raw === null || raw === undefined) return null;
  let s = normalizeThaiDigits(String(raw)).replace(/,/g, '').trim();
  if (!s) return null;

  // Handle "X บาท Y สตางค์"
  const bahtSatang = s.match(/^(.+?)\s*บาท\s*(.+?)\s*สตางค์$/);
  if (bahtSatang) {
    const b = parseThaiNumber(bahtSatang[1]);
    const st = parseThaiNumber(bahtSatang[2]);
    if (b !== null && st !== null && st >= 0 && st < 100) {
      return Math.round(b * 100 + st) / 100;
    }
  }

  s = s.replace(/\s*บาท\s*$/g, '').trim();

  // Handle direct numeric with optional "ครึ่ง"
  const numHalf = s.match(/^(\d+(?:\.\d+)?)\s*ครึ่ง$/);
  if (numHalf) return Number(numHalf[1]) + 0.5;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  // Handle spoken Thai number with optional trailing "ครึ่ง"
  let addHalf = false;
  if (s.endsWith('ครึ่ง') && s.length > 'ครึ่ง'.length) {
    addHalf = true;
    s = s.slice(0, -'ครึ่ง'.length).trim();
  }

  // Tokenize Thai number words
  const tokenRe = /(แสน|หมื่น|พัน|ร้อย|สิบ|ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|\d+(?:\.\d+)?)/g;
  const tokens = s.match(tokenRe);
  if (!tokens || tokens.join('') !== s.replace(/\s+/g, '')) return null;

  let total = 0;
  let current = null;
  let lastMult = Infinity;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\d+(?:\.\d+)?$/.test(t)) {
      current = Number(t);
      continue;
    }
    if (Object.hasOwn(THAI_UNIT_VAL, t)) {
      const val = THAI_UNIT_VAL[t];
      // Colloquial shorthand after multiplier: e.g. "พันสอง" -> 1000 + 200, "ร้อยห้า" -> 100 + 50
      if (current === null && i === tokens.length - 1 && lastMult >= 100 && lastMult <= 100000 && val >= 1 && val <= 9) {
        total += val * (lastMult / 10);
      } else {
        current = val;
      }
      continue;
    }
    if (Object.hasOwn(THAI_MULT, t)) {
      const mult = THAI_MULT[t];
      const factor = current === null ? 1 : current;
      total += factor * mult;
      current = null;
      lastMult = mult;
    }
  }
  if (current !== null) total += current;
  if (addHalf) total += 0.5;
  return Number.isFinite(total) ? total : null;
}

// Prevent numeric backtracking (e.g. "200 กม" can never match "20" as a standalone number)
const NUM_WORD_PAT = '(?:(?<![0-9๐-๙.,])\\d+(?:,\\d{3})*(?:\\.\\d+)?(?![0-9.])|(?<![0-9๐-๙.,])[๐-๙]+(?:,[๐-๙]{3})*(?:\\.[๐-๙]+)?(?![๐-๙.])|(?:แสน|หมื่น|พัน|ร้อย|สิบ|ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|\\s)+)(?:\\s*บาท(?:\\s*(?:\\d+|[๐-๙]+|(?:สิบ|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)+)\\s*สตางค์)?)?(?:\\s*ครึ่ง)?';

const INCOME_PLATFORMS = [
  { name: 'Grab', pattern: '(?:แกร็บ|แกร๊บ|แกรบ|แกรป|แก๊บ|แก๊ป|grab)' },
  { name: 'Bolt', pattern: '(?:โบลท์|โบลต์|โบลท|โบล|โบ๊ท|โบ๊ต|โบท|โป๊ต|โป๊|bolt)' },
  { name: 'LINE MAN', pattern: '(?:ไลน์แมน|ลายแมน|ไลแมน|line\\s*man)' },
  { name: 'InDrive', pattern: '(?:อินไดรฟ์|อินไดร์ฟ|อินไดรฟ|อินไดร|อินไดฟ|in\\s*drive)' },
  { name: 'ShopeeFood', pattern: '(?:ช้อปปี้|ชอปปี้|shopee\\s*food)' },
  { name: 'Lalamove', pattern: '(?:ลาล่ามูฟ|ลาลามูฟ|lalamove)' },
  { name: 'Taxi', pattern: '(?:แท็กซี่|แทกซี่|taxi)' }
];

// Tightened General Income triggers (no bare "ขับรถ" or bare "ทั้งหมด")
const GENERAL_INCOME_PAT = '(?:ขับรถได้เงิน|วิ่งรถได้เงิน|ขับรถได้|วิ่งรถได้|วิ่งได้|ได้เงินมา|ได้เงิน|รายได้รวม|รายรับรวม|รายได้|รายรับ|ยอดวันนี้|วันนี้ได้|รวมได้|ได้ทั้งหมด|ยอดรวม|เก็บได้|รับมา|ได้มา)';
const TOTAL_INCOME_HINT_RE = /(?:รายรับรวม|รายได้รวม|รวมทั้งหมด|ยอดรวม|ได้ทั้งหมด)/;
const INCLUSIVE_PLATFORM_PREFIX_RE = /(?:ในนี้|ในนั้น|แบ่งเป็น|โดยเป็น|ซึ่งเป็น|รวมถึง)\s*$/;
const PLATFORM_EXPENSE_CONTEXT_RE = /(?:จ่ายค่า|เสียค่า|ค่าเช่า|ค่าคอม|หักค่า|เติมเครดิต|เติมกระเป๋า)[^\u0000]{0,20}$/;

const ENERGY_PAT = '(?:มี)?(?:เติมน้ำมัน|ค่าน้ำมัน|น้ำมัน|เติมแก๊ส|ค่าแก๊ส|แก๊ส|lpg|ค่าชาร์จ(?:ไฟ|อีวี|\\s*ev)?|ชาร์จ(?:ไฟ|อีวี|\\s*ev)|ค่าไฟ\\s*ev|ค่าไฟรถ)';

// Generic Expense triggers: NO standalone "มี"! Only explicit expense verbs/prefixes or "มี" + clear expense noun
const EXPENSE_STRONG_TRIGGER_RE = /(?:มีค่า|จ่ายค่า|เสียค่า|หมดค่า|หมดไปกับ|หมดไป|แวะซื้อ|ค่า|ซื้อ|จ่าย|กิน|เสีย)/;
const EXPENSE_MEE_NOUN_RE = /มี\s*(?:ข้าว|กาแฟ|น้ำ|อาหาร|ขนม|ทางด่วน|จอดรถ|ที่จอดรถ|ล้างรถ|ซ่อมรถ|เปลี่ยนยาง)/;
const EXPENSE_SEMANTIC_EXCLUSION_RE = /(?:ได้เงิน|รายรับ|รายได้|รับมา|ได้มา|ได้อีก|แกร็บ|แกร๊บ|แกรบ|แกรป|แก๊บ|แก๊ป|grab|โบลท์|โบลต์|โบลท|โบล|โบ๊ท|โบ๊ต|โบท|โป๊ต|โป๊|bolt|ไลน์แมน|ลายแมน|ไลแมน|line\s*man|อินไดรฟ์|อินไดร์ฟ|อินไดรฟ|อินไดร|อินไดฟ|in\s*drive)/i;

const NON_CURRENCY_UNIT_LOOKAHEAD = '(?!\\s*(?:กิโลเมตร|กิโล|กม\\.?|โล|ชั่วโมง|ชม\\.?|นาที|ลิตร|หน่วย|kwh))';
const SENTINEL = '\u0000';

export function dedupeTranscriptChunks(prevFinal, nextChunk) {
  const prev = String(prevFinal || '').trim();
  const next = String(nextChunk || '').trim();
  if (!next) return prev;
  if (!prev) return next;
  if (prev === next || prev.endsWith(next)) return prev;
  if (next.startsWith(prev)) return next;
  return `${prev} ${next}`.replace(/\s+/g, ' ').trim();
}

function cleanExpenseLabel(rawSeg) {
  let s = String(rawSeg || '').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:และ|กับ|แล้วก็|ส่วน|อีก|ด้วย|วันนี้)\s*/g, '').trim();
  s = s.replace(/^มี(?=\S)/, '').trim();
  s = s.replace(/\s*(?:ไป|มา|ประมาณ|รวม|อยู่ที่|อยู่|เป็นเงิน|ทั้งหมด|ราคา)$/g, '').trim();
  return s;
}

export function parseThaiVoiceCommand(transcript) {
  const raw = normalizeThaiDigits(String(transcript || '')).replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
  const result = {
    transcript: raw,
    incomeItems: [],
    generalIncomeSatang: 0,
    platformIncomeSatang: 0,
    totalIncomeSatang: 0,
    cashItems: [],
    totalCashSatang: 0,
    platforms: [],
    effOverride: null, effUnit: null, tipSatang: 0, campaignSatang: 0, includedExtrasSatang: 0,
    km: null,
    hours: null,
    mins: null,
    expenses: [],
    totalExpensesSatang: 0,
    energy: null,
    energyItems: [],
    manualReviewItems: [],
    ambiguous: false,
    warnings: []
  };
  if (!raw) {
    result.ambiguous = true;
    result.warnings.push('ไม่พบข้อความเสียง กรุณาลองพูดใหม่หรือกรอกเอง');
    return result;
  }

  let matchedAny = false;
  let remaining = raw;
  const consume = (str, idx, len) => str.slice(0, idx) + SENTINEL.repeat(len) + str.slice(idx + len);
  const addPlatform = (p) => { if (p && !result.platforms.includes(p)) result.platforms.push(p); };
  const pushWarn = (w) => { if (w && !result.warnings.includes(w)) result.warnings.push(w); };
  const hasTotalIncomeHint = TOTAL_INCOME_HINT_RE.test(raw);

  // Consume rates and extras before distance, energy, expenses and app income.
  const rateRe = /(?:(กินน้ำมัน|กินไฟ)\s*)?(\d+(?:\.\d+)?)\s*(?:กิโลเมตร|กิโล|กม\.?|โล)\s*(?:ต่อ|\/)?\s*(ลิตร|หน่วย|kwh\b|กิโลวัตต์(?:ชั่วโมง)?)/gi;
  for (const m of remaining.matchAll(rateRe)) {
    const rate = Number(m[2]);
    const unit = m[3] === 'ลิตร' ? 'ลิตร' : 'หน่วย';
    const consistent = !m[1] || (m[1] === 'กินไฟ') === (unit === 'หน่วย');
    if (consistent && rate >= 0.5 && Number.isFinite(rate)) {
      result.effOverride = Math.round(rate * 10) / 10;
      result.effUnit = unit;
      matchedAny = true;
    }
    remaining = consume(remaining, m.index, m[0].length);
  }
  // Match whole English labels. Bare in/อิน must immediately precede a numeric amount.
  const tips = /ทิปส์|ทริป|ทิพย์|ทิ๊ป|ทิป|ติ๊บ|ติ๊ป|ติบ|ติป|ทิบ|\btips?\b/;
  const campaigns = /[แเ]คมเป[ญน]|\bcampaigns?\b|อินเซ[น็้]+(?:ทีฟ|ทิฟ|ตีฟ)|\bincentives?\b|โบนัส|โบนัต|\bbonus(?:es)?\b/;
  const shortIn = /(?<![ก-๙a-z])(?:อิน(?!ไดร|ไดฟ)|\bin\b(?!\s*drive))(?=\s*\d)/;
  const extraRe = new RegExp(`(?:(?<tip>${tips.source})|${campaigns.source}|${shortIn.source})\\s*(?:ได้|อีก|เพิ่ม)?\\s*(?<amount>${NUM_WORD_PAT})${NON_CURRENCY_UNIT_LOOKAHEAD}`, 'gi');
  let includedUntil = -1;
  for (const m of remaining.matchAll(extraRe)) {
    const v = parseThaiNumber(m.groups.amount);
    const prefix = remaining.slice(0, m.index).trimEnd();
    if (v > 0 && v <= 500000 && !/(?:ให้|จ่าย|เสีย)\s*(?:ค่า\s*)?$/.test(prefix)) {
      const st = Math.round(v * 100);
      if (m.groups.tip) result.tipSatang += st;
      else result.campaignSatang += st;
      const continuesGroup = includedUntil >= 0 && /^(?:และ|กับ|,)?$/.test(raw.slice(includedUntil, m.index).trim());
      if (continuesGroup || (/(?:รวม|ในนี้|ในนั้น|รวมถึง|แบ่งเป็น)$/.test(prefix) && !/ไม่รวม$/.test(prefix))) {
        includedUntil = m.index + m[0].length;
        result.includedExtrasSatang += st;
      }
      matchedAny = true;
      remaining = consume(remaining, m.index, m[0].length);
    }
  }


  // =========================================================================
  // PRIORITY 1: Distance & Duration (prevents numeric backtracking into money)
  // =========================================================================
  const kmRe = new RegExp(`(?:มีระยะทาง|ระยะทาง|ขับรถไป|ขับไป|วิ่งไป|วิ่ง|ไป)\\s*(?:ทั้งหมด|รวม|ประมาณ)?\\s*(${NUM_WORD_PAT})\\s*(?:กิโลเมตร|กิโล|กม\\.?|โล)`, 'i');
  const kmMatch = remaining.match(kmRe) || remaining.match(new RegExp(`(${NUM_WORD_PAT})\\s*(?:กิโลเมตร|กิโล|กม\\.?|โล)`, 'i'));
  if (kmMatch) {
    const kmVal = parseThaiNumber(kmMatch[1]);
    if (kmVal !== null && kmVal > 0 && kmVal <= 2000) {
      result.km = Math.round(kmVal * 10) / 10;
      matchedAny = true;
      remaining = consume(remaining, kmMatch.index, kmMatch[0].length);
    }
  }

  const hrRe = new RegExp(`(?:ขับรถไป|ขับไป|ทำงาน|วิ่งงาน|ขับ|เวลา)\\s*(?:ทั้งหมด|รวม|ประมาณ)?\\s*(${NUM_WORD_PAT})\\s*(?:ชั่วโมง|ชม\\.?)(\\s*ครึ่ง)?`, 'i');
  const hrMatch = remaining.match(hrRe) || remaining.match(new RegExp(`(${NUM_WORD_PAT})\\s*(?:ชั่วโมง|ชม\\.?)(\\s*ครึ่ง)?`, 'i'));
  if (hrMatch) {
    let hVal = parseThaiNumber(hrMatch[1]);
    if (hVal !== null && hVal > 0 && hVal <= 24) {
      if (hrMatch[2]) hVal += 0.5;
      result.hours = Math.floor(hVal);
      const remMins = Math.round((hVal - result.hours) * 60);
      if (remMins > 0) result.mins = remMins;
      matchedAny = true;
      remaining = consume(remaining, hrMatch.index, hrMatch[0].length);
    }
  }

  const minMatch = remaining.match(new RegExp(`(${NUM_WORD_PAT})\\s*(?:นาที)`, 'i'));
  if (minMatch) {
    const mVal = parseThaiNumber(minMatch[1]);
    if (mVal !== null && mVal >= 0 && mVal < 60) {
      result.mins = Math.round(mVal);
      matchedAny = true;
      remaining = consume(remaining, minMatch.index, minMatch[0].length);
    }
  }

  // =========================================================================
  // PRIORITY 2: Platform Income (natural Thai connectors + expense-context guard + inclusive-total guard)
  // =========================================================================
  for (const plat of INCOME_PLATFORMS) {
    const platRe = new RegExp(
      `(?:(?:มี)?\\s*(?:ขับ|วิ่ง|รับงาน|งาน)?\\s*)?${plat.pattern}(?:(?:[^0-9๐-๙\\u0000]{0,28}?(?:ได้เงินมา|ได้เงิน|ได้มา|ได้อีก|ได้|ยอด|รายรับ|รายได้|รับมา|รับ|สุทธิ|ประมาณ|อีก))\\s*(?:ประมาณ|ราวๆ?|อีก|เพิ่ม|มา|อยู่)?\\s*|\\s*)(${NUM_WORD_PAT})${NON_CURRENCY_UNIT_LOOKAHEAD}`,
      'gi'
    );
    let m;
    while ((m = platRe.exec(remaining)) !== null) {
      const val = parseThaiNumber(m[1]);
      if (val === null || val <= 0 || val > 500000) continue;

      const beforeText = remaining.slice(Math.max(0, m.index - 28), m.index);
      const satang = Math.round(val * 100);

      // Guard A: App name in explicit expense context (e.g. "จ่ายค่าเช่ารถ Grab 500") -> Manual Review
      if (PLATFORM_EXPENSE_CONTEXT_RE.test(beforeText)) {
        result.manualReviewItems.push({ text: raw.slice(Math.max(0, m.index - 20), m.index + m[0].length).trim(), amountSatang: satang });
        pushWarn('พบชื่อแอปในบริบทค่าใช้จ่ายหรือกำกวม กรุณาตรวจสอบและกรอกเอง');
        remaining = consume(remaining, m.index, m[0].length);
        continue;
      }

      // Guard B: Inclusive breakdown inside already-stated total ("รายรับรวมทั้งหมด 2,000 บาท ในนี้ Grab 300 บาท")
      const isInclusive = hasTotalIncomeHint && INCLUSIVE_PLATFORM_PREFIX_RE.test(beforeText);
      addPlatform(plat.name);
      if (isInclusive) {
        result.incomeItems.push({ platform: plat.name, amountSatang: satang, amount: satang / 100, inclusive: true });
        pushWarn(`พบยอด ${plat.name} (฿${val.toLocaleString('th-TH')}) ที่อาจรวมอยู่ในรายรับรวมแล้ว ระบบไม่บวกซ้ำ กรุณาตรวจสอบ`);
      } else {
        result.incomeItems.push({ platform: plat.name, amountSatang: satang, amount: satang / 100, inclusive: false });
        result.platformIncomeSatang += satang;
        result.totalIncomeSatang += satang;
      }
      matchedAny = true;
      remaining = consume(remaining, m.index, m[0].length);
    }
  }

  // =========================================================================
  // PRIORITY 3: General Income & Cash / Off-App
  // =========================================================================
  const cashRe = new RegExp(
    `(?:เงินสดนอกแอป|เงินสด|งานนอก|เหมา)(?:[^0-9๐-๙\\u0000]{0,20}?(?:ได้เงินมา|ได้เงิน|ได้มา|ได้อีก|ได้|รับมา|รับ|เพิ่ม|บวก|ประมาณ))?\\s*(?:ประมาณ|อีก|มา)?\\s*(${NUM_WORD_PAT})${NON_CURRENCY_UNIT_LOOKAHEAD}`,
    'gi'
  );
  let cm;
  while ((cm = cashRe.exec(remaining)) !== null) {
    const val = parseThaiNumber(cm[1]);
    if (val !== null && val > 0 && val <= 500000) {
      const satang = Math.round(val * 100);
      result.cashItems.push({ label: 'เงินสด/งานนอก', amountSatang: satang, amount: satang / 100 });
      result.totalCashSatang += satang;
      addPlatform('งานนอก');
      matchedAny = true;
      remaining = consume(remaining, cm.index, cm[0].length);
    }
  }

  const genRe = new RegExp(
    `(?:วันนี้)?\\s*${GENERAL_INCOME_PAT}\\s*(?:เงิน|ทั้งหมด|รวม|ประมาณ|อยู่|มา|อีก)?\\s*(${NUM_WORD_PAT})${NON_CURRENCY_UNIT_LOOKAHEAD}`,
    'gi'
  );
  let gm;
  while ((gm = genRe.exec(remaining)) !== null) {
    const val = parseThaiNumber(gm[1]);
    if (val !== null && val > 0 && val <= 500000) {
      const satang = Math.round(val * 100);
      result.incomeItems.unshift({ platform: null, label: 'รายรับทั่วไป', amountSatang: satang, amount: satang / 100, inclusive: false });
      result.generalIncomeSatang += satang;
      result.totalIncomeSatang += satang;
      matchedAny = true;
      remaining = consume(remaining, gm.index, gm[0].length);
    }
  }

  // =========================================================================
  // PRIORITY 4: Energy Expense (strictly isolated from Other Expenses)
  // =========================================================================
  const energyRe = new RegExp(`${ENERGY_PAT}\\s*(?:ไป|รวม|ทั้งหมด|ประมาณ)?\\s*(${NUM_WORD_PAT})${NON_CURRENCY_UNIT_LOOKAHEAD}`, 'gi');
  let enMatch;
  while ((enMatch = energyRe.exec(remaining)) !== null) {
    const val = parseThaiNumber(enMatch[1]);
    if (val !== null && val > 0 && val <= 50000) {
      const head = enMatch[0].toLowerCase();
      const family = /แก๊ส|lpg/.test(head) ? 'lpg' : (/ชาร์จ|ev|ค่าไฟ/.test(head) ? 'ev' : 'fuel');
      const satang = Math.round(val * 100);
      result.energyItems.push({ family, amountSatang: satang, amount: satang / 100 });
      if (!result.energy) result.energy = { family, amountSatang: satang, amount: satang / 100 };
      else {
        result.energy.amountSatang += satang;
        result.energy.amount = result.energy.amountSatang / 100;
      }
      matchedAny = true;
      remaining = consume(remaining, enMatch.index, enMatch[0].length);
    }
  }

  // =========================================================================
  // PRIORITY 5: Generic Expense (clause-isolated chunks, NO standalone "มี")
  // =========================================================================
  const chunks = remaining.split(/\u0000+/);
  const numFinder = new RegExp(`(${NUM_WORD_PAT})${NON_CURRENCY_UNIT_LOOKAHEAD}(?=\\s*บาท|\\s|$|มี|ค่า|ซื้อ|แวะซื้อ|จ่าย|กิน|เสีย|หมด)`, 'g');

  for (const chunk of chunks) {
    if (!chunk.trim()) continue;
    let cursor = 0;
    numFinder.lastIndex = 0;
    let nm;
    while ((nm = numFinder.exec(chunk)) !== null) {
      const val = parseThaiNumber(nm[1]);
      if (val === null || val <= 0 || val > 100000) continue;
      const rawSeg = chunk.slice(cursor, nm.index);
      cursor = nm.index + nm[0].length;

      // Semantic exclusion: never let income/app clauses fall into Generic Expense
      if (EXPENSE_SEMANTIC_EXCLUSION_RE.test(rawSeg)) {
        result.manualReviewItems.push({ text: rawSeg.trim(), amountSatang: Math.round(val * 100) });
        pushWarn('พบรายการที่มีคำเกี่ยวกับรายรับหรือชื่อแอป กรุณาตรวจสอบก่อนบันทึก');
        continue;
      }

      const hasTrigger = EXPENSE_STRONG_TRIGGER_RE.test(rawSeg) || EXPENSE_MEE_NOUN_RE.test(rawSeg);
      if (!hasTrigger) continue;

      const distinctTriggers = rawSeg.trim().split(/\s+/).filter((tok) => /^(?:มีค่า|จ่ายค่า|เสียค่า|หมดค่า|หมดไป|แวะซื้อ|ซื้อ|จ่าย|เสีย|ค่า)/.test(tok));
      if (distinctTriggers.length >= 2) {
        pushWarn('พบรายการที่ไม่ได้ระบุราคา ระบบไม่ได้เดาราคาหรือสร้างยอด 0 บาทให้ กรุณาตรวจสอบก่อนยืนยัน');
      }

      const label = cleanExpenseLabel(rawSeg);
      if (!label) continue;
      const satang = Math.round(val * 100);
      result.expenses.push({ label, amountSatang: satang, amount: satang / 100 });
      result.totalExpensesSatang += satang;
      matchedAny = true;
    }

    const tailSeg = cleanExpenseLabel(chunk.slice(cursor));
    if (tailSeg && (EXPENSE_STRONG_TRIGGER_RE.test(tailSeg) || EXPENSE_MEE_NOUN_RE.test(tailSeg)) && !EXPENSE_SEMANTIC_EXCLUSION_RE.test(tailSeg)) {
      pushWarn('พบรายการที่ไม่ได้ระบุราคา ระบบไม่ได้เดาราคาหรือสร้างยอด 0 บาทให้ กรุณาตรวจสอบก่อนยืนยัน');
    }
  }

  // =========================================================================
  // PRIORITY 6: Ambiguous / Unclassified
  // =========================================================================
  if (result.includedExtrasSatang > result.totalIncomeSatang) {
    result.ambiguous = true;
  } else {
    result.totalIncomeSatang -= result.includedExtrasSatang;
  }
  if (!matchedAny) {
    result.ambiguous = true;
    pushWarn('คำสั่งเสียงไม่ชัดเจนหรือไม่ระบุจำนวนเงิน กรุณาตรวจสอบและกรอกเอง');
  }

  return result;
}

/**
 * Cash / Off-App Quick Add Integer Satang State Manager
 * Handles add, edit, undo, double-tap guard, and manual payout edit reconciliation.
 */
export function createCashQuickAddState() {
  return {
    baseSatang: 0,
    entries: [], // { id, amountSatang, noteChunk }
    lastAppliedTotalSatang: 0,
    lastAddAt: 0,
    nextId: 1
  };
}

export function reconcileManualPayoutEdit(state, currentInputBaht) {
  const num = Number(String(currentInputBaht ?? '').replace(/,/g, '').trim());
  const currentSatang = Number.isFinite(num) && num >= 0 ? Math.round(num * 100) : 0;
  const entriesSum = state.entries.reduce((s, e) => s + e.amountSatang, 0);
  if (state.entries.length === 0) {
    state.baseSatang = currentSatang;
    state.lastAppliedTotalSatang = currentSatang;
    return currentSatang;
  }
  if (currentSatang !== state.lastAppliedTotalSatang) {
    // User manually edited inp-payout; reconcile baseSatang = max(0, current - entriesSum)
    state.baseSatang = Math.max(0, currentSatang - entriesSum);
    state.lastAppliedTotalSatang = currentSatang;
  }
  return currentSatang;
}

export function addCashQuickEntry(state, currentInputBaht, addBaht, now = Date.now()) {
  if (now - state.lastAddAt < 350) {
    return { ok: false, error: 'double_tap', totalSatang: state.lastAppliedTotalSatang };
  }
  const num = Number(String(addBaht ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(num) || num <= 0 || num > 500000) {
    return { ok: false, error: 'invalid_amount', totalSatang: state.lastAppliedTotalSatang };
  }
  const addSatang = Math.round(num * 100);
  if (addSatang <= 0) return { ok: false, error: 'invalid_amount', totalSatang: state.lastAppliedTotalSatang };

  const currentTotal = reconcileManualPayoutEdit(state, currentInputBaht);
  const labelAmt = addSatang % 100 === 0 ? String(addSatang / 100) : (addSatang / 100).toFixed(2);
  const entry = {
    id: state.nextId++,
    amountSatang: addSatang,
    noteChunk: `เงินสด/งานนอก +${labelAmt} บาท`
  };
  state.entries.push(entry);
  state.lastAddAt = now;
  const newTotalSatang = currentTotal + addSatang;
  state.lastAppliedTotalSatang = newTotalSatang;
  return { ok: true, entry, totalSatang: newTotalSatang, totalBaht: newTotalSatang / 100 };
}

export function undoCashQuickEntry(state, currentInputBaht, entryId) {
  const idx = state.entries.findIndex((e) => e.id === entryId);
  if (idx < 0) return { ok: false, error: 'not_found' };
  const currentTotal = reconcileManualPayoutEdit(state, currentInputBaht);
  const [removed] = state.entries.splice(idx, 1);
  const newTotalSatang = Math.max(0, currentTotal - removed.amountSatang);
  state.lastAppliedTotalSatang = newTotalSatang;
  return { ok: true, removed, totalSatang: newTotalSatang, totalBaht: newTotalSatang / 100 };
}

export function editCashQuickEntry(state, currentInputBaht, entryId, newBaht) {
  const entry = state.entries.find((e) => e.id === entryId);
  if (!entry) return { ok: false, error: 'not_found' };
  const num = Number(String(newBaht ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(num) || num <= 0 || num > 500000) return { ok: false, error: 'invalid_amount' };
  const nextSatang = Math.round(num * 100);
  const currentTotal = reconcileManualPayoutEdit(state, currentInputBaht);
  const delta = nextSatang - entry.amountSatang;
  entry.amountSatang = nextSatang;
  const labelAmt = nextSatang % 100 === 0 ? String(nextSatang / 100) : (nextSatang / 100).toFixed(2);
  entry.noteChunk = `เงินสด/งานนอก +${labelAmt} บาท`;
  const newTotalSatang = Math.max(0, currentTotal + delta);
  state.lastAppliedTotalSatang = newTotalSatang;
  return { ok: true, entry, totalSatang: newTotalSatang, totalBaht: newTotalSatang / 100 };
}

export function mergeCashNote(existingNote, entries) {
  const baseParts = String(existingNote || '')
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p && !/^เงินสด\/งานนอก\s*\+/.test(p));
  const cashParts = entries.map((e) => e.noteChunk);
  return [...baseParts, ...cashParts].join(' | ');
}
