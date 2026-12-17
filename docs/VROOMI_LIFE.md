# Vroomi Life · V3.1a · Local UAT only

## LIFE-00 · 17 ธันวาคม 2569

- ตรวจ GitHub แบบอ่านอย่างเดียวหลัง git fetch ติด DNS เครื่องเดิมอยู่ที่ feature/vroomi-v3-on-v252 (3d33e46) จึงแยก working copy ใหม่ ไม่มีสาขา Life เดิมทั้งในเครื่องและบน GitHub
- ฐาน origin/main 43e24343894ed4fcf195038a1717b4e8c338a329 รวม Release A (2d981864) และแพตช์เลขไมล์กับสรุปยอดแล้ว ยึดประวัติการปล่อยจริงเป็นหลักฐานของ V3 ไม่ถือว่าแพตช์ทุกตัวผ่าน UAT
- ไม่มี ref ชื่อ Release B โดยตรง เอกสาร VROOMI_PLUS_PHASE1_HANDOFF ระบุ feature/v3-smart-pocket-ux-polish ที่ปัจจุบันเป็น 4b1516170c94a60c1fbccf9b939210467bceaee7 ส่วน feature/v3-ai-scan-tax-fields เป็น 4a9572acb46d615f5ebde70f4ce88d0d95672bd0 และ Plus Engine 6bdaa7eaa9f83def5034b55896d59040ad3156bf ใช้ตรวจการเปลี่ยนแปลงเท่านั้น
- ตรวจ SHA ของ commit, tree และ blobs ในสำเนา shallow แบบ sparse ผ่าน GitHub ยกเว้น public/vroomi-guide.mp4 ที่ตัวเชื่อมต่อส่งไฟล์ใหญ่ไม่ได้ คง Git entry เดิมไว้ ไม่ทดสอบการเล่นวิดีโอ สำเนานี้ใช้พัฒนาในเครื่องเท่านั้น
- package.json ไม่มี test script ใช้ Node 24 กับ tests/*.test.mjs, CSP checker และ SQLite บน Python 3.12 ผลก่อนแก้ Node 73/74 ระดับ runner ข้อที่ตกคือ PLUS-001 quick save / backup merge / sync ตรวจตัวโค้ดกับ d78f1c6 (27/28) ส่วน PLUS-002 35/35, PLUS-003 44/44, TRUST-003 58/58, SQLite 44/44 และ CSP ผ่าน กำลังวัดสองชุด browser เดิมกับฐานเดียวกัน เก็บผลเปรียบเทียบใน LIFE-D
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
