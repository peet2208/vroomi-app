import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addCashQuickEntry,
  createCashQuickAddState,
  dedupeTranscriptChunks,
  editCashQuickEntry,
  mergeCashNote,
  parseThaiNumber,
  parseThaiVoiceCommand,
  undoCashQuickEntry
} from '../src/voice-parser.js';

test('Thai spoken numbers, Thai numerals, colloquial forms, and satang', () => {
  assert.equal(parseThaiNumber('พันสอง'), 1200);
  assert.equal(parseThaiNumber('สองร้อยห้าสิบ'), 250);
  assert.equal(parseThaiNumber('ห้าร้อยบาทห้าสิบสตางค์'), 500.5);
  assert.equal(parseThaiNumber('๑๒๕๐'), 1250);
  assert.equal(parseThaiNumber('แปดครึ่ง'), 8.5);
  assert.equal(parseThaiNumber('ยี่สิบเอ็ด'), 21);
  assert.equal(parseThaiNumber('หมื่นสอง'), 12000);
});

test('Thai voice parser handles all 5 CEO directive examples deterministically', () => {
  const r1 = parseThaiVoiceCommand('วันนี้แกร็บพันสอง โบลท์ห้าร้อย');
  assert.equal(r1.ambiguous, false);
  assert.equal(r1.totalIncomeSatang, 170000);
  assert.deepEqual(r1.platforms, ['Grab', 'Bolt']);

  const r2 = parseThaiVoiceCommand('วิ่งสองร้อยกิโล ทำงานแปดชั่วโมง');
  assert.equal(r2.km, 200);
  assert.equal(r2.hours, 8);

  const r3 = parseThaiVoiceCommand('เงินสดนอกแอปสามร้อย');
  assert.equal(r3.totalCashSatang, 30000);
  assert.deepEqual(r3.platforms, ['งานนอก']);

  const r4 = parseThaiVoiceCommand('ค่าทางด่วนห้าสิบ ค่าจอดรถยี่สิบ');
  assert.equal(r4.expenses.length, 2);
  assert.equal(r4.expenses[0].label, 'ค่าทางด่วน');
  assert.equal(r4.expenses[0].amount, 50);
  assert.equal(r4.expenses[1].label, 'ค่าจอดรถ');
  assert.equal(r4.expenses[1].amount, 20);

  const r5 = parseThaiVoiceCommand('เติมน้ำมันห้าร้อย');
  assert.deepEqual(r5.energy, { family: 'fuel', amountSatang: 50000, amount: 500 });
});

test('Thai voice parser supports natural general income phrases without requiring app name and Thai STT homophones', () => {
  const n1 = parseThaiVoiceCommand('ขับรถได้ทั้งหมด 3,000 บาท');
  assert.equal(n1.ambiguous, false);
  assert.equal(n1.totalIncomeSatang, 300000);
  assert.deepEqual(n1.platforms, []);

  const n2 = parseThaiVoiceCommand('วันนี้ขับรถได้ 200 บาทมีระยะทาง 10 กมมีค่าทางด่วน 50 บาท');
  assert.equal(n2.ambiguous, false);
  assert.equal(n2.totalIncomeSatang, 20000);
  assert.equal(n2.km, 10);
  assert.equal(n2.expenses.length, 1);
  assert.equal(n2.expenses[0].label, 'ค่าทางด่วน');
  assert.equal(n2.expenses[0].amount, 50);
  assert.deepEqual(n2.platforms, []);

  const n3 = parseThaiVoiceCommand('วิ่งได้พันห้า ระยะทางร้อยยี่สิบโล');
  assert.equal(n3.ambiguous, false);
  assert.equal(n3.totalIncomeSatang, 150000);
  assert.equal(n3.km, 120);

  // Thai Web Speech STT homophones (only when followed by number)
  const h1 = parseThaiVoiceCommand('แก๊ปพันสอง โบ๊ต 500 ไลแมน 300 อินไดร 200');
  assert.equal(h1.totalIncomeSatang, 220000);
  assert.deepEqual(h1.platforms, ['Grab', 'Bolt', 'LINE MAN', 'InDrive']);
});

test('Voice parser flags ambiguous speech and deduplicates repeated interim/final transcripts', () => {
  const amb = parseThaiVoiceCommand('ห้าร้อย');
  assert.equal(amb.ambiguous, true);
  assert.ok(amb.warnings.length > 0);

  let acc = '';
  acc = dedupeTranscriptChunks(acc, 'วันนี้แกร็บพันสอง');
  acc = dedupeTranscriptChunks(acc, 'วันนี้แกร็บพันสอง');
  assert.equal(acc, 'วันนี้แกร็บพันสอง');
  acc = dedupeTranscriptChunks(acc, 'วันนี้แกร็บพันสอง โบลท์ห้าร้อย');
  assert.equal(acc, 'วันนี้แกร็บพันสอง โบลท์ห้าร้อย');
});

test('Cash Quick Add: 1200 + 500 = 1700, multi-round, edit, undo, double-tap, satang precision, manual edit reconciliation', () => {
  const state = createCashQuickAddState();

  // 1200 + 500 = 1700
  const a1 = addCashQuickEntry(state, 1200, 500, 1000);
  assert.equal(a1.ok, true);
  assert.equal(a1.totalBaht, 1700);
  assert.equal(a1.entry.noteChunk, 'เงินสด/งานนอก +500 บาท');

  // Double-tap within 350ms blocked
  const dt = addCashQuickEntry(state, 1700, 500, 1200);
  assert.equal(dt.ok, false);
  assert.equal(dt.error, 'double_tap');

  // Invalid / NaN / negative rejected
  assert.equal(addCashQuickEntry(state, 1700, 'abc', 2000).ok, false);
  assert.equal(addCashQuickEntry(state, 1700, -100, 2000).ok, false);

  // Floating-point safety: +0.1 + 0.2 = 1700.30 exact
  const a2 = addCashQuickEntry(state, 1700, 0.1, 2000);
  const a3 = addCashQuickEntry(state, a2.totalBaht, 0.2, 3000);
  assert.equal(a3.totalSatang, 170030);
  assert.equal(a3.totalBaht, 1700.3);

  // Edit entry 1 from 500 -> 650 (delta +150 -> 1850.30)
  const ed = editCashQuickEntry(state, a3.totalBaht, a1.entry.id, 650);
  assert.equal(ed.ok, true);
  assert.equal(ed.totalBaht, 1850.3);

  // User manually edits payout from 1850.30 -> 2000.30 (+150 manual)
  // Then undoes entry 1 (650) -> 2000.30 - 650 = 1350.30 (preserves user's manual edit!)
  const un = undoCashQuickEntry(state, 2000.3, a1.entry.id);
  assert.equal(un.ok, true);
  assert.equal(un.totalBaht, 1350.3);

  // Note preservation
  const merged = mergeCashNote('กะดึกวันศุกร์', state.entries);
  assert.ok(merged.startsWith('กะดึกวันศุกร์ | '));
  assert.ok(merged.includes('เงินสด/งานนอก +0.10 บาท'));
});
