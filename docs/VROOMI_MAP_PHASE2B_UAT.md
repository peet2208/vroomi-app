# Driver Essentials • Phase 2B • Antigravity Staging UAT

ส่งมอบเฉพาะ feature/vroomi-map-phase2b ฐานย้อนกลับ 2145a6bfc70dacab000476a5151d656df611b461 เก็บ Phase 2A ไว้ตามเดิม ห้าม merge เข้า main, deploy Production, แก้ Worker, D1, Secrets, หน้าแรก หรือ Release B ใช้ Workers Free เท่านั้น

## ตรวจและปล่อยเฉพาะ Staging

ใช้ checkout สะอาดและกำหนด EXPECTED_SHA จากรายงานส่งมอบ ใช้ Wrangler ของโปรเจกต์ที่ติดตั้งอยู่แล้ว หากไม่มี Playwright หรือ Leaflet ในเครื่อง ให้ติดตั้งในโฟลเดอร์ชั่วคราวนอก repo ตามตัวอย่าง ใช้ Chromium ที่มีอยู่ผ่าน VROOMI_CHROME ได้

```bash
set -eu
: "${EXPECTED_SHA:?Set EXPECTED_SHA to the full approved commit from Codex}"
test -z "$(git status --porcelain)"
git fetch origin feature/vroomi-map-phase2b:refs/remotes/origin/feature/vroomi-map-phase2b
git switch feature/vroomi-map-phase2b
git merge --ff-only origin/feature/vroomi-map-phase2b
test "$(git rev-parse HEAD)" = "$EXPECTED_SHA"
git diff --name-status 2145a6b HEAD
node tests/check-inline-csp.mjs
node --test tests/map.test.mjs tests/map-tools.test.mjs tests/map-places.test.mjs
qa=$(mktemp -d)
npm install --prefix "$qa" --no-audit --no-fund playwright leaflet@1.9.4
if [ -z "${VROOMI_CHROME:-}" ]; then "$qa/node_modules/.bin/playwright" install chromium; fi
VROOMI_PLAYWRIGHT="$qa/node_modules/playwright/index.mjs" LEAFLET_DIST="$qa/node_modules/leaflet/dist" node tests/map.browser.mjs
npx wrangler deploy --env staging --dry-run
```

ตรวจผลว่าเป็น vroomi-app-staging, vroomi-db-staging และ TrialLedger เดิมเท่านั้น เมื่อผ่านแล้วรันใน subshell ที่มีสิทธิ์ Staging

```bash
(
 set -eu
 test "$(git branch --show-current)" = feature/vroomi-map-phase2b
 test "$(git rev-parse HEAD)" = "${EXPECTED_SHA:?missing SHA}"
 test -z "$(git status --porcelain)"
 trap 'npx wrangler logout' EXIT
 npx wrangler deploy --env staging
)
```

## ข้อมูลและวิธีควบคุม

- ฐานข้อมูลสถานที่ public/data/places/bkk.geojson เผยแพร่ภายใต้ ODbL 1.0 © OpenStreetMap contributors https://www.openstreetmap.org/copyright จาก https://download.bbbike.org/osm/bbbike/Bangkok/Bangkok.osm.pbf ไฟล์ต้นทางวันที่ 19 ธ.ค. 2569 ตรวจข้อมูลเมื่อ 21 ธ.ค. 2569 ไม่ได้สำรวจหน้างาน
- คัด 25 จุดจาก OSM ตามรหัสที่ระบุใน scripts/map-places.py เฉพาะกรุงเทพฯ และปริมณฑล ไม่ใช่ผลการค้นหาทุกสถานที่ พิกัด node ตรงจากข้อมูล ส่วน way ใช้กลางกรอบพื้นที่และอาจไม่ใช่ทางเข้า กรณีไม่ระบุ access ห้ามสรุปว่าเข้าฟรีหรือเข้าได้ทุกคน
- GeoJSON FeatureCollection มี enabled และ categories (charge, fuel, toilets, parking, rest) เปิดเฉพาะ boolean true ทั้งสองระดับ ส่วน UI เริ่มปิดทุกหมวด Feature ใช้ Point [longitude,latitude] และ properties.osm, category, name, checked_at, opening_hours, fee, access ค่าไม่ทราบใช้ null ข้อมูลโซนแพลตฟอร์มยังเป็นตัวอย่างทั้งหมด
- ปิดชุดโดยตั้ง enabled เป็น false หรือปิดหมวดด้วย categories.charge เป็นต้น แล้ว deploy static asset ตามสิทธิ์ที่ได้รับ หน้าเปิดอยู่ตรวจซ้ำทุก 30 วินาทีเมื่อมีหมวดทำงานหรือเปิดแผง และเมื่อกลับเข้าหน้า ล้างแผนที่สาธารณะเมื่อโหลดล้มเหลว หมุดที่ผู้ใช้บันทึกเองยังอยู่
- ใช้ Python และ osmium 4.4.0 สร้างซ้ำด้วย `python scripts/map-places.py /path/to/Bangkok.osm.pbf 2026-12-21 > /tmp/bkk.geojson` แล้วเปรียบเทียบก่อนเปลี่ยนไฟล์จริง ตรวจ hash, รายการ, สิทธิ์เข้าใช้ และวันที่ใหม่หาก snapshot เปลี่ยน ห้ามเขียนทับสวิตช์ที่ปิดอยู่โดยไม่ตรวจสอบ ไม่ต้องดาวน์โหลด PBF ตอน deploy

## ตรวจ Live หลัง logout

1. เปิด https://vroomi-app-staging.peet2208.workers.dev/map และ /map.html ตรวจ attribution, CSP, SRI, console และ /data/places/bkk.geojson ว่า no-store ตรวจหน้าแรกไม่มี Leaflet
2. ใช้มือถือ 320/360/390/430 px ทั้ง Light, Dark, Eye Shield และฟอนต์ 118% ตรวจปุ่ม GPS, ชั้นข้อมูล, ดูทั้งโซน และใกล้ฉันในแนวตั้งจอสั้นและเมื่อเปิดแผง
3. ไม่ขอ GPS อัตโนมัติ เปิดใกล้ฉันโดยใช้กลางแผนที่ หมุดที่เลือก และ GPS ขณะจอดปลอดภัย ทดสอบปฏิเสธสิทธิ์ เรียงระยะเส้นตรง เลือกทีละหมวด แตะซ้ำปิด ตรวจชื่อ รหัสอ้างอิง ชั่วโมง ค่าบริการ และวันตรวจ แผนที่จำกัด 36 หมุดสาธารณะในจอ รายการดูเพิ่มได้
4. ทดสอบดูบนแผนที่ ยกเลิกและยืนยัน Google Maps ด้วยปลายทางสาธารณะ บันทึกเป็นจุดส่วนตัว รีโหลด แก้ไข ลบ ตรวจว่าไม่ส่งพิกัดเข้า Vroomi และไม่บันทึกตำแหน่งอัตโนมัติ ตรวจสวิตช์ปิดด้วย fixture ในเครื่องเท่านั้น
5. กรอก 12 กม. 30 นาที รถน้ำมัน 3 บาท/กม. ค่าเวลา 100 บาท/ชม. ค่าเพิ่ม 0 ยอดงาน 150 ต้องได้ 36 + 50 = 86 เหลือ 64 บาท ตรวจค่าติดลบ เว้นช่องคาดการณ์ และจดจำแยกสองค่า รีโหลดแล้วล้างค่าที่จำ เฉพาะ vroomi_map_rates_v1
6. รายงาน SHA, Staging Worker Version ID, ผลตรวจและข้อจำกัดต่อ CEO ไม่ส่งภาพพิกัดส่วนตัว ห้ามปล่อย Production
