# Vroomi — CEO Master Handover | 12 ธ.ค. 2569
**ส่งต่อ CEO / Google Antigravity วันที่ 13 ธ.ค. 2569 • Production LOCKED 🔒 • ยังไม่อนุมัติ Deploy**

**Branch อ้างอิง:** **D** = [`docs/ceo-inventory-and-driver-tips`](https://github.com/peet2208/vroomi-app/tree/docs/ceo-inventory-and-driver-tips) (สร้าง 3 ไฟล์/3 Commits), **F** = [`feature/care-draft-and-v254-runbook`](https://github.com/peet2208/vroomi-app/tree/feature/care-draft-and-v254-runbook) (แตกจาก D; เพิ่ม/แก้ 8 ไฟล์ โดยหนึ่งในนั้นคือเอกสารฉบับนี้). **ตารางแสดง SHA ย่อ คลิกเพื่อดู SHA เต็ม**. ห้ามแก้ `main`, `backup/v2.5.2-production`, `patch/v2.5.3-monthly-summary` ในชุดงานนี้

## สารบัญไฟล์ที่ส่งมอบ
| Branch | ไฟล์ | Commit SHA | ใช้ทำอะไร |
|---|---|---|---|
| D | [`docs/FEATURE_INVENTORY.md`](./FEATURE_INVENTORY.md) | [`2faddbf2f7`](https://github.com/peet2208/vroomi-app/commit/2faddbf2f789c9e566c149bf238279e73805b2e3) | สารบัญฟีเจอร์และสถานะ V2/V3 |
| D | [`docs/BACKLOG_ACTIVATION_2027.md`](./BACKLOG_ACTIVATION_2027.md) | [`ef7b41d89f`](https://github.com/peet2208/vroomi-app/commit/ef7b41d89fe1b46dc0f58a9b48bc8273aa009ffd) | มติ SW-001–007, KPI และ First-Log |
| D | [`public/data/driver-tips.json`](../public/data/driver-tips.json) | [`3192244497`](https://github.com/peet2208/vroomi-app/commit/319224449785e21d6c3dc4c9ea4aa59ff3a3bc94) | ทริคคนขับ 30 ข้อ (ยังไม่ผูกหน้า UI) |
| F | [`public/vroomi-care.html`](../public/vroomi-care.html) | [`bf4c4dfd96`](https://github.com/peet2208/vroomi-app/commit/bf4c4dfd9679b0ad5f109554795caa3b2e4c34f7) | หน้า Care สาธิต รอ AIA อนุมัติ |
| F | [`docs/ANTIGRAVITY_RUNBOOK_V254.md`](./ANTIGRAVITY_RUNBOOK_V254.md) | [`315f12c64b`](https://github.com/peet2208/vroomi-app/commit/315f12c64bf797315a418140785f0adc839b7f00) | คู่มือ P0 Hotfix 5 QA, CSP/SW, Chrome UAT, Merge |
| F | [`public/data/hotspots.json`](../public/data/hotspots.json) | [`12db4c8b77`](https://github.com/peet2208/vroomi-app/commit/12db4c8b77a861646b7b710ed9981dd638bef00e) | สนามบิน BKK/DMK, สถานที่ 4 แห่ง, คำเตือนแหล่งข้อมูล; commit แรก 197902ed |
| F | [`scripts/update-hotspots.mjs`](../scripts/update-hotspots.mjs) | [`7a56c846ce`](https://github.com/peet2208/vroomi-app/commit/7a56c846ce30550ff59ff5086b39be920e161c4f) | Preserve metadata/สถานที่; รองรับ dry-run |
| F | [`docs/D1_QUOTA_MONITORING.md`](./D1_QUOTA_MONITORING.md) | [`e608aa9112`](https://github.com/peet2208/vroomi-app/commit/e608aa911201b83f2e61e3d02e1d335a8f6122bb) | D1 Free 50/75/90%, SQL Read-only, fallback |
| F | [`docs/CARE_AIA_COMPLIANCE_CHECKLIST.md`](./CARE_AIA_COMPLIANCE_CHECKLIST.md) | [`14dd89b4a1`](https://github.com/peet2208/vroomi-app/commit/14dd89b4a1710d60ceaf6820abcddb3f70419d07) | AIA ม.79/2, ผลิตภัณฑ์, LINE OA, PDPA |
| F | [`docs/DRIVER_INTERVIEW_GUIDE_30.md`](./DRIVER_INTERVIEW_GUIDE_30.md) | [`39ce12eae3`](https://github.com/peet2208/vroomi-app/commit/39ce12eae3c3920d77087f034f2f44bda084c48c) | สัมภาษณ์สมัครใจ 30 คน, คำถาม 7 ข้อ, Backlog |
| F | **`docs/CEO_MASTER_HANDOVER_2026_12_12.md` (ไฟล์นี้)** | **ดู Commit history ของไฟล์นี้*** | ใบสรุปส่งต่อ CEO/Antigravity |

*Commit SHA ของไฟล์นี้จะเกิดหลัง GitHub บันทึกเนื้อหา จึงไม่ฝัง SHA ของตัวเองใน Commit เดียวกัน; ให้ดู [ประวัติ Commits ของไฟล์](https://github.com/peet2208/vroomi-app/commits/feature/care-draft-and-v254-runbook/docs/CEO_MASTER_HANDOVER_2026_12_12.md) และรายงานส่งมอบ. `hotspots.json` มี **2 Commits**: [`197902ed`](https://github.com/peet2208/vroomi-app/commit/197902edecb79dfd5e657dda2882897d3c312d19) เพิ่มข้อมูล และ [`12db4c8b`](https://github.com/peet2208/vroomi-app/commit/12db4c8b77a861646b7b710ed9981dd638bef00e) แก้ที่อยู่ QSNCC (ตารางใช้ SHA ล่าสุด)

## ลำดับปฏิบัติ 13 ธ.ค. 2569 (หาก CEO อนุญาตให้เริ่มรอบพัฒนาใหม่)
1. **P0 — V2.5.4 มาก่อน:** ให้ Antigravity อ่าน [`docs/ANTIGRAVITY_RUNBOOK_V254.md`](./ANTIGRAVITY_RUNBOOK_V254.md) และ `AGENTS.md` **ก่อนแตะโค้ด**; ตรวจสิทธิ์และ Auto-deploy แล้วจึงสร้าง **`patch/v2.5.4-qa-hotfix` จาก `patch/v2.5.3-monthly-summary`** เฉพาะเมื่อ CEO อนุมัติให้ทำบน Branch ใหม่นั้นแยกต่างหาก
2. **แก้ QA 5 รายการ + Regression:** วันที่ค้างเวลาแก้กะ; ปุ่มล้างวันที่ค้าง; Eye Shield 6 ปุ่ม; ลบกะเดียว + Undo 5 วินาที; ตัวเลข 0/160ms/คำเตือน. **คำนวณ CSP SHA-256 ใหม่**, เพิ่ม SW cache version, ทดสอบ Chrome Desktop/Mobile/ข้ามเดือน/ย้อนกลับ/Sync/ข้อมูลเก่า; รายงาน PASS/FAIL จริง ไม่ Deploy
3. **ค่อยวางแผนรวม V3:** หลัง P0 ผ่านเท่านั้น สร้าง Integration Branch จาก `feature/vroomi-v3-driver-tools` **เมื่อได้สิทธิ์ใหม่**; รวมสาย V2.5.3 + V2.5.4 แบบแก้ Conflict ทีละจุด (ห้ามคัดลอก `index.html` ทับทั้งไฟล์) และทดสอบ **สรุปรายเดือน, Trust/Plus, เครื่องมือคนขับ, Offline/Undo** ก่อนเสนอ PR/CEO
4. **งานคู่ขนานที่ยังไม่เปิดจริง:** Care รอ AIA/คปภ./ใบอนุญาต/PDPA; สนามบินเป็นข้อมูลอ้างอิงฤดูกาล **ไม่ใช่เที่ยวบินสด** และกิจกรรมต้องยืนยันวันเวลา; D1 Monitoring เป็น **สเปก** ยังไม่เปิด Alert; คลังทริคยังไม่ผูก UI; สัมภาษณ์ **30 คนเป็นเป้าหมาย** ยังไม่ใช่ผลสำรวจจริง

**Release gate:** Risk & Audit + isolated Staging UAT + CEO อนุมัติ **Merge/Deploy แยกเป็นลายลักษณ์อักษร**. ไม่แก้ Branch ต้องห้าม, ไม่แก้ `public/index.html` ในงานจัดทำเอกสารนี้, ไม่กระทบผู้ใช้ Production, ไม่ Migration, ไม่ส่ง Google Sync email ไปทำการตลาด. **Production LOCKED จนกว่าจะมีคำสั่งใหม่**
