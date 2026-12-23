# Vroomi Life · V3.1a · Local UAT only

## LIFE-00 · 17 ธันวาคม 2569

- ตรวจ GitHub แบบอ่านอย่างเดียวหลัง git fetch ติด DNS เครื่องเดิมอยู่ที่ feature/vroomi-v3-on-v252 (3d33e46) จึงแยก working copy ใหม่ ไม่มีสาขา Life เดิมทั้งในเครื่องและบน GitHub
- ฐาน origin/main 43e24343894ed4fcf195038a1717b4e8c338a329 รวม Release A (2d981864) และแพตช์เลขไมล์กับสรุปยอดแล้ว ยึดประวัติการปล่อยจริงเป็นหลักฐานของ V3 ไม่ถือว่าแพตช์ทุกตัวผ่าน UAT
- ไม่มี ref ชื่อ Release B โดยตรง เอกสาร VROOMI_PLUS_PHASE1_HANDOFF ระบุ feature/v3-smart-pocket-ux-polish ที่ปัจจุบันเป็น 4b1516170c94a60c1fbccf9b939210467bceaee7 ส่วน feature/v3-ai-scan-tax-fields เป็น 4a9572acb46d615f5ebde70f4ce88d0d95672bd0 และ Plus Engine 6bdaa7eaa9f83def5034b55896d59040ad3156bf ใช้ตรวจการเปลี่ยนแปลงเท่านั้น
- ตรวจ SHA ของ commit, tree และ blobs ในสำเนา shallow แบบ sparse ผ่าน GitHub ยกเว้น public/vroomi-guide.mp4 ที่ตัวเชื่อมต่อส่งไฟล์ใหญ่ไม่ได้ คง Git entry เดิมไว้ ไม่ทดสอบการเล่นวิดีโอ สำเนานี้ใช้พัฒนาในเครื่องเท่านั้น
- package.json ไม่มี test script ใช้ Node 24 กับ tests/*.test.mjs, CSP checker และ SQLite บน Python 3.12 ผลก่อนแก้ Node 73/74 ระดับ runner ข้อที่ตกคือ PLUS-001 quick save / backup merge / sync ตรวจตัวโค้ดกับ d78f1c6 (27/28) ส่วน PLUS-002 35/35, PLUS-003 44/44, TRUST-003 58/58, SQLite 44/44 และ CSP ผ่าน ผลเปรียบเทียบชุด browser อยู่ใน LIFE-D
- wrangler.toml แยก DB ของ staging ไว้แล้ว ไม่เรียก Wrangler หรือ Worker ทั้งสองตัว ไม่แตะ workflow อัปเดต hotspots หรือระบบเปิดสิทธิ์ Plus

## ขอบเขตและการเชื่อมต่อ

ใช้เซิร์ฟเวอร์จำลองบน loopback และโปรไฟล์ทดสอบเท่านั้น ปิดเป็นค่าเริ่มต้น ไม่มี query เปิดใช้ ไม่มีการเปลี่ยนไฟล์หน้าแรกหรือ cache ของ SW สร้างเฉพาะสำเนาในหน่วยความจำที่ผูกกับโมดูลด้วย hash ทดสอบ CSP ทั้งสองโหมด
ใช้ namespace vroomi_life_v1 แยกตาม workspace ตรวจ scope ก่อนอ่านและเขียน ล็อกข้ามแท็บ ปิดการเขียนเมื่อข้อมูลผิดรูปหรือเก่า สำรองแยกเฉพาะ Life ข้อมูลบนเครื่องไม่ได้เข้ารหัส ให้ใช้ข้อมูลสมมติเท่านั้น
อ่าน aggregateByDay(logs) เมื่อเข้า Life โดยรวม netProfit ตามเดือนกรุงเทพฯ เงินสดหลังค่างวดหักค่าเสื่อมและส่วนกันภาษีแล้วจึงได้กำไร ไม่ถือเป็นเงินที่โอนไปใช้จริง การโอนภายในนับใน Life ครั้งเดียว ไม่เขียนกลับ
getGoalForDate ใช้ dailyGoalsByDate และ dailyGoal รวมถึงแผน config.lifeGoal เดิม จึงไม่เขียนคำแนะนำเงินใช้ส่วนตัวทับเป้ากำไร ไม่บวกบิลรถที่นับแล้ว
getFullSyncPayload schemaVersion 3 ไม่มี namespace สำหรับ Life จึงไม่เพิ่มลง config หรือ logs และไม่เปิดซิงก์ การลบบัญชีและ Privacy Center เดิมไม่ครอบคลุม Life ต้องตรวจแยกก่อนเปิดจริง

## LIFE-A · เปิดทดสอบในเครื่อง

ใช้โปรไฟล์เบราว์เซอร์ทดสอบแยก ใน PowerShell ที่รากสาขานี้รัน `$env:VROOMI_LIFE_ENABLED='1'` แล้ว `node scripts/life-preview.mjs` เปิด http://127.0.0.1:3181/ และเลือก ชีวิตส่วนตัว ปิดด้วย Ctrl+C และ `Remove-Item Env:VROOMI_LIFE_ENABLED` เปิดซ้ำโดยไม่ตั้งตัวแปรจะกลับสู่หน้าเดิมโดยไม่ลบข้อมูล ห้ามใส่ข้อมูลจริง
ทดสอบ Node และ Chrome 5/5 ครอบคลุมค่าเริ่มต้น การเก็บร่าง การแยกบัญชี การป้องกันเขียนทับ และการสำรอง ใช้ Web Locks สำหรับการเขียน เครื่องที่ไม่รองรับอ่านได้เท่านั้น

## LIFE-B

ทดสอบ 9/9 บน Node และ Chrome เงินเดือนยืนยันโดยเปลี่ยนรายการเดิม บิลใช้คู่ ID และเดือน จ่ายข้ามเดือนนับเงินสดในวันจ่ายจริง ปรับแผนตามเดือนมีผลโดยไม่ย้อนแก้ยอดจ่าย คืนรายการที่ลบได้ 5 วินาที จ่ายเต็มครั้งเดียว ไม่มีระบบผ่อนชำระหรือเตือนเงินเดือน

## LIFE-C

Node และ Chrome 12/12 รวมตัวอย่าง 27,000 − 20,000 = 7,000 บาท อีก 12 วัน เฉลี่ย 584 บาท ปัดขึ้นหลังหาร ยอดแผนแทนยอดทั้งเดือน ไม่บวกยอดรับจริงซ้ำ เตือนเมื่อไม่มีวันขับ ข้อเสนออ่านอย่างเดียว ไม่บันทึกแผนหรือเปลี่ยนเป้ากำไร

## LIFE-D · รายงานสำหรับตรวจรับในเครื่อง

- สาขา feature/v3.1-vroomi-life ลำดับงาน LIFE-00 5af50c5 → LIFE-A 066ed41 → LIFE-B 9ce1ee8 → LIFE-C 27bf2b2 → LIFE-D ดู `git log -1 --oneline -- docs/VROOMI_LIFE.md` ไม่มีการ Push, Merge, Deploy หรือแก้ D1 / OAuth / สิทธิ์ Plus
- public/vroomi-life.js และ public/vroomi-life.css เป็นโมดูลแยก scripts/life-preview.mjs สร้างหน้าในหน่วยความจำ ใช้ hash เจาะจงและตรวจ integrity ของโมดูล ไม่มี unsafe-inline หรือการเพิ่มโดเมนที่อนุญาต ไม่เปลี่ยน public/index.html และไม่ลงทะเบียน cache ของ Life
- ตรวจชื่อบิล ชื่อรายการ หมายเหตุ และข้อมูลนำเข้า ใช้ textContent และค่าฟอร์ม ไม่มีการตีความเป็น HTML ทดสอบเปลี่ยนบัญชี A → B → ออกจากระบบ → A ด้วยตัวจำลอง ตรวจ POST ของ Driver ไม่พบข้อมูล Life ทดสอบพื้นที่เต็ม ข้อมูลเสีย เขียนชนกันสองแท็บ และกู้คืนในสมุดว่างตามโปรไฟล์เท่านั้น
- ทดสอบ Life 22/22 (Node 9, Chrome 13) ด้วย `node --test tests/life.test.mjs tests/life.browser.test.mjs` ใช้ Playwright ภายนอกตาม VROOMI_PLAYWRIGHT และ VROOMI_CHROME ของชุดเดิม ตั้ง LIFE_SCREENSHOTS เป็น docs/qa/life เมื่อต้องการสร้างภาพใหม่
- ข้อมูลทดสอบน้ำมัน ไฟฟ้า LPG รวมทิป ต้นทุน ค่างวด ค่าเสื่อม และเงินกันภาษี ให้ผลเหมือนกันทั้งเปิดและปิด กำไรวันนี้ 790 สัปดาห์ 1,660 เดือน 2,520 เงินสดเดือน 2,655 บาท เป้ากำไรวันนี้ 1,350 บาท CSV ตรงทุกแถว ตารางพิมพ์ตรงกันและสร้าง PDF ได้ ไม่ตรวจข้อความฝังด้วย Poppler เพราะไม่มีเครื่องมือ
- ขนาด gzip ระดับ 9 เฉพาะ HTML และส่วนเพิ่ม Life จาก 286,669 เป็น 297,705 ไบต์ (HTML 286,956, JS 9,574, CSS 1,175) เพิ่ม 11,036 ไบต์ หรือ 10.78 KiB เมื่อเปิด ปิดแล้วเพิ่ม 0 ไบต์ วัดจากไฟล์ ไม่ใช่เวลารับส่งเครือข่าย
- Chrome 320, 360, 390, 1280 px โหมดสว่าง มืด Eye Shield และ Reduced Motion ไม่พบหน้าล้น ปุ่มหลักเล็กกว่า 44px ข้อผิดพลาด JS ที่ไม่ถูกจับ หรือ native dialog ในชุด Life ทดสอบ Tab/Enter กับการย่อความสูงเหลือ 340px แทนคีย์บอร์ด ต้องตรวจคีย์บอร์ดมือถือจริงและ Safari เพิ่ม
- ภาพจำลอง 390px ใน [qa/life](qa/life) มี [หน้าขับรถปิด Life](qa/life/01-driver.png), [สรุปชีวิต](qa/life/02-dashboard.png), [รายจ่าย](qa/life/03-expense.png), [บิล](qa/life/04-bills.png), [แผน](qa/life/05-plan.png), [โหมดมืด](qa/life/06-dark.png) ภาพแผนมีรายได้เสริม 1,200 บาท จึงได้ 484 บาทต่อวัน ต่างจากตัวอย่างทดสอบที่ไม่มีรายได้เสริม

### ข้อเสนอแยกก่อนเปิดจริง · Privacy และการลบบัญชี

1. ปรับประกาศและ Privacy Center ให้ระบุข้อมูลการเงินส่วนตัว วัตถุประสงค์ ขอบเขตอุปกรณ์ การล้างข้อมูลเบราว์เซอร์ ไฟล์สำรองที่ไม่มีการเข้ารหัส และวิธีลบก่อนส่งต่อเครื่อง ผู้ใช้ต้องเลือกนำเข้าเอง
2. ออกแบบการลบตาม owner และ generation ให้รวม Life ทั้งในแท็บอื่นและเครื่องที่กลับมาออนไลน์โดยไม่แตะ Guest หรือบัญชีอื่น การลบบัญชี Vroomi ที่ผูกกับ Google ในระบบเดิมยังไม่ล้าง Life ในเครื่องนี้ และโปรไฟล์ Guest ใช้ร่วมกันได้หากใช้เบราว์เซอร์เดียวกัน ยังไม่ผ่านการตรวจรับ PDPA
3. Multi-device Sync = NOT IMPLEMENTED. ต้องออกแบบสัญญาข้อมูลแยก การชนกันของบิล การเพิกถอน และการทดสอบลบข้ามอุปกรณ์ก่อนขออนุมัติอีกครั้ง ไม่มีการแก้ schema หรือเพิ่ม API ในรอบนี้
4. รอตรวจรับ Local UAT ด้วยข้อมูลจำลองเท่านั้น จากนั้นตรวจความเป็นส่วนตัว การใช้งานจริงบนมือถือ และ Risk/Audit ก่อนขออนุมัติปล่อยแยก งานเตือนเงินเดือน/บิล งบรายวัน เป้าหมาย V3.2 และ AI Life Coach อยู่ใน Roadmap รอบถัดไป

### ผลเทียบกับฐาน · PARTIAL เฉพาะการตรวจรวม

เทียบชื่อเคสและผลรายข้อก่อนและหลังตรงกัน ตรวจ GitHub ซ้ำแล้ว SHA ของ main และสาขาอ้างอิง Plus ทั้งสามคงเดิม ไม่มีสาขา Life บน remote

| ชุด | ก่อน | หลัง | รายละเอียด |
| --- | --- | --- | --- |
| Node เดิม ไม่รวม browser | 73/74 | 73/74 | ตัวเลขระดับ runner รวมไฟล์ที่มี harness ภายใน PLUS-001 ตกข้อเทียบโค้ด quick save, backup merge และ sync กับ V2.5.2 |
| Trust JS รวม native | 196/196 | 196/196 | รวม TRUST-003 58/58 |
| Trust SQLite | 44/44 | 44/44 | 4 ชุดบนฐานจำลอง |
| Plus 001 / 002 / 003 | 27/28, 35/35, 44/44 | เท่าเดิม | ข้อเดียวกับ Node ด้านบน |
| CSP | ผ่าน | ผ่าน | node tests/check-inline-csp.mjs |
| frontend-v3 และ plus-phase1 browser | 166/174 | 166/174 | Chrome ไม่ข้ามเคส |

ข้อที่ตกใน frontend-v3 เดิมทั้ง 8 ข้อแบ่งเป็น 3 ขนาดอักษรที่ได้ contrast 6.84 ต่อ 1 เทียบเกณฑ์ 7 ต่อ 1, 3 ขนาดอักษรของ Poster ที่ 375px โหมดสว่างและลดการเคลื่อนไหว และ 2 เคส Coin Drop ที่ตำแหน่งหรือความสูงเปลี่ยน 20px ทั้ง SVG และ WebP ไม่มีการแก้ชุดเดิมหรือหน้าจอนอกขอบเขตเพื่อให้ผ่าน

คำสั่งทวนผลที่รากโครงการ ใช้ Node 24, Python 3.12, Chrome และ Playwright ที่ติดตั้งแยกจาก repo

```powershell
$unit = Get-ChildItem tests/*.test.mjs | Where-Object Name -NotMatch 'browser|life' | ForEach-Object FullName
node --test --test-reporter=spec @unit
Get-ChildItem tests/*sqlite*.py | ForEach-Object { python $_.FullName }
node tests/check-inline-csp.mjs
node --test tests/frontend-v3.browser.test.mjs tests/plus-phase1.browser.test.mjs
node --test tests/life.test.mjs tests/life.browser.test.mjs
```

## Batch 00 · 21 ธันวาคม 2569 · ตรวจฐานและ rebase ในเครื่อง

**หยุดรอ CEO ก่อน Batch 01** นำ 5 commit จาก `38002bfaff0722f59321642b35e1091b739fb159` ขึ้นบน `origin/main` ที่ `94b6d13ebb9212816229301dabad645ed0f80df8` ได้ `3a74d86f247a86fe18d57c6bb9498f2a1d8bcabe` ไม่มี conflict สำรองในเครื่องที่ `refs/heads/backup/v3.1-vroomi-life-pre-rebase-20261221-38002bfa` ตรวจ range-diff เท่ากัน 5/5 และ diff --check ผ่าน เทียบ 13 ไฟล์ของ Life ตรงกับต้นฉบับก่อนเพิ่มบันทึกนี้ เปลี่ยนเพิ่มเฉพาะ `docs/VROOMI_LIFE.md` ดู commit เอกสารด้วย `git log -1 --format=%H -- docs/VROOMI_LIFE.md` ไม่มี push, merge, deploy หรือแก้ main, Production, D1, Sync, OAuth, Map และสิทธิ์ Plus

ตรวจ AGENTS ที่ 0dc359b, Roadmap ที่ d1ae78d กับส่วน Life ที่ 38002bf, Design System ที่ 7906537 และเอกสาร Trust, Plus, Stage 1/2, Smart Car Care V3.0.4.2 ฐาน main รวม Release B D1 และ SC-01 ถึง SC-11 แล้ว ตัวเลข release ของ SW ยังเป็น v3.0.4 สาขานี้ไม่มีการเปลี่ยน `public/index.html`, `public/sw.js`, `src/`, WebP, Wrangler หรือสัญญา syncVersion 2 / payload schemaVersion 3 ตัว stub TrialLedger ของ Staging อยู่ใน `src/staging.js` ตามเดิม ไม่ได้ตรวจ Cloudflare สด

ผลทดสอบด้วยข้อมูลจำลอง Node 24.24.0, Python 3.12.16 และ Chromium 158 เทียบ main กับจุดหลัง rebase

- Node นอก browser และ Life 110/113 ทั้งคู่ รวม harness เก่า Plus 106/109 ชื่อข้อผิดพลาดตรงกันทั้งสามข้อ PLUS-001/002 เทียบข้อความ updateTodayCalc กับ d78f1c6 ต่างที่ helper แสดงผล และ PLUS-003 หา async IIFE ไม่พบเพราะมี setCozyLabel อยู่ก่อน ตัวตรวจ syntax และ CSP/SRI ผ่าน ไม่แก้ชุดทดสอบ
- TRUST รวม native 196/196, TRUST-003 รันซ้ำ 58/58, SQLite 51/51, Smart Shift 10/10, Smart Car Care Python ผ่าน, เลขไมล์ 6/6, Time Planner 54 layouts ทั้งคู่
- ชุด Chromium ของ Node ตรงกันทั้งสองฐาน Frontend V3 172/172, Plus Phase 1 และ Release B 21/21, EV Calculator 3/3 ไม่ข้ามเคส
- PWA run_upgrade จาก f3505f8 ผ่านทั้งคู่ ส่วน run_safe_update จาก fb561bb ติด SRI เพราะ server จำลองส่งโมดูล EV รุ่นปัจจุบันให้หน้าเก่า ทดสอบเสริมด้วย EV จาก fb561bb เฉพาะช่วงโหลดรุ่นเก่าและ assertions เดิม ผ่านทั้งคู่
- Life ก่อนและหลัง rebase 22/22 (Node 9 และ browser 13) รวม CSV, PDF, แยกบัญชี, ข้อมูลเสีย และสองแท็บ ตรวจ hash ของ preview เปิดและปิดผ่าน ชุดเดิมไม่ครอบคลุม A01–A22 ใหม่ ไม่มี UAT จริง

ข้อจำกัดที่ต้องคุมในรอบถัดไป

- `config.lifeGoal.{home,family,utilities,saving}` จาก Tools เป็นแหล่งงบเดียว ตรวจผ่าน Chromium แล้วว่าเมื่อ home เป็น 6000 ช่อง family ว่างกับกรอก 0 ให้ข้อมูลเดียวกัน และระบบไม่รับแผนที่รวมเป็นศูนย์ แยก missing ตามข้อมูลที่มีจริง ห้ามเดาเจตนาของช่องที่ถูกแปลงแล้ว
- ใช้เฉพาะ `aggregateByDay(list)` และ `day.netProfit` ตาม isoDate เหมือน renderHistory ยกเลิกการนับ transfer เดิมซ้ำกับกำไรโดยรักษาข้อมูลต้นฉบับ ห้ามใช้ plan()/goal() เดิมแทน Safe-to-Spend หรือรวม config.pocketEntries ของรถเป็นเงินออมส่วนตัว
- `vroomi_life_v1:<scope>` อยู่เฉพาะเครื่อง ไม่มีสัญญา D1 แยก และ accountDeletionKeys ยังไม่ครอบคลุม Life ต้องป้องกันการเปิดเผยใน guest และข้ามรุ่นบัญชี ตัวจำลอง 127.0.0.1 ไม่ให้บริการ EV JS (404) และไม่มี Staging flag จริง ขนาด Life เปิดเดิมเพิ่ม 35,363 ไบต์ก่อนบีบอัด หรือ 11,047 ไบต์ gzip ระดับ 9 ปิดเพิ่ม 0 ไบต์บน Today
- ขั้นถัดไปเมื่อ CEO อนุมัติเท่านั้นคือ Batch 01 ในเครื่อง ยอดยกมาและกระทบยอดเป็นตัวเลือก เริ่มด้วยค่าประมาณได้ทันที เก็บข้อกำหนด inline SVG donut สี Sage #8DB196, Honey #D8B06B, Slate #9AA3B0 และ pill สีอ่อนสำหรับรอบ Life Insight ภายหลัง ไม่ได้พัฒนารอบนี้

## Batch 01 · 21 ธันวาคม 2569 · ฐาน 04e6610 เฉพาะในเครื่อง

ตรวจ Roadmap 3a74d86, Design System 7906537, AGENTS 0dc359b, Trust และ Plus ตามฐานจริง CEO อนุมัติ Batch 01–02 เท่านั้น เก็บหลักฐาน commit ด้วย git log -- docs/VROOMI_LIFE.md

- public/vroomi-life.js แยกการคำนวณเป็นสตางค์ออกจากตัวควบคุมทดลองเดิมใน scripts/life-preview-ui.js เอาฟอร์มเป้าซ้ำออก เก็บ transfer เดิมในสมุดและ backup แต่ตัดออกจากยอด อ่านงบที่มีค่าเป็นบวกอย่างน้อยหนึ่งช่องของ config.lifeGoal ผ่าน scripts/life-preview.mjs โดยตรง รักษาศูนย์รายช่อง อ่านเฉพาะ isoDate กับ netProfit จาก aggregateByDay(logs) ในหน่วยบาทแล้วแปลงเฉพาะยอดรายวัน
- ยอดยกมาเป็นเงินที่ยังไม่ได้กันออม ณ 00:00 UTC+7 รวมรายการตั้งแต่วันนั้น ถ้าไม่ตั้งไว้ใช้ยอดสะสมตั้งแต่รายการแรกเป็นค่าประมาณ กระทบยอดด้วยผลต่างตามวัน แก้ซ้ำแทนรายการเดิม ไม่มีสิทธิ์ยืนยันยอดของวันอื่นหรือยอดที่เปลี่ยนไปแล้ว รายงานเดือนอื่นไม่แสดงเงินใช้ได้วันนี้
- public/index.html เพิ่มคีย์ Life ของ ownerScope ในขั้นตอนลบหลังยืนยันและปรับ CSP เท่านั้น ออกจากระบบใช้การยกเลิก workspace เดิมกับการล้าง state บน pagehide โดยเก็บสมุดในเครื่องของเจ้าของไว้ ไม่แตะ auth, sync, D1 หรือ SW
- npm ci ตาม lockfile เดิมสำหรับ esbuild ในเครื่อง ตัวจำลองโหลด JS/CSS เมื่อกดเปิดเท่านั้น และส่ง EV JS ตรงกับ SRI ไม่เปิด flag บน Worker ปรับ tests/life*.test.mjs ให้ตรวจข้อกำหนดใหม่แทนพฤติกรรมเดิมที่เคยนับ transfer และใช้แผนแยก ยังคงทดสอบขอบเขตเงิน วัน เดือน การแก้ไข ลบ ย้อนกลับและ backup
- Node + Chromium Life 36/36 รวม A01–05, A14–20, A22 และยืนยันไม่มีการโหลดโมดูลก่อนเปิด TRUST-002 27/27, TRUST-003 58/58 และ CSP/SRI ผ่าน ยังเหลือบิลค้างข้ามเดือนและการเทียบงบกับยอดจริงใน Batch 02 ไม่อนุมัติ UI หรือ deploy

## Batch 02 · 21 ธันวาคม 2569 · ฐาน c94edea · หยุดก่อน Batch 03

ปรับเฉพาะ public/vroomi-life.js, scripts/life-preview-ui.js, scripts/life-preview.mjs, tests/life-accounting.test.mjs, tests/life.browser.test.mjs, tests/life.test.mjs และบันทึกนี้ ตรวจ SHA ด้วย git log -1 --format=%H -- docs/VROOMI_LIFE.md

- post / removeEntry แยกรายได้ 4 ทาง ยอดคาดการณ์ รายจ่ายส่วนตัว เงินคืน ฝากและถอนออม ยอดรูดบัตรเป็นบันทึกประกอบ ห้ามลงเป็นรายจ่ายบัตรโดยตรง รับรู้เงินออกผ่านบิลที่จ่ายเท่านั้น
- saveBill / payBill / unpayBill / deleteBill รองรับบิลครั้งเดียวและประจำ จับคู่ ID กับเดือนเดิม ชำระซ้ำไม่เพิ่มรายการ การแก้ยอดจ่ายต้องระบุ edit และใช้ ID เดิม ยกเลิกหรือลบบิลที่จ่ายแล้วต้องยืนยัน บิลค้างไม่หายเมื่อเปลี่ยนเดือน นับเงินสดตามวันที่จ่ายจริง ส่วนการกันงบอิงเดือนของภาระ
- statement คืน progress สี่ช่องและ cash ของเดือนปัจจุบัน การกันที่พักและสาธารณูปโภคเลือกค่าสูงกว่าระหว่างงบคงเหลือกับบิลที่ตรงกัน บวกหนี้เดือนก่อนและบิลหมวดอื่นเพียงครั้งเดียว เงินออมกันเฉพาะเป้าที่ยังขาด คง raw กับ shortfall เป็นสตางค์ daily ปัดลงเป็นบาทต่อวัน รวมวันนี้ตาม UTC+7
- ปรับตัวควบคุมทดสอบเดิมให้อ่านผลใหม่และเก็บหมวดบิล เพิ่มการยืนยันก่อนยกเลิกจ่าย ปรับข้อทดสอบ retry จากการคาดหวัง exception เป็นการยืนยันว่าเหลือ payment เดิมรายการเดียว พร้อมคงการปฏิเสธข้อมูลซ้ำในไฟล์ ไม่ได้ทำแดชบอร์ด ปุ่มกระทบยอด ฟอร์มออม หรือ UI ใหม่
- Node 24 และ Chromium 158 รัน node --test --test-reporter=spec tests/life*.test.mjs ผ่าน 49/49 รวม A01–A22 และตัวอย่าง CEO ได้ 15,000 − 8,000 = 7,000 บาท วันละ 700 บาท ผ่านการตรวจบิลจ่ายล่วงหน้า บิลย้อนหลัง และแก้ประวัติหลังปรับยอด
- ผลเทียบ main 94b6d13 ตรงกันหลังรันทวน Node 110/113 (สามข้อเดิม PLUS-001/002/003) การทดสอบเริ่ม trial พร้อมกันรอบแรกต่าง 2 ms รันทวนชุดรวมผ่านข้อนี้ และรันเฉพาะข้อนี้ 5/5 ต่อฐาน ไม่มีการแก้ assertion ของระบบเดิม TRUST รวม native 196/196, SQLite 51/51, CSP/SRI ผ่าน, Chromium Frontend 172/172, Plus 21/21, EV 3/3, Smart Shift 10/10, เลขไมล์ 6/6, Smart Car Care ผ่าน, Planner 54 layouts ผล PWA ตาม Batch 00 รวมข้อจำกัดชุดจำลอง 3.0.1 และการทดสอบเสริมที่ใช้โมดูล EV ตรงรุ่น
- วัดขนาดไฟล์จาก loopback หลัง esbuild ก่อนบีบอัด JS 25,478 + CSS 2,693 + HTML เพิ่มสุทธิ 1,181 + ส่วนลบบัญชี 37 = 29,389 ไบต์เทียบ main หากไม่นำ analytics 228 ไบต์ที่ตัดออกเฉพาะ preview มาหัก ขนาดรวม 29,617 ไบต์ ทดสอบ network แล้วไม่โหลดไฟล์ JS/CSS ของ Life ก่อนเปิด เมื่อปิด flag เหลือเพียงส่วนลบบัญชี 37 ไบต์ที่เพิ่มใน HTML เดิม
- เฉพาะ localStorage ต่อ origin ข้อมูลไม่มี cloud backup การออกจากระบบไม่ลบประวัติ ข้อจำกัด Guest บนโปรไฟล์ร่วมยังมีอยู่ ไม่ได้ตรวจอุปกรณ์จริงหรือ Cloudflare ไม่มี push, merge, deploy, การแก้ driver, Sync, D1, auth, billing, secrets หรือสาขาอื่น หยุดตามมติ CEO

## Batch 03 · 21 ธันวาคม 2569 · ฐาน 0b70dccf · Cozy Minimal Golden Layout (Local only)

ปรับเฉพาะ `scripts/life-preview.mjs`, `scripts/life-preview-ui.js`, `public/vroomi-life.css`, `tests/life.browser.test.mjs` และบันทึกนี้ โดยคง `public/vroomi-life.js` (Financial Engine Batch 01–02), `public/index.html`, `src/`, `tests/life.test.mjs` และ `tests/life-accounting.test.mjs` เดิม 100%

- ผสานแท็บ `🌱 ชีวิต` เข้าไปใน `<header><nav aria-label="สลับหน้า">` เดิมของ `vroomi.app` ภายใต้ feature flag แบบ default-OFF (โหลด 0 ไบต์บนหน้าจดวันนี้เมื่อปิดหรือยังไม่แตะเปิด) รักษา draft ฝั่งคนขับและฝั่งชีวิตเมื่อสลับแท็บ และคง Dark Mode / Eye Shield / font scaling เดิมครบถ้วน
- แทนที่ UI ทดลองและ CSS เก่าด้วย Golden Layout ตามลำดับ: (1) Hero Card โทน Soft Mint/Sage แสดง `เงินสดคงเหลือที่ใช้ได้จริง` เมื่อกระทบยอดแล้ว หรือ `เงินเหลือใช้โดยประมาณ` เป็นค่าเริ่มต้น, pill `ใช้ได้วันละ ฿xxx`, จำนวนวันที่เหลือ, ปุ่ม 1-tap `ปรับยอดให้ตรงเงินจริง` (พร้อมตัวเลือกตั้งยอดยกมาต้นวันแบบไม่บังคับ) และกล่องแจ้งยอดขาดโทน Soft Peach/Honey เมื่อติดลบ (2) การ์ด `เงินเข้าเดือนนี้` แยก 2 แถว (`กำไรสุทธิจากการขับรถ` อ่านอย่างเดียวซิงก์อัตโนมัติ + `รายได้ส่วนตัวอื่นๆ`) (3) การ์ด `งบชีวิตเดือนนี้` 4 แถบจาก `config.lifeGoal` พร้อมลิงก์ `ดูแผนเดิม >`, เส้น Pace Marker แสดงตำแหน่งวันของเดือน และสี Soft Honey/Peach เมื่อเกินงบโดยไม่ใช้สีแดงจัด (4) 3 แท็บย่อย `บิลจริง` (สถานะพาสเทล `รอจ่าย`/`จ่ายแล้ว`/`เลยกำหนด`, 1-tap idempotent paid toggle, `+ เพิ่มบิล`), `รายได้หลายทาง` (CRUD เงินเดือน/ฟรีแลนซ์/รายได้เสริม) และ `จดรายจ่าย` (4 ปุ่มลัด `+ 🍜 อาหาร`, `+ ☕ กาแฟ`, `+ 💳 บัตรเครดิต/ผ่อนของ` ช่วยจำตาม A13, `+ 🐷 ออมเงิน` + ฟอร์มสั้น + Undo toast 5 วินาที)
- ผลตรวจจริง (Local): `tests/life*.test.mjs` ผ่าน 50/50 (รวม A01–A22, 320/360/390/430/1280px, Light/Dark/Eye Shield, 0 overflow, 0 console/CSP error, touch targets ≥ 44px, WCAG contrast คู่สีใหม่ ≥ 7.61:1), CSP/SRI ผ่าน, TRUST-002 27/27, TRUST-003 58/58
- ขนาด payload ของ Life หลัง esbuild (Batch 03): JS 31,712 B (engine 11,883 B + UI 19,829 B) + CSS 5,381 B + HTML bridge delta 2,061 B = 39,154 B ก่อนบีบอัด (14,500 B gzip level 9), 0 B เมื่อปิดหรือยังไม่เปิด

## Batch 04 · 21 ธันวาคม 2569 · ฐาน bc37fc4 · Life Insight Plus (฿249/ปี) · STOP GATE

ปรับเฉพาะ `scripts/life-preview-ui.js`, `public/vroomi-life.css`, `tests/life.browser.test.mjs`, ภาพ QA ใน `docs/qa/life/` และบันทึกนี้ โดยคง `public/vroomi-life.js` (Batch 01–02 engine), `public/index.html`, `src/`, `migrations/`, `tests/life.test.mjs` และ `tests/life-accounting.test.mjs` เดิม 100%

- เพิ่มการ์ด `✦ Life Insight · Plus` โทน Soft Sage + Honey-Gold ไว้ด้านล่างของแท็บ `🌱 ชีวิต` โดยอ่านสิทธิ์ `PLUS_PREVIEW` สดจากระบบเดิม (รองรับทั้ง `?plus=preview` และสิทธิ์ทดลอง/สมาชิก Release B โดยไม่มีการเรียก AI หรือ popup กวนใจ)
- Hero Visual: Inline SVG Donut Chart แบบน้ำหนักเบา (ไม่มี chart library ภายนอก, ใช้ `<path>` แยกส่วนพร้อม `pointer-events="stroke"` เพื่อแตะบนมือถือได้แม่นยำ) ใช้ชุดสี Morandi Pastel (`#8DB196` Sage เงินออม, `#D8B06B` Honey กินอยู่/ทั่วไป, `#9AA3B0` Slate ที่พัก/บิล/ผ่อน) คู่กับ Pastel Pill Badges (`whitespace-nowrap` บน `%` และสกุลเงิน) แตะชิ้นส่วน SVG หรือ pill เพื่ออัปเดตตัวเลขตรงกลางทันที
- Free User View: แสดงภาพ Morandi Donut แบบ CSS blur อ่อน ๆ + ข้อเท็จจริงแบบ deterministic 1 บรรทัดจากข้อมูลจริง (เช่น จำนวนหมวดที่เกินงบ / บิลเลยกำหนด / บิลรอจ่าย / สัดส่วนออม) + ปุ่มสีทองอ่อน `✦ ปลดล็อก Life Insight · ฿249/ปี` เชื่อมต่อ `#trial-menu` เดิม
- Plus User View: แสดง Interactive Morandi Donut Chart เต็มรูปแบบ + รายการหมวดที่เกินงบ + สรุปภาระบิลและผ่อนเทียบเงินเข้าเดือนนี้ + ความคืบหน้าเงินออมจริงเทียบเป้า
- **Life Monthly Report (PDF): ขอชะลอ (Deferred)** เนื่องจากตัวช่วยพิมพ์เดิม `printPlusReport()` / `#plus-print-sheet` ใน `public/index.html` ผูกกับโครงสร้างกะคนขับของ PLUS-003 และมีผลต่อ CSP/SRI และชุดทดสอบ Driver PDF การแยกพิมพ์รายงานฝั่ง Life จะต้องเพิ่มโค้ดและแตะ `public/index.html` เกินขอบเขต <2KB จึงชะลอไว้ในรอบถัดไปตามคำสั่ง CEO เพื่อไม่กระทบ Driver PDF และคุมขนาด payload
- **ขนาด Payload ของ Life หลัง esbuild (Batch 03 + Batch 04 รวม):**
  - JS รวม 36,523 B (Batch 01–02 engine ที่ไม่แตะ 11,910 B + Batch 03–04 UI & Plus 24,612 B) · gzip level 9 = 13,510 B
  - CSS 6,951 B · gzip level 9 = 2,197 B
  - HTML bridge delta 2,061 B · gzip level 9 = 897 B
  - รวมทั้งหมดเมื่อเปิดแท็บ Life: **45,535 B ก่อนบีบอัด** (**16,604 B gzip level 9**)
  - บนหน้าจดวันนี้ (Today) เมื่อปิด flag หรือยังไม่เปิดแท็บ Life: **0 B** (ไม่โหลด `/vroomi-life.js` และ `/vroomi-life.css` ตรวจจาก Performance Resource Timing แล้ว)
- **Design QA & Verification (Local):**
  - Life suite (`tests/life.test.mjs`, `tests/life-accounting.test.mjs`, `tests/life.browser.test.mjs`): **52/52 PASS** (รวม A01–A22 เดิม 100% + Batch 03 + Batch 04 Free/Plus)
  - 24-combo Matrix (`320 / 360 / 390 / 430px` × `100% / 110% / 118%` × Light / Dark + Eye Shield): **24/24 PASS** (0 horizontal overflow, ทุกปุ่ม/ช่องกรอก ≥ 44px)
  - WCAG Contrast คู่สีใหม่ทุกคู่ ≥ 7.61:1 (Light & Dark), CSP/SRI PASS, Core Node + TRUST 110/110 (รวม TRUST 196/196), SQLite 51/51, EV + Plus Phase 1/Release B Browser 24/24 PASS
  - ภาพ QA ที่ตรวจแล้วใน [docs/qa/life](qa/life): `01-driver.png`, `02-light-320.png`, `02-light-390.png`, `06-dark-320.png`, `06-dark-390.png`, `07-free-390.png`
- **STOP GATE:** ไม่มี push, merge, deploy, การแก้ `main` / Production / Staging / D1 / Sync / OAuth หยุดรอ CEO ตรวจสอบก่อน Batch 05

## V3.2.1 · จดไวหลายรายการและจำหมวด · 22 ธ.ค. 2569

งานใน commit ที่เพิ่มหัวข้อนี้บน `feature/v3.2.1-multi-item-smart-voice` จาก `c59e725` อ่าน Master Roadmap และ Design System จากฐานเดียวกัน ทดสอบในเครื่องด้วยข้อมูลจำลองเท่านั้น

- `scripts/life-voice-parser.js` แยกจำนวนเป็นบาทแล้วส่งให้ UI แปลงเป็นสตางค์ จำเฉพาะชื่อที่ปรับรูปแบบแล้วกับประเภทและหมวดที่เปลี่ยนหลังบันทึกสำเร็จ แยกตามโปรไฟล์บนเครื่อง และลบพร้อมบัญชีใน `public/index.html`
- `scripts/life-preview-ui.js` และ `public/vroomi-life.css` เพิ่มช่องพิมพ์และพรีวิวให้แก้ชื่อ ยอด ประเภท หมวด หรือตัดแถวได้ บันทึกผ่าน post ทีละแถวภายในการเขียนสมุดครั้งเดียว ย้อนกลับได้ 5 วินาที พร้อมคืนหมวดเดิมถ้าไม่มีการแก้แทรก บัตรเป็นยอดช่วยจำ เสียงที่ได้ข้อความใช้โควต้า 1 ครั้งต่อรอบ พิมพ์ไม่ใช้โควต้า
- สร้าง `public/vroomi-life-app.js`, `public/vroomi-life-app.css`, `src/staging-life-bundle.js` และปรับ SRI/CSP แล้ว วัดด้วย gzip -n9 ได้ JS 28,357 → 29,810 B และ CSS 7,675 → 7,992 B
- ผลทดสอบในเครื่องผ่านครบ CSP/SRI 1/1, life-quick-log 8/8, TRUST-002 27/27, TRUST-003 59/59, life 9/9, life-accounting 25/25, v32-life-quick-log 7/7 กลุ่ม, life.browser 20/20 และ v31c-life-guide 9/9 กลุ่ม เพิ่มกรณีทดสอบใน life-quick-log, trust002 และ v32-life-quick-log รวมถึงการเขียนล้มเหลวและ Undo ทั้งชุด
- Chromium 158 ตรวจพรีวิว 54 รูปแบบที่ 320, 360, 375, 382, 390, 430px × 3 ขนาดอักษร × Light/Dark/Eye Shield ไม่มีล้นแนวนอน เป้าสัมผัสอย่างน้อย 44px และตรวจภาพ Light 375px กับ Eye Shield 320px ตรวจแยกว่าหมวดคงอยู่หลังรีโหลดเมื่อหมดเวลา Undo
- ข้อจำกัดคือ Web Speech ใช้เสียงจำลอง ยังต้องทดสอบไมค์และคีย์บอร์ดจริงบน iOS/Android เมื่อ CEO อนุมัติ Staging แยก ยังไม่มี merge, deploy หรือการแก้ Production, D1, Worker, Service Worker หรือสูตรบัญชี

### V3.2.1 · หมวดย่อย สัปดาห์ปฏิทิน และ Life Insight · 22 ธ.ค. 2569

ต่อจาก `4b63fcb` บน `feature/v3.2.1-multi-item-smart-voice` ใน commit ที่เพิ่มหัวข้อนี้ ใช้ Master Roadmap และ Design System ณ ฐานดังกล่าว

- `scripts/life-voice-parser.js` และ `scripts/life-preview-ui.js` จัดกลุ่มด้วยคำค้น 144 คำ ใช้หมวดบัญชีเดิมและใส่ป้ายหมวดย่อยไว้ต้นหมายเหตุของรายจ่ายใหม่จากพรีวิวเท่านั้น ซ่อนป้ายเมื่อแสดงหรือแก้หมายเหตุ ข้อมูลเก่าคงเดิม ใช้คำที่จำในโปรไฟล์ ชื่อ หมายเหตุ และหมวดเดิมช่วยจัดกลุ่ม จดบิลเลือกงบที่พักหรือน้ำไฟเน็ตแยกได้
- `scripts/life-insight.js` สร้างข้อมูลแสดงผลจากสมุดที่อ่านแล้ว สัปดาห์เริ่มจันทร์ตามวันกรุงเทพฯ วันข้างหน้ายังไม่มีแท่งยอด โหมดเดือนคง 7 เดือนเดิม
- จ่ายไปกับอะไร รวมเฉพาะรายจ่ายและบิลที่จ่ายแล้วก่อนหักคืนเงิน รวมชื่อซ้ำก่อนเรียง 3 อันดับ เฉลี่ยตามจำนวนวันที่ผ่านมาในเดือนรวมวันนี้ หรือทั้งเดือนสำหรับเดือนที่จบแล้ว
- แบ่งเงินเดือนนี้ ใช้กำไรขับรถและรายรับจริงของเดือนที่เลือก หักรายจ่ายสุทธิหลังคืนเงิน จัดบิลที่จ่ายแล้วกับหมวดบิลเป็นก้อนเดียว ยอดที่เหลือรวมเงินออมอยู่แล้ว ไม่บวกเงินฝากซ้ำ ไม่นับยอดคาดหวัง บิลค้าง ยอดปรับ หรือบัตรช่วยจำ กรณีใช้เกินเงินเข้าจะแสดงส่วนเกินและแบ่งตามยอดจ่าย
- ใช้สิทธิ์ Plus เดิมและปุ่มเปิดหน้าทดลองเดิม ไม่เพิ่มคีย์ใหม่ เพิ่มคีย์คู่มือที่ขาดใน TRUST-002 ของ `public/index.html` ครบ 5 คีย์ Life ต่อโปรไฟล์ ปรับ `public/vroomi-life.css` และสร้าง bundles พร้อม SRI/CSP ใหม่ ไม่เพิ่ม dependency
- ผลในเครื่องด้วย Chromium 158 และข้อมูลจำลอง ผ่าน CSP/SRI 1/1, TRUST-002 27/27, TRUST-003 59/59, life-quick-log 12/12, life 9/9, life-accounting 25/25, life.browser 20/20, v32-life-quick-log 8/8 กลุ่ม และ v31c-life-guide 9/9 กลุ่ม ตรวจเพิ่มแยกคำจากพจนานุกรมผ่าน post และแสดงหมวดจากสมุดได้ 144/144
- ตรวจพรีวิว 54 รูปแบบและโดนัท 108 รูปแบบที่ 320, 360, 375, 382, 390, 430px × 3 ขนาดอักษร × Light/Dark/Eye Shield ไม่มีล้นแนวนอน ปุ่มกดอย่างน้อย 44px ตรวจภาพ Light 375px และ Eye Shield 320px ตัวเลือกหมวดด้านข้างรองรับการแตะชิ้นเล็ก
- gzip -n9 จากฐานเดิม JS 29,810 → 32,701 B และ CSS 7,992 → 8,215 B รวมเพิ่ม 3,114 B ไม่มี merge, deploy หรือแก้ Production, D1, Worker, Service Worker หรือสูตรบัญชี การตรวจมือถือจริงและ Staging UAT รอ CEO อนุมัติแยก

### 23 ธันวาคม 2569 · V3.2.1 รอบแก้ QA ต่อจาก 18e2e4e

- สาขา feature/v3.2.1-multi-item-smart-voice อ้างอิง Roadmap 51f80028 และ Design System fe86043d ตรวจ commit ด้วย git log -1 -- docs/VROOMI_LIFE.md
- ปรับ life-preview-ui, life-insight, CSS และ index พร้อมสร้าง bundles และ CSP/SRI ใหม่ ปิดชีตหลังบันทึกชุดสำเร็จ ย้อนกลับได้ 5 วินาที แสดงยอดเดิมถึงยอดใหม่ 480ms และผูกกราฟกับเดือนที่เลือก
- Chromium วาด outline อัตโนมัติ 5px บนกรอบ SVG path หลังแตะ จึงปิดเฉพาะกรอบชิ้นโดนัทและใช้ :focus-visible เน้นแนวชิ้นสำหรับคีย์บอร์ด แก้ยอดตัวอย่าง Free และตรวจสิทธิ์เดิม
- ทดสอบในเครื่องด้วยข้อมูลจำลอง ผ่าน CSP/SRI, TRUST-002 27/27, TRUST-003 59/59, Quick Log 13/13, Life 9/9, Accounting 25/25, Life Browser 20/20, Playwright V3.2.1 10/10 และ V3.1c 9/9 กลุ่ม ตรวจ 320–430px สามธีม 54 เลย์เอาต์พรีวิว 108 เลย์เอาต์โดนัท ไม่มีล้นแนวนอน
- gzip -9n รวม 40,916 → 42,523 ไบต์ ไม่มีการแก้สูตรหรือไฟล์ล็อก ไม่มี merge หรือ deploy ยังไม่ได้ทดสอบรอบแก้นี้บนมือถือจริง

### 23 ธันวาคม 2569 · V3.2.1 รอบปรับกราฟและจังหวะบันทึก ต่อจาก 30c233a

- feature/v3.2.1-multi-item-smart-voice ใช้ Roadmap 51f80028 และ Design System fe86043d ดู commit รอบนี้ด้วย git log -1 -- docs/VROOMI_LIFE.md
- scripts/life-preview-ui.js และ public/vroomi-life.css ใช้ชิ้น SVG เติมสีแบบไม่มีเส้นขอบและมุมมน เว้นช่องประมาณ 2.5px ลดช่องตามขนาดชิ้นเล็ก กราฟรวมกำไรตาม 7 วันหรือ 6 เดือนที่แสดง เลือกยอดศูนย์ได้ และใช้กรอบทองทั้งสองโหมด
- หลังบันทึกชุดหรือย้อนกลับ รอจอหยุดเลื่อน 260ms แล้วแสดงยอดเปลี่ยน 850ms ปิดการเคลื่อนไหวใน Eye Shield และ reduced motion วาง Toast ด้านล่างข้างปุ่มจดไว 5 วินาที เพิ่มคอนทราสต์ของปุ่มและปรับแถบเลื่อนในโหมดมืด
- แก้ไขรายการโดยแยกหมวดย่อยและหมวดงบเพื่อรักษางบเดิมเมื่อแก้ชื่อหรือยอด แสดงออมสุทธิจาก m.savings ใต้ Hero รวมการถอนแล้ว ไม่แก้สูตร คีย์จัดเก็บ หรือสิทธิ์ Plus
- สร้าง Life bundles และอัปเดต CSP/SRI ใน index.html ขนาด gzip -9n JS 34,002 → 34,446 B, CSS 8,521 → 8,877 B รวมเพิ่ม 800 B
- Chromium ในเครื่อง ข้อมูลจำลอง ผ่าน CSP/SRI, TRUST-002 27/27, TRUST-003 59/59, Quick Log 13/13, Life 9/9, Accounting 25/25, Life Browser 20/20, V3.1c 9/9 และ V3.2.1 10/10 กลุ่ม ตรวจ 320–430px สามธีมและสามขนาดอักษร ไม่ล้นแนวนอน ตรวจซ้ำด้วยฟอนต์แอปในเครื่อง
- ที่ 320×600px ขนาดอักษร 118% วัดจากเฟรมที่เห็นใน Chromium เริ่มหลังเลื่อนหยุดประมาณ 284ms วิ่ง 850ms Toast 5.01 วินาที ยังไม่ได้ตรวจรุ่นนี้บนมือถือจริง ไม่มี merge หรือ deploy

### 23 ธันวาคม 2569 · V3.2.1 กราฟกำไรและการ์ดปีใหม่ 2570 ต่อจาก f04ae17

- สาขา `feature/v3.2.1-multi-item-smart-voice` ใช้ Roadmap `51f80028` และ Design System `fe86043d` ดู commit ส่งมอบด้วย `git log -1 -- docs/VROOMI_LIFE.md`
- `scripts/life-preview-ui.js` และ `public/vroomi-life.css` ปรับความสูงแท่งกราฟ 300ms เมื่อเปลี่ยนช่วง ใช้ scaleY เมื่อเปลี่ยนเดือนด้านบนหรือความสูงเท่ากัน งดทั้งสองแบบใน Eye Shield และ reduced motion คงสูตรและสิทธิ์เดิม สร้าง Life bundles และปรับ local preview แล้ว
- `public/index.html` โหลด `ny2570.css` และ `ny2570.js` ด้วย SRI เมื่อเปิดแอปตั้งแต่ 1 ม.ค. 2570 เวลา 08:00 น. จนสิ้นวันที่ 3 ม.ค. ตามเวลาไทย บันทึก `vroomi_ny2570_seen_v1` เมื่อแสดงซองครั้งแรก ลงทะเบียนล้างคีย์ใน TRUST-002 พรีวิว `?ny2570=1` เปิดซ้ำได้โดยไม่เขียนคีย์ รูปต้นฉบับ `public/assets/ny2570-peet.webp` โหลดเมื่อแตะเปิดซอง
- gzip -9n เทียบ f04ae17 เฉพาะ Life JS 34,446 → 34,536 B และ CSS 8,877 → 8,932 B รวมเพิ่ม 145 B ส่วน index เพิ่ม 472 B การ์ดแยกโหลดเฉพาะกิจ JS 5,036 B + CSS 2,590 B และ WebP 47,614 B
- ชุดตรวจในเครื่องผ่าน CSP/SRI, TRUST-002 27/27, TRUST-003 59/59, Quick Log 13/13, Life 9/9, Accounting 25/25, Life Browser 20/20, Playwright V3.1c 9/9 และ V3.2.1 10/10 กลุ่ม
- `tests/ny2570.browser.py` ใช้ Chromium จำลองเวลาในเขตอื่น ทดสอบขอบเขตเวลา การเปิดครั้งเดียว พรีวิว การปิดซอง การสุ่ม และ PNG 1080×1350 ตรวจ 320/360/375/382/390/430px ใน Light, Dark, Eye Shield และ reduced motion ไม่พบล้นแนวนอนหรือ console/CSP errors ใช้ข้อมูลจำลองและปิดการส่ง Analytics
- แก้จังหวะเทสต์ V3.2.1 ให้รอปุ่มย้อนกลับของการบันทึกแบบ async ก่อนยืนยันว่า Sheet ปิดและเขียนบัญชีครั้งเดียว หลังพบว่าอาจตรวจเร็วไปเมื่อรันพร้อมกันหลายชุด
- ยังไม่ได้ merge หรือ deploy รอ UAT บนเครื่องจริงเพื่อตรวจเสียงและการเก็บภาพในเบราว์เซอร์มือถือ การเปิดซ้ำขึ้นกับ localStorage ของแต่ละโปรไฟล์ หากล้างข้อมูลจะเห็นซองใหม่ในช่วงกิจกรรม

### 24 ธันวาคม 2569 · V3.2.2 แก้ประวัติและแอนิเมชันชีวิต

- สาขา `hotfix/v3.2.2-history-edit-btn` จาก `8f2f4f1` ใช้ Roadmap `51f80028` และ Design System `fe86043d` ดู SHA ส่งมอบด้วย `git log -1 -- docs/VROOMI_LIFE.md`
- ทำซ้ำใน Chromium ได้เมื่อเปิดกะหรือรอสรุปกะอยู่ ทั้งสองปุ่มหยุดที่ `startEditRecord` และคำเตือนอยู่ในแท็บที่ซ่อนอยู่ แก้ใน `public/index.html` โดยรับคลิกที่กล่องประวัติและรายละเอียดปฏิทิน เก็บร่างกะก่อนยืมฟอร์ม แก้เฉพาะ ID เดิมและคืนร่างเมื่อบันทึกหรือยกเลิก ตรวจซ้ำด้วย `tests/smart-shift.browser.py` ทั้งช่วงไม่มีกะ เปิดกะ และรอสรุป ไม่มี console หรือ CSP error ในเส้นทางแก้ไข
- `scripts/life-preview-ui.js` และ `public/vroomi-life.css` ใช้ keyframes 320 ms หน่วง 0–90 ms และเก็บเวลาเดิมของ Hero 850 ms เมื่อเปลี่ยน DOM สำหรับบันทึกชุด ปิดหน้าต่างหลังจดเดี่ยว และย้อนกลับ สร้าง bundle กับ CSP/SRI ใหม่ ขนาด Life JS และ CSS รวมเพิ่ม 202 ไบต์เมื่อบีบด้วย gzip -9n
- Chromium 158 ข้อมูลจำลอง ผ่าน Life Browser 20/20, คู่มือและกราฟ 9/9 กลุ่ม, จดไว 10/10 กลุ่ม รวมหน้าจอ 320–430px, Light, Dark, Eye Shield และ reduced motion ทดลองเพิ่ม 40 ครั้งได้ animationstart ครบ 265 แท่ง บันทึกเดี่ยวและย้อนกลับสองรอบด้วยเวลาจริง เปลี่ยน DOM เก้าครั้งต่อการวิ่งหนึ่งรอบ ยอดสุดท้ายถูกต้อง
- ปรับชุดทดสอบเดิมให้ตรงกับสีและข้อความ V3.2.1 สคริปต์ไอคอน ช่วงแสดงการ์ดปีใหม่ เวอร์ชันแคช และฐานคำนวณสถิติกะที่จับเวลา ตรวจสูตรเดิมครบ ไม่ได้เปลี่ยนสูตรหรือสิทธิ์ผู้ใช้
- ยังไม่ได้ทดสอบมือถือจริงหรือซิงก์กับบัญชีจริง ไม่มี merge หรือ deploy คง release marker และ service worker ที่ V3.2.1 รอตรวจบนมือถือและจัดการเวอร์ชันพร้อมกันเมื่ออนุมัติปล่อยรุ่น

### 24 ธันวาคม 2569 · V3.2.2 จดไวรายการเดียวและฟิลเตอร์ถนอมสายตา

- สาขา `hotfix/v3.2.2-history-edit-btn` ต่อจาก `e7f44a3` ใช้ Roadmap `51f80028` และ Design System `fe86043d` ดู commit ของงานนี้ด้วย `git log -1 -- docs/VROOMI_LIFE.md`
- แก้ `scripts/life-preview-ui.js` และ `public/vroomi-life.css` ให้ Eye Shield คงโทนสีและความสว่าง ส่วนการลดการเคลื่อนไหวตามระบบจะหยุดทั้งกราฟและตัวเลข สร้าง `public/vroomi-life-app.js`, `public/vroomi-life-app.css` และ `src/staging-life-bundle.js` ใหม่ ใน `public/index.html` เปลี่ยนเฉพาะ CSP และ SRI
- รายการเดียวใช้ทางบันทึกเดียวกับชุดเสียง ปิดจดไวเมื่อเขียนสำเร็จ เลื่อนกลับมาที่ยอด รอ 260 ms หลังหยุดเลื่อน แล้วแสดงผลต่างและหมุนตัวเลข 850 ms ปุ่มเลิกทำอยู่ด้านล่าง 5 วินาที บันทึกรับเลือกผ่าน อื่นๆ → รายรับ · รายได้เสริม ใช้ประเภท income เดิม การออมในวงเงินที่กันไว้ขยับเฉพาะยอดที่เปลี่ยน ยอดรูดบัตรยังเป็นเพียงรายการช่วยจำ
- Chromium 158 ข้อมูลจำลองที่ 320–430px ตรวจ Light, Dark, Eye Shield และการลดการเคลื่อนไหวพร้อมเปิด Eye Shield ด้วย `tests/v31c-life-guide.browser.py` และ `tests/v32-life-quick-log.browser.py` ตรวจกราฟ 320 ms หน่วงทีละ 15 ms ยอดระหว่างวิ่งและหลังเลิกทำ รวมทั้งการปิดจดไวและปุ่มไม่ทับกัน ทดสอบเพิ่มที่ 320px ฟอนต์ 118% เมื่อพื้นที่จัดเก็บเต็มยังคงข้อมูลให้ลองใหม่ได้ และเมื่อเลิกทำยอดออมแล้วรายการเดิมอยู่ครบ
- ปรับ `tests/browser-regression.py` ให้ตรวจ SVG ปฏิทินคู่ชื่อเดือนและรับไฟล์ EV รุ่นเดิมผ่าน `--v301-ev` จาก `fb561bb:public/ev-charge-calc.js` เพื่อทดสอบอัปเกรดด้วย SRI ของรุ่นนั้น ตรวจแก้รายการเดิมจากปฏิทินและประวัติรายวันด้วย Smart Shift ทั้งไม่มีกะ เปิดกะ และรอสรุป
- ผลในเครื่องผ่าน CSP/SRI, TRUST-002 27/27, TRUST-003 59/59, Quick Log 13/13, Life 9/9, Accounting 25/25, Life Browser 20/20, Frontend 172/172, คู่มือและกราฟ 9/9, จดไว 10/10, Smart Shift 13/13 และ browser-regression 26/26 ชุด Node อื่น, SQLite ในเครื่อง, Plus/EV และ Python Playwright ที่เหลือผ่านด้วย
- ไม่แก้สูตรหรือไฟล์ต้องห้าม ไม่มี merge หรือ deploy ยังไม่ได้ทดสอบอุปกรณ์จริง ก่อนปล่อยให้ตรวจจังหวะปิดแป้นพิมพ์และการเลื่อนบนมือถือจริง
