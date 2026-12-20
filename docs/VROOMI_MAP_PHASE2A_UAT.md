# Vroomi Map Phase 2A • Antigravity Staging UAT

ใช้เฉพาะ branch `feature/vroomi-map-phase2a` บน peet2208/vroomi-app ตรวจ SHA ตรงกับรายงานส่งมอบก่อนทำงาน ใช้ Phase 1 ที่ `1a92c4a2a61ab799e4be709d63ca0118650d3b14` เป็นฐานย้อนกลับโดยไม่เขียนทับประวัติ Git

## ก่อนทดสอบ

ใช้ working tree สะอาดและข้อมูลสมมติเท่านั้น ตรวจให้แน่ใจว่า Wrangler ใช้ Workers Free, vroomi-app-staging, ฐานข้อมูล Staging และ TrialLedger เดิม ห้ามเปลี่ยน schema, secret, payment, main หรือ Production ใช้ Playwright และ Leaflet 1.9.4 จากชุดทดสอบภายนอกได้โดยกำหนด VROOMI_PLAYWRIGHT เป็น path ของ entry module และ LEAFLET_DIST เป็น path ของ dist พร้อมตั้ง VROOMI_CHROME เป็น path ของ Chromium ถ้าจำเป็น

```sh
set -eu
test -z "$(git status --porcelain)"
git fetch origin feature/vroomi-map-phase2a
git switch feature/vroomi-map-phase2a
git merge --ff-only origin/feature/vroomi-map-phase2a
test "$(git rev-parse HEAD)" = "${EXPECTED_SHA:?Set EXPECTED_SHA from the handoff}"
git diff --name-status 1a92c4a HEAD
node tests/check-inline-csp.mjs
node --test tests/map.test.mjs tests/map-tools.test.mjs
node tests/map.browser.mjs
npx wrangler deploy --env staging --dry-run
```

ตรวจผล dry-run และสิทธิ์ Staging ก่อนรันส่วนนี้ใน shell แยกที่ลงชื่อเข้าใช้แล้ว

```sh
set -eu
trap 'npx wrangler logout' EXIT
test "$(git rev-parse HEAD)" = "${EXPECTED_SHA:?Set EXPECTED_SHA from the handoff}"
test "$(git branch --show-current)" = feature/vroomi-map-phase2a
test -z "$(git status --porcelain)"
npx wrangler deploy --env staging
```

## ตรวจรับบนเครื่องจริงรอบเดียว

1. เปิด https://vroomi-app-staging.peet2208.workers.dev/map และ /map.html ตรวจ JS, CSP, SRI, ฟอนต์และภาพ OSM พร้อมเครดิต ตรวจหน้าแรกไม่มี Leaflet และไม่มีการเปลี่ยน Release B
2. เปิด 320/360/390/430 px ทั้งสว่าง มืด ถนอมสายตา และตัวอักษรใหญ่ ทดสอบย่อขยายแถบ URL, รอยบาก, คีย์บอร์ด, TalkBack หรือ VoiceOver ขยายและย่อแผงด้วยการแตะและลาก ตรวจว่าปุ่มไม่ทับเครดิต
3. เมื่อจอดรถแล้ว เปิดหน้าใหม่โดยไม่อนุญาต GPS ล่วงหน้า ต้องไม่ร้องขอสิทธิ์เอง แตะค้างและแตะปกติ ทดสอบอนุญาต ปฏิเสธ และหมดเวลา ตรวจว่าไม่มีพิกัดส่งไป Vroomi หรือ D1 ภาพ OSM เปิดเผยบริเวณที่ดูแก่ผู้ให้บริการ
4. เลือกครบ 4 แพลตฟอร์ม หมุดและมุมมองต้องคงเดิม ตรวจป้ายข้อมูลจำลองและชั้นข้อมูล 3 ชุด ทดสอบปิดโซนและหมดอายุด้วย fixture ในเครื่องเท่านั้น ตัวอย่างหมดอายุ 20 มี.ค. 2570 เวลาไทย ระบบตรวจใหม่ทุก 30 วินาทีเฉพาะหน้าเปิด และเมื่อกลับเข้าหน้า
5. เพิ่ม แก้ ลบหมุดสมมติและเปิดหน้าใหม่ จุดเก็บแยกตามเบราว์เซอร์และ origin ผู้ใช้โปรไฟล์เดียวกันมองเห็นได้ ทดสอบปิดสิทธิ์จัดเก็บ ต้องแจ้งข้อผิดพลาด ยกเลิกนำทางต้องไม่ส่งพิกัด เมื่อยืนยันตรวจการเปิด Google Maps ด้วยปลายทางสมมติ
6. กรอก 12 กม. 30 นาที 3 บาท/กม. 100 บาท/ชม. และค่าเพิ่ม 20 บาท ต้องเห็น 56 + 50 = 106 บาท ตรวจล้างค่าและเลขติดลบ
7. ส่ง SHA, Staging Version ID, URL, รุ่นมือถือ, ภาพหน้าจอที่ไม่มีข้อมูลส่วนตัว และข้อผิดพลาดกลับ CEO ห้ามปล่อย Production หากต้องย้อนกลับให้ใช้ clean worktree ที่ SHA Phase 1 ตรวจ dry-run แล้ว deploy เฉพาะ Staging ภายใต้สิทธิ์ที่ได้รับ ห้าม force-push
