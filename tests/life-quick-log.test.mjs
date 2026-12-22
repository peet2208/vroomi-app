import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRESETS, EXPENSE_CATEGORIES, VOICE_FREE_LIMIT,
  quickAmountsFor, presetsKey, voiceQuotaKey,
  sanitizePresets, loadPresets, savePresets, resetPresets,
  readVoiceQuota, consumeVoiceQuota, parseThaiAmount, parseLifeVoice,
  parseLifeVoiceBatch, loadLearned, learnCorrections, learnedKey
} from '../scripts/life-voice-parser.js';

function memStorage(initial = {}, throwOnSet = false) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (throwOnSet) throw new DOMException('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: k => map.delete(k)
  };
}

test('parseThaiAmount handles Arabic, commas, decimals, Thai digits, spoken words, and satang', () => {
  const cases = [
    ['50', 50],
    ['1,250', 1250],
    ['1,250.50', 1250.5],
    ['89.5', 89.5],
    ['๑๕๐', 150],
    ['ห้าสิบ', 50],
    ['ยี่สิบเอ็ด', 21],
    ['สิบเอ็ด', 11],
    ['ร้อยยี่สิบ', 120],
    ['ร้อยยี่', 120],
    ['ร้อยเอ็ด', 101],
    ['ร้อยห้า', 105],
    ['ร้อยห้าสิบ', 150],
    ['ร้อยครึ่ง', 150],
    ['ห้าร้อย', 500],
    ['ห้าร้อยบาทถ้วน', 500],
    ['พันสอง', 1200],
    ['พันสองร้อยห้าสิบ', 1250],
    ['สองพันห้า', 2500],
    ['หมื่นห้า', 15000],
    ['5 ร้อย', 500],
    ['2 พัน', 2000],
    ['ห้าสิบบาทห้าสิบสตางค์', 50.5],
    ['120 บาท 25 สตางค์', 120.25],
    ['ร้อยยี่สิบจุดห้า', 120.5],
    ['45 จุด 25', 45.25],
    ['50 บาทครึ่ง', 50.5],
    ['ห้าสิบครึ่ง', 50.5]
  ];
  for (const [input, expected] of cases) {
    assert.equal(parseThaiAmount(input), expected, `Failed on "${input}"`);
  }
  assert.equal(parseThaiAmount(''), null);
  assert.equal(parseThaiAmount('กาแฟ'), null);
});

test('parseLifeVoice extracts amount, kind, category, and clean Thai name without blind-guessing', () => {
  const r1 = parseLifeVoice('ซื้อกาแฟเย็น ร้อยยี่สิบ บาท');
  assert.equal(r1.ok, true);
  assert.equal(r1.kind, 'expense');
  assert.equal(r1.category, 'ค่ากินอยู่');
  assert.equal(r1.name, 'กาแฟเย็น');
  assert.equal(r1.satang, 12000);
  assert.equal(r1.amountText, '120');

  const r2 = parseLifeVoice('ออมเงิน ห้าร้อย');
  assert.equal(r2.ok, true);
  assert.equal(r2.kind, 'deposit');
  assert.equal(r2.category, '');
  assert.equal(r2.name, 'ออมเงิน');
  assert.equal(r2.satang, 50000);

  const r3 = parseLifeVoice('รูดบัตรซื้อรองเท้า สองพันห้า');
  assert.equal(r3.ok, true);
  assert.equal(r3.kind, 'card');
  assert.equal(r3.category, '');
  assert.equal(r3.name, 'รองเท้า');
  assert.equal(r3.satang, 250000);

  const r4 = parseLifeVoice('จ่ายค่าไฟ 1,250.50 บาท');
  assert.equal(r4.ok, true);
  assert.equal(r4.kind, 'expense');
  assert.equal(r4.category, 'น้ำไฟเน็ต');
  assert.equal(r4.name, 'ค่าไฟ');
  assert.equal(r4.satang, 125050);
  assert.equal(r4.amountText, '1250.50');

  const r5 = parseLifeVoice('ค่าเช่าห้อง 3,500');
  assert.equal(r5.ok, true);
  assert.equal(r5.category, 'ที่พัก');
  assert.equal(r5.satang, 350000);

  const r6 = parseLifeVoice('ดูหนัง 280 บาท');
  assert.equal(r6.ok, true);
  assert.equal(r6.category, 'วันหยุด / ไลฟ์สไตล์');
  assert.equal(r6.satang, 28000);

  // Quantity, time, shop name (7-11), and compound words must not confuse amount
  const r7 = parseLifeVoice('ซื้อข้าวผัด 2 กล่อง 120 บาท');
  assert.equal(r7.ok, true);
  assert.equal(r7.satang, 12000);
  assert.match(r7.name, /ข้าวผัด/);

  const r8 = parseLifeVoice('12:30 กาแฟ 1 แก้ว 65');
  assert.equal(r8.ok, true);
  assert.equal(r8.satang, 6500);

  const r9 = parseLifeVoice('เซเว่น 7-11 89.50 บาท');
  assert.equal(r9.ok, true);
  assert.equal(r9.category, 'ค่ากินอยู่');
  assert.equal(r9.satang, 8950);

  const r10 = parseLifeVoice('ซื้อหมูสามชั้น 85 บาท');
  assert.equal(r10.ok, true);
  assert.equal(r10.satang, 8500);

  // No amount must fail cleanly (never fabricate 0 or match compound word "สาม" in หมูสามชั้น)
  const r11 = parseLifeVoice('ซื้อหมูสามชั้น');
  assert.equal(r11.ok, false);
  assert.equal(r11.reason, 'no_amount');

  const r12 = parseLifeVoice('   ');
  assert.equal(r12.ok, false);
  assert.equal(r12.reason, 'empty');

  // Amount before item name + Thai digits
  const r13 = parseLifeVoice('๕๐ บาท กาแฟ');
  assert.equal(r13.ok, true);
  assert.equal(r13.satang, 5000);
  assert.equal(r13.name, 'กาแฟ');

  // Never maps an expense to credit category
  for (const text of ['ซื้อของ 100', 'ค่าไฟ 500', 'ดูหนัง 200', 'ค่าเช่า 3000']) {
    const res = parseLifeVoice(text);
    assert.notEqual(res.category, 'บัตรเครดิต / ผ่อนของ');
  }
});

test('custom presets sanitize, never write on read, survive corrupt JSON/quota errors, and reset cleanly', () => {
  const st = memStorage();
  const initial = loadPresets('guest', st);
  assert.equal(initial.length, 6);
  assert.equal(st.map.size, 0, 'loadPresets must not write to storage');

  assert.deepEqual(quickAmountsFor('expense'), [40, 50, 80, 150]);
  assert.deepEqual(quickAmountsFor('card'), [40, 50, 80, 150]);
  assert.deepEqual(quickAmountsFor('deposit'), [100, 500, 1000, 2000]);

  const modified = initial.map((p, i) => i === 0
    ? { ...p, label: '  <b>ข้าวเช้า</b>  '.repeat(3), icon: '🍛', kind: 'expense', category: 'บัตรเครดิต / ผ่อนของ' }
    : i === 1
      ? { ...p, label: 'ค่าน้ำไฟ', icon: 'bolt', kind: 'expense', category: 'น้ำไฟเน็ต' }
      : p);
  const res = savePresets('guest', modified, st);
  assert.equal(res.ok, true);
  assert.equal(res.presets[0].label.length, 24);
  assert.equal(res.presets[0].icon, '🍛');
  assert.ok(EXPENSE_CATEGORIES.includes(res.presets[0].category), 'invalid credit category must fall back');
  assert.equal(res.presets[1].icon, 'bolt');
  assert.equal(res.presets[1].category, 'น้ำไฟเน็ต');

  // Reload persisted
  const loaded = loadPresets('guest', st);
  assert.equal(loaded[1].label, 'ค่าน้ำไฟ');
  assert.equal(loaded[0].icon, '🍛');

  // Reset removes key
  const afterReset = resetPresets('guest', st);
  assert.equal(st.map.has(presetsKey('guest')), false);
  assert.equal(afterReset[0].label, DEFAULT_PRESETS[0].label);

  // Corrupt JSON fallback
  const badSt = memStorage({ [presetsKey('guest')]: '{broken json' });
  assert.deepEqual(loadPresets('guest', badSt).map(p => p.id), DEFAULT_PRESETS.map(p => p.id));

  // Quota exceeded handled gracefully
  const fullSt = memStorage({}, true);
  const fullRes = savePresets('guest', modified, fullSt);
  assert.equal(fullRes.ok, false);
  assert.ok(fullRes.error);

  // Invalid array length falls back cleanly
  assert.equal(sanitizePresets([{ label: 'only one' }]).length, 6);
});

test('free monthly voice quota reads cleanly, caps at 5, and resets on new Bangkok month', () => {
  const st = memStorage();
  const q0 = readVoiceQuota('legacy', '2026-12', st);
  assert.deepEqual(q0, { month: '2026-12', used: 0, limit: VOICE_FREE_LIMIT, remaining: 5 });
  assert.equal(st.map.size, 0, 'readVoiceQuota must not write to storage');

  for (let i = 1; i <= 6; i++) {
    const q = consumeVoiceQuota('legacy', '2026-12', st);
    assert.equal(q.used, Math.min(5, i));
    assert.equal(q.remaining, Math.max(0, 5 - i));
  }
  assert.equal(st.map.has(voiceQuotaKey('legacy')), true);

  // Next month resets automatically
  const nextMonth = readVoiceQuota('legacy', '2027-01', st);
  assert.deepEqual(nextMonth, { month: '2027-01', used: 0, limit: 5, remaining: 5 });

  // Corrupt JSON resets safely
  const badSt = memStorage({ [voiceQuotaKey('legacy')]: 'oops' });
  assert.equal(readVoiceQuota('legacy', '2026-12', badSt).remaining, 5);
});

test('batch splits adjacent prices and keeps four expense options separate from card and saving', () => {
  const example = [
    { title: 'ข้าวมันไก่', amount: 60, kind: 'expense', category: 'ค่ากินอยู่' },
    { title: 'กาแฟ', amount: 85, kind: 'expense', category: 'ค่ากินอยู่' },
    { title: 'ค่าที่จอดรถ', amount: 80, kind: 'expense', category: 'อื่นๆ' },
    { title: 'ออมเงิน', amount: 500, kind: 'deposit', category: '' }
  ];
  assert.deepEqual(parseLifeVoiceBatch('ข้าวมันไก่ 60 กาแฟ 85 ค่าที่จอดรถ 80 บาท ออมเงิน 500'), example);
  assert.deepEqual(parseLifeVoiceBatch('ข้าวมันไก่60กาแฟ85ค่าที่จอดรถ80บาทออมเงิน500'), example);
  assert.deepEqual(parseLifeVoiceBatch('ซื้อกาแฟ ๘๕ แล้วก็ ออมเงิน ห้าร้อย'), [example[1], example[3]]);
  assert.deepEqual(parseLifeVoiceBatch('๘๕ บาท กาแฟ'), [example[1]]);
  assert.deepEqual(parseLifeVoiceBatch('๘๕ บาท กาแฟ 500 บาท ออมเงิน'), [example[1], example[3]]);
  assert.deepEqual(parseLifeVoiceBatch('กับข้าว 60 ค่าของที่ห้าง 500').map(r => r.title), ['กับข้าว', 'ค่าของที่ห้าง']);
  assert.deepEqual(parseLifeVoiceBatch('ค่าเช่าห้อง 3,500 ค่าไฟ 1,250.50 กาแฟห้าสิบบาทห้าสิบสตางค์ รูดบัตรซื้อรองเท้า สองพันห้า ออมเงิน ๕๐๐'), [
    { title: 'ค่าเช่าห้อง', amount: 3500, kind: 'expense', category: 'ที่พัก' },
    { title: 'ค่าไฟ', amount: 1250.5, kind: 'expense', category: 'น้ำไฟเน็ต' },
    { ...example[1], amount: 50.5 },
    { title: 'รองเท้า', amount: 2500, kind: 'card', category: '' },
    example[3]
  ]);
  assert.equal(parseLifeVoiceBatch('ดูหนัง 280')[0].category, 'อื่นๆ');
});

test('batch masks time, quantities, shop names, dates and compound words before splitting', () => {
  const rows = parseLifeVoiceBatch('12:30 กาแฟ 2 แก้ว 120 บาท 25 สตางค์ เซเว่น 7-11 89.50 หมูสามชั้น สองถุง ๑๐๐');
  assert.deepEqual(rows.map(r => r.amount), [120.25, 89.5, 100]);
  assert.ok(rows.every(r => r.category === 'ค่ากินอยู่'));
  for (const text of ['', 'กาแฟ 0', 'วันที่ 12 08:30 กาแฟ 1 แก้ว หมูสามชั้น 2 ถุง 7-11', 'ข้าว 1000000000']) {
    assert.deepEqual(parseLifeVoiceBatch(text), []);
  }
});

test('learning reuses only corrected keywords in the active scope and can undo changes', () => {
  const st = memStorage(), scope = 'account:A';
  assert.equal(learnedKey(scope), 'vroomi_life_cat_learn_v1:account:A');
  const corrections = [
    { title: 'กาแฟ 2 แก้ว', kind: 'expense', category: 'อื่นๆ', amount: 99 },
    { title: 'รถไฟ', kind: 'card', category: '' },
    { title: 'กระปุก', kind: 'deposit', category: '' }
  ];
  const undo = learnCorrections(scope, corrections, st);
  const text = 'ซื้อกาแฟ 50 รถไฟ 90 กระปุก 200';
  const learned = parseLifeVoiceBatch(text, loadLearned(scope, st));
  assert.deepEqual(learned.map(r => [r.kind, r.category]), corrections.map(r => [r.kind, r.category]));
  assert.equal(learned[0].amount, 50);
  assert.doesNotMatch(st.getItem(learnedKey(scope)), /amount|99/);
  assert.deepEqual(parseLifeVoiceBatch(text, loadLearned('account:B', st)), parseLifeVoiceBatch(text));
  assert.equal(parseLifeVoiceBatch('กาแฟเย็น 55', loadLearned(scope, st))[0].category, 'ค่ากินอยู่');
  undo();
  assert.equal(st.map.size, 0);
  const staleUndo = learnCorrections(scope, corrections, st);
  learnCorrections(scope, [{ title: 'กาแฟ', kind: 'card', category: '' }], st);
  staleUndo();
  assert.equal(loadLearned(scope, st)['กาแฟ'].kind, 'card');
});

test('corrupt or malicious learned data falls back safely, without writes or prototype keys', () => {
  const key = learnedKey('guest');
  for (const raw of ['{bad', 'null', '[]', '42', '{"__proto__":{"kind":"card","category":""}}',
    '{"กาแฟ":{"kind":"expense","category":"บัตรเครดิต / ผ่อนของ"}}',
    '{"กาแฟ":{"kind":"card","category":"<script>"}}', '{"<img onerror=x>":{"kind":"deposit","category":""}}']) {
    const st = memStorage({ [key]: raw });
    const map = loadLearned('guest', st);
    assert.deepEqual(Object.keys(map), []);
    assert.deepEqual(parseLifeVoiceBatch('กาแฟ 60', map), parseLifeVoiceBatch('กาแฟ 60'));
    assert.equal(st.getItem(key), raw);
  }
  const st = memStorage();
  learnCorrections('guest', [{ title: '<svg onload=x>', kind: 'card', category: '' }], st);
  assert.equal(st.map.size, 0);
  assert.equal(learnCorrections('guest', [{ title: 'กาแฟ', kind: 'card', category: '' }], memStorage({}, true)), false);
});
