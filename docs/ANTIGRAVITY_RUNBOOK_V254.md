# Vroomi V2.5.4 — Google Antigravity Execution Runbook
**ส่งมอบเพื่อให้ลงมือวันที่ 13 ธันวาคม 2569 (Asia/Bangkok) | เอกสารแผนปฏิบัติการเท่านั้น | Production LOCKED**

> **สำคัญ:** การ Commit ไฟล์ Runbook นี้ **ไม่ได้** อนุมัติให้แก้โค้ด V2.5.4 วันนี้ หรืออนุมัติ Merge/Deploy/Production Migration. Antigravity ต้องตรวจคำสั่ง CEO ที่มีผล ณ วันลงมือก่อนเริ่ม; ถ้าไม่มีสิทธิ์แก้ Branch Hotfix ให้หยุดที่โหมดเตรียมแผน. ห้ามแก้ `main`, `backup/v2.5.2-production`, `patch/v2.5.3-monthly-summary` หรือ Branch V3 ที่ล็อกไว้ และห้ามแก้ `public/index.html` **ในงานเอกสารรอบปัจจุบัน**.

## 0) ขอบเขตและหลักฐานต้นทาง (ตรวจวันที่ 12 ธ.ค. 2569)
| รายการ | หลักฐาน/ข้อกำหนด |
|---|---|
| Repository | `peet2208/vroomi-app` |
| ฐาน V2.5.2 Production backup | `backup/v2.5.2-production` @ `ecfc4d4b9fe3c62c6e8d4ca5bcfc98f429bb1490` — **ห้ามแก้** |
| Patch V2.5.3 | `patch/v2.5.3-monthly-summary` @ `c5b50b920f9519433951e203ea9c927e7cb3cb68` — **ห้ามแก้** |
| V3 Driver Tools | `feature/vroomi-v3-driver-tools` @ `7824a98c5e76a1962dda8a622b0575322fea3b65` ในการตรวจ 12 ธ.ค. — ยังไม่รวม Patch V2.5.3 โดยอัตโนมัติ |
| เป้าหมาย Hotfix ในอนาคต | **สร้างใหม่** `patch/v2.5.4-qa-hotfix` จาก `patch/v2.5.3-monthly-summary` โดยตรงเท่านั้น |
| ไฟล์ที่คาดว่า Hotfix ต้องเปลี่ยน | `public/index.html`, `public/sw.js`, เพิ่ม/แก้ `tests/browser-regression.py` และ test ที่จำเป็น **เฉพาะบน Branch Hotfix ใหม่เมื่อได้รับสิทธิ์** |
| กฎสำคัญ | งาน Hotfix 5 ประเด็น, ไม่ตัดสิทธิ์ใช้ฟรี, ไม่กระทบ snapshot ต้นทุนเก่า, ไม่รีเซ็ต/ล้างข้อมูล, ไม่ใช้ DB Production, ไม่ Deploy |

**หมายเหตุ:** เอกสารนี้อ้างโค้ด V2.5.3 ที่อ่านจาก GitHub จริง โดยพบ `startEditRecord`, `__VROOMI_SYNC_DATE_TRIGGERS__`, `#vdp-btn-clear`, `#vroomi-dp-backdrop`, `#viz-btn-cal/chart/time`, `[data-filter]`, `deleteLogRecordById`, `offerUndo`, `attachNumberTicker` และ `tests/check-inline-csp.mjs`. หมายเลขบรรทัดอาจขยับเมื่อเริ่มพัฒนา; **ค้นชื่อในโค้ด ไม่แก้ตามเลขบรรทัดโดยไม่อ่านไฟล์**.

## 1) ตรวจสิทธิ์และสร้าง Branch Hotfix (สำหรับ Antigravity วันที่ 13 ธ.ค. เท่านั้น)
1. ยืนยันคำสั่ง CEO รอบนั้นว่ามีสิทธิ์เริ่มงานบน `patch/v2.5.4-qa-hotfix` เท่านั้น; ตรวจ GitHub/Cloudflare auto-deploy ว่า **Branch ใหม่ไม่ใช่ Production deploy branch**. หากตั้งค่า Auto-deploy ผูกทุก Branch หรือพิสูจน์ไม่ได้ให้ **HOLD** ก่อน Push ใด ๆ
2. อ่าน `AGENTS.md`, `docs/FEATURE_INVENTORY.md`, `docs/BACKLOG_ACTIVATION_2027.md`, `docs/BATCH_UAT_PRE_RELEASE.md` และโค้ด/การทดสอบของ Patch. ใช้ข้อมูลจำลอง ห้ามเปิด/คัดลอกฐานข้อมูลผู้ใช้งานจริง
3. ตรวจ remote/commit/working tree ก่อนเปลี่ยน Branch; ถ้ามีไฟล์ไม่ได้ Commit ต้องรักษางานเดิม ห้ามทับ. สำหรับเครื่องที่ใช้ Git:

   ```bash
   git fetch origin --prune
   git status --short
   git rev-parse origin/patch/v2.5.3-monthly-summary
   # ต้องตรงกับ SHA ที่ CEO อนุมัติ หรือแจ้งความต่างให้ CEO ทราบ
   git switch -c patch/v2.5.4-qa-hotfix origin/patch/v2.5.3-monthly-summary
   git branch --show-current
   git rev-parse HEAD
   ```

4. ถ้า Branch `patch/v2.5.4-qa-hotfix` มีอยู่ก่อนแล้ว **อย่าสร้างซ้ำ/รีเซ็ต/force-push**; อ่าน SHA และงานของผู้ทำเดิมก่อน. ถ้า Antigravity ใช้ GitHub Connector แทน CLI ให้ **create_branch** โดยระบุ `base_ref=patch/v2.5.3-monthly-summary` หรือระบุ SHA ตรงกัน แล้วส่ง Commit/อัปเดตไฟล์โดยระบุ **branch ชัดเจนทุกครั้ง**
5. ตรึง expected files และ regression baseline; 1 งาน Hotfix จะเป็น 1 Commit ต่อ QA หรือแบ่ง Commit เป็นรายบั๊กพร้อมเทสต์, ตามคำสั่งวันที่ลงมือ. ห้ามปน refactor ใหญ่หรือเพิ่มฟีเจอร์ใหม่

## 2) QA-01 — วันที่ค้างเมื่อกด “แก้ไข” รายการย้อนหลัง
**อาการ:** กดแก้กะย้อนหลังแล้วค่าจริงของช่องวันที่เปลี่ยน แต่ป้ายวันที่ภาษาไทย/ปฏิทินยังแสดงวันที่เดิมหรือวันนี้ ทำให้เสี่ยงแก้ผิดวัน

**จุดแก้:** `public/index.html` ฟังก์ชัน `startEditRecord(rec)` (V2.5.3 มีการตั้ง `el.inpDate.value = rec.isoDate || todayISO();`), และฟังก์ชันปรับป้าย `syncDateTriggerLabel` / `window.__VROOMI_SYNC_DATE_TRIGGERS__`

**แนวทางบังคับ:**
- หลังตั้งค่า `el.inpDate.value` ตาม `rec.isoDate` และหลังเปลี่ยนไปแท็บจดยอด (ถ้ามีการย้ายแท็บ) ให้เรียก **`window.__VROOMI_SYNC_DATE_TRIGGERS__?.();`** เมื่อปุ่ม/DOM พร้อม เพื่อให้ป้ายและค่าช่องเดียวกันทันที
- หากต้องยิง `change` เพื่ออัปเดต dependent state ให้ตรวจ side effect ก่อน ห้ามยิงจนเกิดการเขียนทับบันทึก/ล้างร่างซ้ำ/เปลี่ยนวัน
- ปฏิทินที่เปิดจากป้ายต้องเลื่อนไปเดือน/ปีของ **กะที่กำลังแก้** ไม่ใช่เดือนปัจจุบัน; เวลากด “ยกเลิก” ต้องไม่เปลี่ยนวัน
- กำหนดเทสต์ข้อมูลตัวอย่าง 30 พ.ย. 2569, 1 ธ.ค. 2569, 1 ม.ค. 2570: ค่าจริง `#inp-date`, ชิปวันที่, วันไฮไลต์, บันทึกแล้วทุกจุดต้องตรงกัน; กะเดิม/ต้นทุนเดิมไม่เสีย

**PASS เมื่อ:** เข้าแก้กะของเดือนเก่าแล้ววันบนชิปตรงกับวันจริงทั้งก่อน/หลังปิดปฏิทินและหลัง Reload; ไม่เกิดการเปลี่ยนกะของวันอื่น

## 3) QA-02 — ปุ่ม “ล้างวันที่” สีแดงลอยค้างหลังปิดปฏิทินดูแลรถ
**อาการ:** เมื่อเปิดปฏิทินของ พ.ร.บ./ภาษี/ประกัน/ตรวจถังแก๊ส แล้วปิด อาจเห็นปุ่มแดง “ล้างวันที่” ค้างบนหน้าหลัก

**จุดแก้:** `#vdp-btn-clear`, `#vroomi-dp-backdrop`, `openVroomiDatePicker`, `closeVroomiDatePicker`, `commitDatePicker` และ style ของ sheet/backdrop

**แนวทางบังคับ:**
- ทำเส้นทางปิด **จุดเดียว** (กากบาท, ยกเลิก, แตะฉากหลัง, ตกลง, ล้างวันที่ และ Escape ถ้ารองรับ) ให้เอา class `open` ออก, ปิดการกดที่ฉากหลัง, คืนโฟกัสอย่างเหมาะสม และคืนสภาพปุ่มล้างให้ซ่อนจนกว่าจะเปิดช่องหมดอายุครั้งถัดไป
- ตอนเปิด `#inp-date` ปกติ `#vdp-btn-clear` ต้องซ่อน; ตอนเปิดวันหมดอายุ `care-prb-date`, `care-tax-date`, `care-ins-date`, `care-gas-date` ต้องแสดงเฉพาะใน modal และกดแล้วล้างเฉพาะช่องนั้น
- ตรวจ CSS `position`, `z-index`, `visibility`, `pointer-events`, stacking context และ focus/scroll locking ทั้ง Desktop/Mobile; **ห้ามใช้ CSS ซ่อนปุ่มตลอดเวลา** เพราะจะทำให้ล้างวันที่ไม่ได้
- กดปิด/ยกเลิกต้องไม่ล้างวันหมดอายุหรือค่าอื่นโดยไม่ตั้งใจ; กด “ล้างวันที่” แล้วปิดต้องแสดงผลตรงกันทั้ง trigger และค่าจริง

**PASS เมื่อ:** ปิด modal ทุกแบบแล้วไม่เหลือปุ่มลอย/ฉากบัง/scroll lock; เปิดใหม่ยังล้างวันเอกสารได้ปกติ

## 4) QA-03 — Eye Shield โหมดกลางคืนทำให้ปุ่มกรอง/กราฟ 6 ปุ่มไม่ชัด
**จุดแก้เฉพาะหกปุ่ม (ห้ามไปเปลี่ยนทั้งเว็บแบบกว้าง):**
| กลุ่ม | Selector | ป้าย |
|---|---|---|
| ตัวกรองช่วง | `[data-filter="7d"]` | 7 วันล่าสุด |
| ตัวกรองช่วง | `[data-filter="month"]` | รายเดือน |
| ตัวกรองช่วง | `[data-filter="all"]` | ทั้งหมด |
| ดูข้อมูล | `#viz-btn-cal` | ปฏิทิน |
| ดูข้อมูล | `#viz-btn-chart` | กราฟ |
| ดูข้อมูล | `#viz-btn-time` | วิเคราะห์เวลา |

**แนวทางบังคับ:**
- ตรวจ `.filter-pill`, `.filter-pill.active`, `body.dark-mode`, `body.dark-mode.eye-shield-on` และชั้นกรองแสง `#vroomi-night-shield`. ปรับตัวอักษร/พื้น/ขอบ **ทั้ง active และ inactive** ให้แยกได้ชัด; หลีกเลี่ยงสีเทาอ่อนบนพื้นเทา
- ถ้าชั้น Eye Shield บังปุ่มหรือคลิกไม่ได้ให้ตรวจ `pointer-events:none`, stacking order และ opacity โดยยังรักษาจุดประสงค์ถนอมสายตา
- ต้องเห็น focus keyboard และพื้นที่แตะได้; เทียบ Light / Dark (Eye Shield OFF) / Dark (Eye Shield ON), ปุ่มเลือก/ไม่เลือก และธีมฟอนต์ใหญ่. ตั้งเป้าคอนทราสต์ข้อความอย่างน้อย **4.5:1** และข้อความใหญ่ **3:1** ตามเกณฑ์ทั่วไปเมื่อวัดบนสีที่เรนเดอร์จริง
- สลับตัวกรองหรือหน้ากราฟต้องยังคัดกรองข้อมูลจริงถูกต้อง ไม่เปลี่ยนการคำนวณ

**PASS เมื่อ:** ทั้ง 6 ปุ่มอ่านได้ชัดบนมือถือ/คอมฯ และทุกสถานะไม่จมหาย/กดผิดโดยไม่มีการเปลี่ยน UI ส่วนอื่น

## 5) QA-04 — เพิ่มปุ่ม “🗑️ ลบ” ข้าง “✏️ แก้ไข” ใต้ปฏิทิน เฉพาะวันมี 1 กะ
**จุดแก้:** รายการประวัติใต้ปฏิทินใน `renderHistory`, ตัวแปร `isSingleShift = d.shifts.length === 1`, `singleActionsHtml`, `[data-edit]` / `[data-del]`, `openConfirm`, `deleteLogRecordById`, `offerUndo`, แถบ `#vroomi-undo-bar`

**สิ่งที่พบใน V2.5.3:** มีปุ่ม `✕ ลบ` ใน `singleActionsHtml` อยู่แล้วสำหรับวันมี 1 กะ แต่ต้องปรับให้เป็น **`🗑️ ลบ` ที่มองเห็นชัดข้างปุ่มแก้ไข** ตาม QA, ไม่เพิ่ม handler ซ้ำ

**แนวทางบังคับ:**
- ตรวจเงื่อนไข **1 กะจริงในวันนั้น** (`d.shifts.length === 1`); วันมี 2+ กะให้แสดงการลบเฉพาะกะในรายละเอียดเดิม ไม่โชว์ปุ่ม “ลบทั้งวัน” ที่ทำให้เข้าใจผิด; วันมีแต่รายจ่ายด่วนห้ามนำกฎ 1 กะไปใช้
- ปุ่มทั้งคู่มีป้ายเข้าใจง่าย, ขนาดแตะเหมาะกับผู้ใช้ 50+ (ตั้งเป้า ~44×44px), ไม่ชนข้อความ/ไม่ล้นจอ 320px; `🗑️ ลบ` ควรใช้ data-del เดิมกับ event เดิม
- กดลบต้องมี **หน้าต่างยืนยัน** ระบุวันที่/รายรับของกะ, แจ้งชัดว่า **“ลบแล้วกดเลิกทำได้ภายใน 5 วินาที”** และเตือนว่าเกินเวลานี้ไม่รับประกันการกู้คืน; เลิกใช้ข้อความที่ขัดกันว่า “ไม่สามารถกู้คืนอัตโนมัติได้” แบบไม่พูดถึง Undo
- ยืนยันแล้วลบ **เฉพาะรายการกะที่เลือก** ผ่าน `deleteLogRecordById`/tombstone และ **ใช้ Undo 5 วินาทีเดิม** ไม่สร้างระบบคืนค่าใหม่/ไม่ reload หน้า; ต้องรักษา `restoredIds`, รอบวิ่งที่ผูกกับกะ และการซิงก์
- ห้ามลบ `dailyFixed` ของวันอื่น, รายจ่ายด่วนที่แยกบันทึก, กะอื่น หรือค่าใช้จ่ายเก่าที่ต้องเก็บเป็น snapshot; ไม่ลบซ้ำหลังหลายครั้ง/หลายแท็บ และห้ามแจ้งว่า “สำเร็จ” หากเขียน storage ไม่สำเร็จ
- เทสต์วันมี 1 กะ + รายจ่ายด่วน, วันมี 2 กะ, วันมีแต่รายจ่าย, คลิกลบแล้วยกเลิก, ลบแล้วย้อนกลับก่อน 5 วินาที/หลังหมดเวลา, refresh / Google Sync / offline / cloud conflict

**PASS เมื่อ:** วันมี 1 กะแสดง “✏️ แก้ไข” กับ “🗑️ ลบ” อยู่ข้างกันอย่างชัดเจน, ลบกะเป้าหมายเท่านั้น และ Undo คืนกะได้อย่างปลอดภัยภายใน 5 วินาที

## 6) QA-05 — ปรับระยะห่าง/คำเตือนการลบ และลดอาการตัวเลขวิ่งหน่วง
**ส่วน A: ปุ่ม/Modal**
- เพิ่มระยะห่างปุ่มแก้ไข–ลบและข้อความวัน, padding ในการ์ดใต้ปฏิทิน, ความชัดของปุ่มแดงและปุ่มยกเลิก. คุม `gap`, flex wrap/overflow สำหรับมือถือ 320/360/390px; ไม่เพิ่มความสูงจนบังการ์ดสำคัญ
- ข้อความก่อนลบ **สอดคล้องกับ Undo จริง**: ระบุวัน, กะ, รายรับ, ผลของการลบ, เวลากู้คืน 5 วินาที และหลังหมดเวลา; ไม่มีการรับประกันกู้คืนจากระบบ Cloud หลังหมดเวลา
- ทดสอบ focus, อ่านออกเสียง, dark/light และการกดผิด. ต้องคง Confirm กลางไว้ ไม่สั่งลบแค่แตะปุ่ม

**ส่วน B: `attachNumberTicker`**
- ใน V2.5.3 ฟังก์ชัน `attachNumberTicker(elId)` (แถวท้าย `public/index.html`) ถูกใช้กับ `hero-net`, `sum-total-net`, `fl-sum-baht` และมีระยะเวลา `380ms` ทุกการเปลี่ยน; เมื่อพิมพ์ตัวเลขเร็ว ๆ จึงหน่วง/ยกเลิกแอนิเมชันต่อเนื่อง
- **กติกาใหม่:** เมื่อเป็นการพิมพ์/คำนวณสดให้ **0ms (แสดงค่าจริงทันที)**; เฉพาะ event บันทึกสำเร็จที่ควรมี effect ใช้ **160ms**. ใช้สถานะเดิม `showSaved`/class `vroomi-net-just-saved` เฉพาะจุดที่ตั้งใจ ไม่ทำ animation เมื่อสลับกราฟหรือคืนค่าเลขย้อนหลัง
- สำหรับ **0ms ให้ set ค่าเป้าหมายตรง ๆ** (`currentVal = targetVal`) และคืนการสังเกต DOM อย่างปลอดภัย; **ห้ามหารด้วย duration=0** ใน `requestAnimationFrame`, ห้าม `MutationObserver` เรียกตัวเองวนไม่จบ และต้องยกเลิก animation เก่าก่อนเริ่มใหม่
- สำหรับ **160ms** ใช้ easing เดิมหรือแบบเบา, จบที่เลขเป้าหมายเป๊ะ, ไม่กระทบการปัดเศษ, ติดลบ/บวก, การคั่นหลัก, ค่า `NaN`, และต้องเคารพ `prefers-reduced-motion` (แสดงทันที)
- บันทึกจริงหนึ่งครั้ง/แก้ไขกะ/บันทึกรายจ่ายด่วน/กรอกทิป/สลับเดือน/ข้อมูล offline: ค่าเงินต้องตรงทันทีขณะพิมพ์ ไม่มีอาการกระพริบไล่เลข และเลขหลังบันทึกต้องไม่เพี้ยน

**PASS เมื่อ:** พิมพ์เร็วบนมือถือยังอ่านเลขเป้าหมายปัจจุบันได้ (0ms), หลังบันทึกมีลูกเล่นสั้นได้ไม่เกิน 160ms และการคำนวณย้อนหลังไม่เปลี่ยน

## 7) ขั้นตอนบังคับหลังแก้ `public/index.html`: CSP SHA-256 และ Service Worker
**กฎเหล็ก:** **ทุกครั้ง** ที่แก้เนื้อหาภายใน `<script> ... </script>` ของ `public/index.html`, ต้องคำนวณ CSP SHA-256 ของเนื้อหาจริงใหม่; แค่เปลี่ยน 1 ตัวอักษร Hash ก็เปลี่ยน. ห้ามปิด CSP, ห้ามใส่ `unsafe-inline` ให้ script, ห้าม Deploy เพื่อลอง

1. บน Branch Hotfix ใหม่ที่ได้รับอนุญาต แก้ `public/index.html` ให้ครบ 5 QA; ตรวจ diff ว่าไม่มีการเปลี่ยนสคริปต์/คำนวณที่ไม่เกี่ยว
2. **ใช้ตัวช่วยเดิมใน Repo:** `tests/check-inline-csp.mjs` ใช้ `createHash('sha256')` แบบ UTF-8, ตรวจว่า inline script มี 2 บล็อกและ parse ได้, อัปเดตค่าใน meta CSP ให้ตรงเนื้อหาจริง โดยรัน:

   ```bash
   node tests/check-inline-csp.mjs --write
   node tests/check-inline-csp.mjs
   ```

   ห้าม copy Hash เก่ามาวางเอง; ถ้า script จำนวน/รูปแบบเปลี่ยนจน checker ล้มเหลว ให้ **แก้ checker อย่างมีเหตุผลและเทสต์** ไม่ใช่ปิด CSP. หากแก้ inline script อีกครั้งหลังคำสั่งนี้ ให้รันสองคำสั่งใหม่ทุกครั้ง
3. อัปเดตเวอร์ชันใน `public/index.html` เป็น `<meta name="vroomi-release" content="v2.5.4">` และปรับ `public/sw.js` ให้ใช้ `RELEASE = 'v2.5.4'` พร้อมอ้าง `PREVIOUS_RELEASE = 'v2.5.3'` ถ้าใช้ระบบ cache เดิม; ตรวจ `SHELL_CACHE`, `STATIC_CACHE`, `SHELL_MARKER` และลำดับ cleanup/upgrade ให้ตรง. **อย่าล้างแคชหรือข้อมูลในเครื่องแบบเหมารวม**
4. ตรวจการเปิดสองแท็บ (SW เก่า/ใหม่), Offline PWA และแถบ “อัปเดตและเปิดใหม่”; เวอร์ชันเก่าต้องไม่เข้าใจว่าผ่านแล้วก่อน shell ใหม่พร้อม; ทดสอบ service-worker takeover บน localhost/isolated fixture เท่านั้น
5. รัน checker อีกครั้งหลัง final diff และก่อน Commit; เก็บหลักฐาน SHA, ผล checker, รายการไฟล์ และ commit ใน handoff

**คำสั่งห้าม:** ใช้ `npx wrangler deploy`, migration remote, Cloudflare Production D1 หรือระบบ CI ที่ Deploy Production โดยอัตโนมัติในงานนี้

## 8) QA/Regression ที่ต้องรันจาก Branch Hotfix จริง
**ก่อนเริ่ม:** ให้ติดตั้ง dependencies ตาม repo เมื่อได้รับอนุญาต (`npm ci`), มี Node/Python/Chrome หรือ Playwright ตามชุดทดสอบ; ตรวจ `package.json`, `AGENTS.md` และชุดทดสอบล่าสุดก่อนรัน. ต้องระบุว่าเทสต์ใดรันจริง, PASS/FAIL/SKIP; ห้ามอ้างจำนวน 381/381 ของ Branch V3 เป็นผลของ V2.5.4

### สคริปต์ขั้นต่ำ
```bash
node tests/check-inline-csp.mjs
node --test tests/cloud-sync.test.mjs
node --test tests/driver-tools.test.mjs
python -X utf8 tests/browser-regression.py
```
- `tests/driver-tools.test.mjs` อาจ **ยังไม่มี** บน Branch ที่แตกจาก V2.5.3 (เป็นชุดของสาย V3): ถ้าไม่มี ให้รายงานว่า **Not applicable on V2.5.4** ไม่ใช่ FAIL, ไปทดสอบอีกครั้งในขั้นรวม V3
- หากสคริปต์ใน Branch นั้นต้องใช้คำสั่งหรือโปรแกรมแตกต่างให้ปรับตามเอกสารจริง; บันทึกคำสั่ง, OS/Browser, SHA, จำนวนเทสต์จริง, หลักฐาน และเหตุผลของ SKIP. ไม่มี Chrome จริง = ห้ามสรุปว่าผ่าน Chrome QA

### เช็กลิสต์ Chrome จริง — Desktop + Mobile
| รหัส | สถานการณ์ที่ต้องผ่าน | ผล |
|---|---|---|
| T-01 | Chrome Desktop 1280px สว่าง: จด 1 กะ แก้วันย้อนหลัง ชิป/ปฏิทินตรง | ☐ |
| T-02 | Chrome Device mobile 320/360/390px: ฟอนต์ใหญ่ กดปุ่มได้/ข้อความไม่ล้น/ไม่บังบันทึก | ☐ |
| T-03 | Dark + Eye Shield OFF: 6 ปุ่มตัวกรอง/กราฟ อ่านชัด/เลือกถูก | ☐ |
| T-04 | Dark + Eye Shield ON: ทั้ง 6 ปุ่ม active/inactive ชัด ไม่ถูกชั้นกรองบัง | ☐ |
| T-05 | วันหมดอายุ พ.ร.บ./ภาษี/ประกัน/ตรวจถังแก๊ส: เปิด เลือก ยกเลิก ล้างวันที่ และปิดทุกทาง ไม่มีปุ่มแดงลอย | ☐ |
| T-06 | 30 พ.ย. → 1 ธ.ค. → 1 ม.ค., รวม 7 วันข้ามเดือน/ปี: หัวสรุป กราฟ ปฏิทิน ประวัติ เซฟการ์ดตรงช่วงที่เลือก | ☐ |
| T-07 | วันมี 1 กะ: ✏️ แก้ไข + 🗑️ ลบ ข้างกัน; Confirm; ลบเฉพาะกะ; Undo ภายใน 5 วิคืนค่า | ☐ |
| T-08 | วันมี 2 กะ และวันมีแต่รายจ่าย: ห้ามแสดง “ลบทั้งวัน” ผิด; ลบเฉพาะเป้าหมายไม่กระทบอีกกะ | ☐ |
| T-09 | ค่างวด/ค่าเช่ารายวันและ snapshot เก่า: ไม่หักซ้ำ, ลบ/คืนค่ากะไม่ลบ fixed cost ของคนละวัน | ☐ |
| T-10 | กรอกตัวเลขเร็ว/รายรับติดลบที่รองรับ/ค่า 0/ทิป/บิลเติม: UI แสดงทันที 0ms, หลัง Save 160ms, ไม่มี NaN/กระพริบ | ☐ |
| T-11 | Offline, refresh, reopen, Guest, backup/restore, Google Sync กับ fixture: ไม่สูญข้อมูล/ไม่ทับผิดบัญชี | ☐ |
| T-12 | SW upgrade จาก V2.5.3 ไป V2.5.4 บน isolated browser; cache และ CSP พร้อม: ไม่ล็อกหน้า/ไม่ยิง error | ☐ |
| T-13 | เปิด/ปิด modal, focus tab/keyboard, แตะลิงก์และปุ่มต่าง ๆ ในแสง/มืด; ไม่มี JS exception | ☐ |
| T-14 | เช็กผล CSP checker หลังแก้ script รอบสุดท้าย และบันทึก SHA final | ☐ |

> **หาก T-01 ถึง T-14 หรือ regression ที่เกี่ยวกับข้อมูลคนขับล้มเหลว:** HOLD, ห้าม Commit ปิดงานเป็น PASS, ห้ามส่งต่อ Merge. ให้บันทึกความเสียหาย/วิธีทำซ้ำ/ผลแก้และรันทดสอบอีกครั้ง. การผ่าน Local ไม่ใช่การอนุมัติ Staging/Production

## 9) ปิดงาน V2.5.4 / Handoff ให้ CEO (ยังไม่ Deploy)
1. รายงาน SHA ของฐาน V2.5.3, SHA ของ Hotfix, รายการไฟล์ที่แก้, ผลทดสอบจริง, ภาพ Chrome (ปกปิดข้อมูล), CSP Hash และ SW Release `v2.5.4`
2. ยืนยันว่าแก้ 5 QA ครบ **หรือบันทึกสิ่งที่ยังติด**. ห้ามใช้คำว่า PASS 100% หากมีเคสยังไม่ได้รัน
3. ส่งโค้ดเฉพาะ `patch/v2.5.4-qa-hotfix` และ PR/Compare ให้ CEO ตรวจ; **ไม่มีการ Merge เข้า `main` หรือ Deploy**; แยกขอคำสั่งเปิด Staging / Risk & Audit / Release ใหม่ตาม gate
4. เตรียมรายการ conflict และ test ที่ต้องรันเมื่อรวม V3; ไม่ตั้ง Auto Merge และไม่เปิด Cloudflare Production

## 10) กฎเหล็กหลัง V2.5.4: นำ V2.5.3 และ V2.5.4 ไปสู่ V3 อย่างปลอดภัย
**สถานะ:** เป็นขั้นตอนสำหรับงาน **ถัดไปที่ CEO อนุมัติแยกต่างหาก**. ห้ามแก้ `feature/vroomi-v3-driver-tools` หรือสาขาอื่นในรอบเอกสารนี้. เมื่อลงมือจริงให้สร้าง **Integration Branch ชั่วคราวจาก V3**, ไม่ Merge ลง `main` และไม่ปล่อย Production จนอนุมัติ

**เหตุผล:** V3 driver tools มีฐาน V2.5.2; V2.5.3 แก้ `public/index.html`, `public/sw.js`, `tests/browser-regression.py` และ Hotfix V2.5.4 ต่อจาก V2.5.3. ถ้าคัดลอก `index.html` จาก V2.5.4 ไปทับ V3 ทั้งไฟล์ จะทำหน้าเครื่องมือ/Trust/Plus หาย; ถ้าคัดลอก V3 ทับ V2.5.4 ก็ทำให้แก้เดือน/QA หาย

### ลำดับปฏิบัติหลัง CEO ให้สิทธิ์รวมสาย
1. **Freeze และสำรอง SHA:** ตรวจ HEAD ล่าสุดของ `feature/vroomi-v3-driver-tools`, `patch/v2.5.3-monthly-summary`, `patch/v2.5.4-qa-hotfix`. ยืนยัน **V2.5.3 เป็นบรรพบุรุษของ V2.5.4** ด้วย `git merge-base --is-ancestor origin/patch/v2.5.3-monthly-summary origin/patch/v2.5.4-qa-hotfix`; ถ้าไม่ใช่ ให้หยุดดูประวัติ Commit ไม่เดา
2. สร้าง `integration/v3-plus-v254` จาก V3 ล่าสุดบนพื้นที่ทดสอบ/Branch แยก; อย่า Push ทับ V3 เดิมระหว่างแก้ conflict
3. **Merge `patch/v2.5.4-qa-hotfix` เข้าสู่ Integration Branch** โดยไม่ลบฟีเจอร์เดิม. เพราะ V2.5.4 สืบทอด V2.5.3 โดยตรง การ Merge V2.5.4 **รวม Commit ของ V2.5.3 ตามประวัติอยู่แล้ว**; ห้าม cherry-pick V2.5.3 ซ้ำจนเกิดโค้ดซ้ำ
4. ตรวจ Diff/แก้ Conflict ทีละส่วน โดยเฉพาะ `public/index.html`, `public/sw.js`, `tests/browser-regression.py`; อย่าเลือก “accept ours/theirs” ทั้งไฟล์. เช็กให้ครบ:
   - V2.5.3: หัวสรุป/ตัวกรอง/กราฟ/ปฏิทิน/การ์ด PNG ข้ามเดือน, ค่างวด/ค่าเช่ารายวันและ snapshot
   - V2.5.4: ป้ายวันตอนแก้ไข, modal ล้างวันที่, Eye Shield 6 ปุ่ม, ปุ่มลบเฉพาะ 1 กะ + Undo 5 วินาที, Ticker 0/160ms
   - V3: แท็บเครื่องมือ 2×2, รถของฉัน & ดูแลรถ, คิดราคางานเหมา, งานชุกพร้อมข้อจำกัดข้อมูล, Trust/PDPA และ `?plus=preview` ทั้งหน้าพิมพ์ PDF
   - อย่าปรับ API/Session/Account Sync, ราคา/ต้นทุน, PDF, CSP, SW/Cache โดยไม่ทดสอบพฤติกรรมข้ามเวอร์ชัน
5. คำนวณ CSP inline hash ใหม่ **หลัง Resolve Conflict ของ V3 เสร็จ**, ตรวจ SW version/markers/caching เป็นหมายเลข Release สำหรับ **Integration candidate ที่ยังไม่ Deploy**; อย่าลดเวอร์ชัน SW กลับไป V2.5.4 แบบทับระบบอัปเดต/Trust ของ V3
6. รัน regression ทั้งชุดของ V3 (Trust/Plus/Worker/Chrome/CSP/Driver Tools) **และ** QA V2.5.3/V2.5.4 ครบ, ใช้ fixture แยกบัญชี A/B, Google Sync, Guest/Offline, ประวัติย้อนหลัง, การ์ด/PNG, เดือนข้ามปี, พ.ร.บ. ปี พ.ศ., รถน้ำมัน/LPG/EV และพิมพ์ PDF. ทดสอบมือถือจริง/จำลองหน้าจอและการอัปเดต Service Worker
7. ตรวจ Risk/Audit + isolated Staging UAT ก่อนตัดสินใจส่ง PR จาก Integration Branch เข้า `feature/vroomi-v3-driver-tools`; **ขออนุมัติ CEO สำหรับ PR Merge แยก**. ห้ามกด Merge อัตโนมัติ, ห้ามแก้ `main`, ห้าม Deploy Production ไม่ว่าการทดสอบผ่านหรือไม่

**ตัวอย่าง Git สำหรับผู้ได้รับอนุมัติรวมสายเท่านั้น (ไม่ให้รันในรอบเอกสารนี้):**
```bash
git fetch origin --prune
git merge-base --is-ancestor origin/patch/v2.5.3-monthly-summary origin/patch/v2.5.4-qa-hotfix
git switch -c integration/v3-plus-v254 origin/feature/vroomi-v3-driver-tools
git merge --no-ff origin/patch/v2.5.4-qa-hotfix
# Resolve conflicts selectively; do not wholesale replace index.html or sw.js
node tests/check-inline-csp.mjs --write
node tests/check-inline-csp.mjs
# Run every relevant test, record actual evidence, review diff, then seek CEO approval
```

## 11) สถานะ ณ วันบันทึกเอกสาร
- ✅ Runbook เตรียมคำสั่ง Antigravity, แนวทางแก้ 5 QA, CSP/SW, Chrome QA และ merge safeguards
- ⏳ **V2.5.4 Hotfix: ยังไม่ได้พัฒนา/ทดสอบ/Commit จาก Runbook นี้**
- ⏳ **V3 Integration/Batch UAT/Release: ยังไม่อนุมัติให้เริ่ม**
- 🔒 **Production LOCKED — ไม่แก้ main/backup/v2.5.3, ไม่แก้ index.html ในรอบเอกสาร, ไม่ Deploy/Migrate**
