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

test('Universal Thai Expense Parser: Mandatory Acceptance Fixtures Case A, B, C & generalized dynamic expenses', () => {
  // Case A
  const caseA = parseThaiVoiceCommand('วันนี้ขับรถได้เงิน 1,500 บาทซื้อข้าวกินไป 50 บาทมีกาแฟ 75 บาทมีค่าน้ำมัน 800 บาทมีค่าทางด่วน 50 บาทมีระยะทางทั้งหมด 200 กม');
  assert.equal(caseA.ambiguous, false);
  assert.equal(caseA.totalIncomeSatang, 150000);
  assert.equal(caseA.km, 200);
  assert.equal(caseA.expenses.length, 3);
  assert.deepEqual(caseA.expenses.map((e) => e.amount), [50, 75, 50]);
  assert.equal(caseA.totalExpensesSatang, 17500);
  assert.deepEqual(caseA.energy, { family: 'fuel', amountSatang: 80000, amount: 800 });

  // Case B
  const caseB = parseThaiVoiceCommand('วันนี้ขับรถได้ 150 บาทระยะทาง 5 กิโลเมตรมีค่าข้าวผัดกระเพราหมูกรอบ 25 บาทมีค่ากาแฟ 30 บาท มีค่าที่จอดรถที่จตุจักร 20 บาท');
  assert.equal(caseB.ambiguous, false);
  assert.equal(caseB.totalIncomeSatang, 15000);
  assert.equal(caseB.km, 5);
  assert.equal(caseB.expenses.length, 3);
  assert.equal(caseB.expenses[0].label, 'ค่าข้าวผัดกระเพราหมูกรอบ');
  assert.equal(caseB.expenses[0].amount, 25);
  assert.equal(caseB.expenses[1].label, 'ค่ากาแฟ');
  assert.equal(caseB.expenses[1].amount, 30);
  assert.equal(caseB.expenses[2].label, 'ค่าที่จอดรถที่จตุจักร');
  assert.equal(caseB.expenses[2].amount, 20);
  assert.equal(caseB.totalExpensesSatang, 7500);

  // Case C (expense-only + missing price on ซื้อไก่ทอด -> 3 items, total 145, no 0-baht 4th item!)
  const caseC = parseThaiVoiceCommand('ซื้อข้าว 20 บาท ซื้อกาแฟ 50 บาท ซื้อไก่ทอด ซื้อขนม 75');
  assert.equal(caseC.ambiguous, false);
  assert.equal(caseC.totalIncomeSatang, 0);
  assert.equal(caseC.km, null);
  assert.equal(caseC.expenses.length, 3);
  assert.deepEqual(caseC.expenses.map((e) => e.amount), [20, 50, 75]);
  assert.equal(caseC.totalExpensesSatang, 14500);
  assert.ok(caseC.expenses[2].label.includes('ซื้อขนม'));
  assert.ok(caseC.warnings.length > 0);

  // Generalized dynamic expenses + LPG / EV energy priority (never leaks into Other Expenses)
  const genLpg = parseThaiVoiceCommand('จ่ายค่าก๋วยเตี๋ยวเรือรังสิต 65 บาทเสียค่าล้างรถสี่แยกบางนา 180 บาทมีค่าแก๊ส LPG 350 บาท');
  assert.equal(genLpg.expenses.length, 2);
  assert.equal(genLpg.expenses[0].amount, 65);
  assert.ok(genLpg.expenses[0].label.includes('ก๋วยเตี๋ยวเรือรังสิต'));
  assert.equal(genLpg.expenses[1].amount, 180);
  assert.ok(genLpg.expenses[1].label.includes('ล้างรถสี่แยกบางนา'));
  assert.equal(genLpg.totalExpensesSatang, 24500);
  assert.deepEqual(genLpg.energy, { family: 'lpg', amountSatang: 35000, amount: 350 });

  const genEv = parseThaiVoiceCommand('หมดไปกับชาเขียว 45 ค่าไฟ EV 210 บาท');
  assert.equal(genEv.expenses.length, 1);
  assert.equal(genEv.expenses[0].amount, 45);
  assert.deepEqual(genEv.energy, { family: 'ev', amountSatang: 21000, amount: 210 });

  // Unpriced expense only -> never creates 0-baht item
  const noPrice = parseThaiVoiceCommand('ซื้อไก่ทอด');
  assert.equal(noPrice.expenses.length, 0);
  assert.equal(noPrice.ambiguous, true);
});

test('P1 Semantic Classification: mandatory regression fixture, natural connectors, inclusive total, numeric backtracking, and app-expense manual review', () => {
  // Mandatory Regression Fixture (Section 5)
  const main = parseThaiVoiceCommand(
    'วันนี้ขับรถได้เงิน 2,000 บาทขับรถไป 200 กิโลเมตร ซื้อข้าว 70 บาทซื้อกาแฟ 50 บาทเติมน้ำมัน 350 บาท แวะซื้อ KFC 199 บาท ขับรถไปทั้งหมด 7 ชั่วโมง 50 นาที มีขับ Grab ด้วยได้เงินมาประมาณ 300 บาท มีขับ LINE Man ได้อีก 200'
  );
  assert.equal(main.ambiguous, false);
  assert.equal(main.generalIncomeSatang, 200000);
  assert.equal(main.platformIncomeSatang, 50000);
  assert.equal(main.totalIncomeSatang, 250000);
  assert.deepEqual(main.platforms, ['Grab', 'LINE MAN']);
  assert.equal(main.km, 200);
  assert.equal(main.hours, 7);
  assert.equal(main.mins, 50);
  assert.equal(main.expenses.length, 3);
  assert.deepEqual(main.expenses.map((e) => [e.label, e.amount]), [
    ['ซื้อข้าว', 70],
    ['ซื้อกาแฟ', 50],
    ['แวะซื้อ KFC', 199]
  ]);
  assert.equal(main.totalExpensesSatang, 31900);
  assert.deepEqual(main.energy, { family: 'fuel', amountSatang: 35000, amount: 350 });
  assert.ok(!main.expenses.some((e) => /grab|line/i.test(e.label)));

  // Individual Section 7 regression phrases
  const g1 = parseThaiVoiceCommand('มีขับ Grab ด้วยได้เงินมาประมาณ 300 บาท');
  assert.equal(g1.totalIncomeSatang, 30000);
  assert.deepEqual(g1.platforms, ['Grab']);
  assert.equal(g1.expenses.length, 0);

  const l1 = parseThaiVoiceCommand('มีขับ LINE Man ได้อีก 200');
  assert.equal(l1.totalIncomeSatang, 20000);
  assert.deepEqual(l1.platforms, ['LINE MAN']);
  assert.equal(l1.expenses.length, 0);

  const b1 = parseThaiVoiceCommand('โบลท์ได้เงินมาอีก 500 งานนอกได้ประมาณพันสอง');
  assert.equal(b1.totalIncomeSatang, 50000);
  assert.equal(b1.totalCashSatang, 120000);
  assert.deepEqual(b1.platforms, ['Bolt', 'งานนอก']);

  const c1 = parseThaiVoiceCommand('มีค่ากาแฟ 30 บาท');
  assert.equal(c1.expenses.length, 1);
  assert.equal(c1.expenses[0].amount, 30);

  const c2 = parseThaiVoiceCommand('มีกาแฟ 75 บาท');
  assert.equal(c2.expenses.length, 1);
  assert.equal(c2.expenses[0].amount, 75);

  // Inclusive total guard: "รายรับรวมทั้งหมด 2000 บาท ในนี้ Grab 300 บาท" -> stays 2000, NOT 2300!
  const inc = parseThaiVoiceCommand('รายรับรวมทั้งหมด 2000 บาท ในนี้ Grab 300 บาท');
  assert.equal(inc.totalIncomeSatang, 200000);
  assert.deepEqual(inc.platforms, ['Grab']);
  assert.equal(inc.expenses.length, 0);
  assert.ok(inc.warnings.length > 0);

  // Duration & Distance only: NEVER parsed as income or numeric backtracking (e.g. 200 กม -> NOT 20 baht!)
  const durOnly = parseThaiVoiceCommand('ขับรถไปทั้งหมด 7 ชั่วโมง 50 นาที');
  assert.equal(durOnly.hours, 7);
  assert.equal(durOnly.mins, 50);
  assert.equal(durOnly.totalIncomeSatang, 0);
  assert.equal(durOnly.expenses.length, 0);

  const kmOnly = parseThaiVoiceCommand('ขับรถไป 200 กิโลเมตร');
  assert.equal(kmOnly.km, 200);
  assert.equal(kmOnly.totalIncomeSatang, 0);
  assert.equal(kmOnly.expenses.length, 0);

  // App name without amount -> never invents income
  const appNoAmt = parseThaiVoiceCommand('มีขับ Grab ด้วย');
  assert.equal(appNoAmt.totalIncomeSatang, 0);
  assert.equal(appNoAmt.ambiguous, true);

  // App name in explicit expense context -> Manual Review (neither income nor auto expense)
  const appExp = parseThaiVoiceCommand('จ่ายค่าเช่ารถ Grab 500');
  assert.equal(appExp.totalIncomeSatang, 0);
  assert.equal(appExp.expenses.length, 0);
  assert.equal(appExp.manualReviewItems.length, 1);
  assert.ok(appExp.warnings.length > 0);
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

test('litres per shift do not create distance, fuel charges or expenses', () => {
  for (const [text, rate] of [['15 โลลิตร', 15], ['14.5 กม.ต่อลิตร', 14.5], ['กินน้ำมัน 16 โลลิตร', 16], ['๑๓ กม./ลิตร', 13]]) {
    const p = parseThaiVoiceCommand(text);
    assert.equal(p.effOverride, rate);
    assert.equal(p.km, null);
    assert.equal(p.energy, null);
    assert.deepEqual(p.expenses, []);
    assert.equal(p.ambiguous, false);
  }
});

test('extras stay out of platform income and split explicitly included tips', () => {
  const p = parseThaiVoiceCommand('Grab 900 ทิป 50 แคมเปญ 200 อินเซนทีฟ 150 โบนัส 100 วิ่ง 85 โล 15 โลลิตร');
  assert.deepEqual([p.totalIncomeSatang, p.tipSatang, p.campaignSatang, p.km, p.effOverride], [90000, 5000, 45000, 85, 15]);
  assert.equal(parseThaiVoiceCommand('รายได้ 1000 รวมทิป 50').totalIncomeSatang, 95000);
  assert.equal(parseThaiVoiceCommand('รายได้ 1000 รวมทิป 50 และโบนัส 100').totalIncomeSatang, 85000);
  assert.equal(parseThaiVoiceCommand('รายได้ 1000 ไม่รวมทิป 50').totalIncomeSatang, 100000);
  assert.equal(parseThaiVoiceCommand('โบนัส 100').totalIncomeSatang, 0);
});

test('mobile STT tip and incentive aliases consume each amount once', () => {
  for (const word of ['ทิป','ทริป','ทิพย์','ทิ๊ป','ทิปส์','ติ๊บ','ติ๊ป','ติบ','ติป','ทิบ','tip','TIPS']) {
    const p = parseThaiVoiceCommand(word + ' 50');
    assert.deepEqual([p.tipSatang,p.campaignSatang,p.totalIncomeSatang], [5000,0,0], word);
  }
  assert.equal(parseThaiVoiceCommand('ทริป 200').tipSatang, 20000);
  for (const word of ['แคมเปญ','แคมเปน','เคมเปญ','เคมเปน','campaign','CAMPAIGNS','อินเซนทีฟ','อินเซ็นทิฟ','อินเซ้นตีฟ','incentive','INCENTIVES','โบนัส','โบนัต','Bonus','bonuses','อิน','in']) {
    const p = parseThaiVoiceCommand(word + ' 100');
    assert.deepEqual([p.tipSatang,p.campaignSatang,p.totalIncomeSatang], [0,10000,0], word);
  }
  const mixed = parseThaiVoiceCommand('incentive 20 in 20');
  assert.deepEqual([mixed.campaignSatang, mixed.totalIncomeSatang], [4000,0]);
  const inclusive = parseThaiVoiceCommand('รายได้ 1000 รวมทริป 200 และ Bonus 100');
  assert.deepEqual([inclusive.totalIncomeSatang,inclusive.tipSatang,inclusive.campaignSatang], [70000,20000,10000]);
});

test('short aliases preserve InDrive, expense context, English boundaries and distance', () => {
  for (const text of ['InDrive 300','In Drive 300','อินไดรฟ์ 300','อินไดร์ฟ 300']) {
    const p = parseThaiVoiceCommand(text);
    assert.deepEqual([p.platforms,p.totalIncomeSatang,p.campaignSatang], [['InDrive'],30000,0], text);
  }
  for (const text of ['ให้ทริป 200','จ่ายติ๊บ 50','เสีย Bonus 100','checkin 50','login 200','อิน ได้ 100','in drive','อิน 50 กม.','in 20 kWh','ทริป 200 กม.','tipsy 50']) {
    const p = parseThaiVoiceCommand(text);
    assert.equal(p.tipSatang + p.campaignSatang, 0, text);
  }
});

test('EV efficiency consumes unit and number before distance, bill and expense parsing', () => {
  for (const text of ['6.5 โลต่อหน่วย','กินไฟ 6.5 โลต่อหน่วย','6.5 กม./หน่วย','6.5 กิโลเมตรต่อหน่วย','6.5 กม./kWh','6.5 กิโลเมตรต่อกิโลวัตต์','๖.๕ กม.ต่อหน่วย']) {
    const p = parseThaiVoiceCommand(text);
    assert.deepEqual([p.effOverride,p.effUnit,p.km,p.energy,p.expenses,p.ambiguous], [6.5,'หน่วย',null,null,[],false], text);
  }
  const p = parseThaiVoiceCommand('วิ่ง 77 โล กินไฟ 7 กม.ต่อหน่วย');
  assert.deepEqual([p.km,p.effOverride,p.effUnit], [77,7,'หน่วย']);
  assert.equal(parseThaiVoiceCommand('กินน้ำมัน 15 โลลิตร').effUnit,'ลิตร');
});
