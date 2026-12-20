# Vroomi V3.0.4 Smart Car Care

สำหรับ Antigravity ทดสอบ Staging เท่านั้น ใช้ข้อมูลสมมติและบัญชีทดสอบแยกสองเครื่อง ห้ามนำข้อมูลลูกค้าจริงมาใช้

ฐาน `f3505f8d8f4c41d61aa242cb62cb6c9869b1598f` จาก main บน branch `feature/v3.0.4-smart-car-care` อ้างอิง AGENTS, Roadmap และ Design System วันที่ 12 ธันวาคม 2569 รวมถึง TRUST Sprint 01 และ Plus Sprint 02 ใช้สัญลักษณ์เดิมใน `public/icons/icon-warranty-shield.webp` ซึ่งมีในรายการเก็บออฟไลน์แล้ว

## ก่อนปล่อย Staging

ใช้ checkout สะอาดที่ติดตั้ง dependencies ของโปรเจกต์แล้ว พร้อม Node 24, Playwright สำหรับ Node และ Python และ Chromium ในเครื่อง ตั้งค่า EXPECTED_SHA ตามที่ส่งมอบ ตรวจว่า Cloudflare ชี้ไปบัญชีทดสอบตามปกติและไม่มีการเปลี่ยนแปลงฐานข้อมูลหรือการผูกบริการใหม่ หยุดทันทีถ้าชื่อปลายทางไม่ตรง

```bash
set -eu
: "${EXPECTED_SHA:?Use the full reviewed commit from the CEO handoff}"
branch=feature/v3.0.4-smart-car-care
base=f3505f8d8f4c41d61aa242cb62cb6c9869b1598f
test -z "$(git status --porcelain)"
git fetch origin "$branch:refs/remotes/origin/$branch"
git switch "$branch" || git switch --track -c "$branch" "origin/$branch"
test "$(git branch --show-current)" = "$branch"
test "$(git rev-parse HEAD)" = "$EXPECTED_SHA"
test "$(git rev-parse "origin/$branch")" = "$EXPECTED_SHA"
test "$(git rev-parse HEAD^)" = "$base"
git diff --name-status "$base" HEAD
git diff --exit-code "$base" HEAD -- src wrangler.toml migrations schema.sql
node tests/check-inline-csp.mjs
node --test tests/{smart-car-care,ai-scan,ev-charge-calc}.test.mjs
node --test tests/{frontend-v3,ev-charge-calc,plus-phase1}.browser.test.mjs
python tests/odometer-manual-sync.browser.py
python tests/smart-car-care.browser.py
python tests/smart-shift.browser.py
python tests/time-planner.py
for f in tests/trust*.test.mjs; do node "$f"; done
for f in tests/*sqlite*.py; do python "$f"; done
test -z "$(git status --porcelain)"
npx wrangler deploy --env staging --dry-run
```

ตรวจผล dry-run ว่าเป็น `vroomi-app-staging` และ `vroomi-db-staging` ใช้ `src/staging.js` และ TrialLedger เดิมเท่านั้น หากจำเป็นให้ลงชื่อเข้าก่อนรันชุดคำสั่งถัดไป รันใน Bash แยกเพื่อออกจากระบบทันทีที่จบ

```bash
(
  set -eu
  trap 'npx wrangler logout' EXIT
  test "$(git branch --show-current)" = feature/v3.0.4-smart-car-care
  test "$(git rev-parse HEAD)" = "${EXPECTED_SHA:?}"
  test -z "$(git status --porcelain)"
  npx wrangler deploy --env staging
)
```

## ตรวจรับที่ https://vroomi-app-staging.peet2208.workers.dev/

1. ตรวจรุ่น V3.0.4 และเก็บ Version ID ของ Staging เปิดเครื่องมือ → ดูแลรถของฉัน → ดูแลรถ ต้องไม่มีการ์ดใหม่แทรกในจดวันนี้ ลองเครื่องเล็ก 320/360/390/430 ทั้งกลางวัน กลางคืน ถนอมสายตา ตัวอักษรปกติ กลาง ใหญ่ ตรวจคีย์บอร์ด วันภาษาไทย การเลื่อน ฟอร์มและปุ่มเมื่อขยายตัวอักษร
2. เปิดข้อมูลเดิมก่อนอัปเดต ตรวจน้ำมันเครื่อง ยาง รอบที่ตั้งเอง เอกสาร 4 ช่อง ป้ายแจ้งเตือน เกณฑ์รถยนต์และมอเตอร์ไซค์ รวม EV และถังแก๊ส การเริ่มนับใหม่ต้องคงอยู่หลังโหลดซ้ำ
3. สมุดเติมที่ 50,100 กับเลขเปิดกะ 50,000 ต้องแยกกัน เลือกใช้หน้าปัดแล้วกดยกเลิกก่อน จากนั้นยืนยัน 50,100 และกรอกระยะครั้งก่อน 48,000 จดกะเอง 40 กม. ต้องเห็น 50,140 ในดูแลรถและ 50,040 ในกะ ใช้เลขจบกะ 50,200 ต้องได้ 50,200 ตรวจ Smart Shift ข้ามวัน ยกเลิก ร่างค้าง แก้กะเก่า รายจ่ายด่วน และการเติมระหว่างกะ
4. เพิ่มรายการทั้งระยะและวัน ตรวจสิ่งที่ถึงก่อน กดทำแล้ว จดราคาและหมายเหตุ แก้ไข ลบ ดูประวัติหลังปิดเน็ตและเปิดใหม่ สำรองและกู้คืนในโปรไฟล์เปล่า เปลี่ยนรถตรวจประวัติคันเดิมและตั้งเลขเปิดกะของคันใหม่ในตั้งค่ารถด้วย
5. ทดสอบวารันตีตัวรถ แบตเตอรี่ มอเตอร์ กำหนดเอง เฉพาะวัน เฉพาะเลขสิ้นสุด ทั้งคู่ และไม่จำกัดระยะทาง ตัวเลขอิงเงื่อนไขที่คนขับกรอก ห้ามตีความเป็นการยืนยันสิทธิ์เคลม
6. ตรวจแผน Plus ในช่วง 30/60/90 วัน รวมวันพัก ต้องมีวันขับอย่างน้อย 7 วันครอบคลุมอย่างน้อย 14 วันใน 30 วันล่าสุด จึงประมาณวันจากระยะได้ กรณีข้อมูลน้อยให้ใช้วันที่กรอกเท่านั้น ทดสอบงบว่างกับ 0 แยกกัน ยอดกระปุก 120.50 บาท ครบวันนี้ 200 พรุ่งนี้ 100 ต้องขาดรวม 179.50 เตรียมวันนี้ 79.50 และพรุ่งนี้ 100 บาท เปรียบเทียบกำไร ค่าเสื่อมและกระปุกก่อนหลัง ต้องไม่ลงบัญชีซ้ำ
7. บัญชีเดียวสองเครื่อง เพิ่มต่างรายการขณะเครื่องหนึ่งออฟไลน์ เชื่อมใหม่ตรวจทั้งสองเครื่อง ทดสอบแก้รายการเดียวกันและการลบพร้อมกัน ตรวจแยกบัญชี A/B และผู้ใช้ทั่วไป หมดช่วงทดลองหรือหมด Plus ต้องยังเปิด แก้ ลบประวัติได้ ตรวจ Console และ CSP
8. ส่งผลตามข้อพร้อมภาพ หน้าจอจริง รุ่นเบราว์เซอร์ SHA และ Version ID ให้ CEO หยุดที่ Staging หากพบปัญหาให้แจ้งก่อนย้อนรุ่น ห้าม merge หรือ deploy Production

## ขอบเขตผลทดสอบ

รอบพัฒนาใช้ Chromium และข้อมูลจำลองในเครื่อง รวมการจำลองสองเครื่องด้วย mergeSyncPayload ของโครงการ การทดสอบเครือข่ายจริงและมือถือจริงเป็นงาน Staging ด้านบน ระยะทางประเมินตามข้อมูลที่จด งบคิดเฉพาะนัดถัดไปแต่ละรายการ ไม่มีการหักเงินหรือแจ้งเตือนนอกแอป

ชุด Plus เก่า 001–003 มีข้อเปรียบเทียบข้อความสองข้อที่ต่างจาก d78f1c61 และรูปแบบค้นหาต้นสคริปต์หนึ่งข้อที่ไม่ตรงกับโค้ดตั้งแต่ฐาน f3505f8 ผลเท่ากันทั้งฐานและรุ่นนี้ 106/109 คงชุดเดิมไว้ ตรวจส่วน migrateExistingData, updateTodayCalc, aggregateByDay และ readPocket ถึง pocketState เทียบกับ f3505f8 แล้วตรงกันทุกไบต์ ตรวจไวยากรณ์จริงด้วย check-inline-csp และทดสอบ Plus ผ่าน Chromium แยกต่างหาก
