# Vroomi V3 Stage 2 frontend handoff

This integration starts from `d78f1c6` and brings the Sprint 01 Trust and Sprint 02 Plus UI from `6bdaa7e` onto the V2.5.2 shell.

- Personal storage, including the timer, tip jar drafts, fuel ledger, and settings edits, is scoped by account and deletion generation. A successful matching cloud read is required before an upload or explicit legacy import. Imports retain the original source, honor both workspaces' deletion markers, and keep the destination's conflicting records and daily snapshots.
- The Privacy Center displays server-authoritative consent, initially off, with versioned history and a backup option before typed account deletion. The service worker retains the verified-shell update flow and reads an upgrade signal from older unguarded clients without replaying writes.
- Plus is hidden unless the URL contains `?plus=preview`. The finance details are optional and collapsed, the Coach reads the current history filter, and the A4 report has an independent period. Revision sync preserves optional details on older edits and uses explicit nulls for fields cleared by the user.
- The JSON-restored expense editor creates inputs and sets values directly. Imported text is never parsed as markup in that editor. Browser regression uses inert text and markup delimiters to check both element creation and attribute boundaries.

## Run locally

Run the Node Trust and Plus scripts and the Python SQLite scripts for every change. Run the Chrome suite with Playwright installed. The browser suite intercepts requests for a fixture origin, serves the real tracked assets, and uses synthetic API responses.

```powershell
node tests/check-inline-csp.mjs
Get-ChildItem tests/trust*.test.mjs,tests/plus*.test.mjs | ForEach-Object {
  node $_.FullName
  if ($LASTEXITCODE -ne 0) { throw "Failed $($_.Name)" }
}
Get-ChildItem tests/*_sqlite.test.py | ForEach-Object {
  python -X utf8 $_.FullName
  if ($LASTEXITCODE -ne 0) { throw "Failed $($_.Name)" }
}
node --test tests/driver-tools.test.mjs tests/cloud-sync.test.mjs tests/frontend-v3.browser.test.mjs
```

Set `VROOMI_CHROME` to a Chrome executable when using an installed browser instead of Playwright's bundled Chromium. For a static UI preview, serve the whole `public/` directory on loopback and open `/?plus=preview`.

On 2026-12-11 ICT, the local gate passed 362/362 checks with Node 24, Python SQLite, and Google Chrome. It covered 240 Trust and SQLite checks, 102 Plus checks, 13 Worker integration checks, six Chrome scenarios, and one CSP check. Chrome verified the two JSON restore and edit paths, A4 PDF output, account isolation and import, consent and deletion with backup, and the protected V2.5.2 tools and illustrations.

The older `tests/browser-regression.py` uses an actual loopback server for its service-worker lifecycle checks. Run it in an environment that allows those connections. Real OAuth and D1, rollout and recovery, and release approval remain staging gates. This branch receives no production deployment or migration.

## 2B-2 · Global font scaling · 2026-12-12 ICT

The commit adding this section on `feature/v3-unified-base` updates `public/index.html`, `tests/cloud-sync.test.mjs` and `tests/frontend-v3.browser.test.mjs`. The settings buttons immediately save `config.fontScale` through the scoped settings writer. Values `sm`, `md` and `lg` correspond to 100%, 110% and 118% on screen. A missing field falls back to the existing device preference without rewriting old settings. The app refreshes the root size on restore, import and remote merge. No data migration or new service worker release.

Local RC2 gate passed **415/415**. This includes 240 Trust/SQLite, 102 Plus, 14 Worker integration, 4 driver tools, 31 Chromium fixture tests, 23 loopback browser scenarios and one CSP check. The browser matrix covered 375, 382 and 390 CSS pixels at all three sizes, with Plus preview at 382. The Worker fixture verified compatibility with legacy writes. For the loopback run, export `public/index.html` and `public/sw.js` with `git show` for each pair below and pass the paths to `python tests/browser-regression.py`.

| Argument pair | Revision |
| --- | --- |
| `--legacy-index`, `--legacy-sw` | `188d2ca` |
| `--v252-index`, `--v252-sw` | `ecfc4d4` |
| `--v253-index`, `--v253-sw` | `c5b50b9` |
| `--v254-index`, `--v254-sw` | `55a4605a` |
| `--rc1-index`, `--rc1-sw` | `a47509c` |

Next verify large text on physical phones and account sync on isolated staging when approved. No production access, OAuth login, migration or deployment.

## Data resilience · 12 December 2026

The AUD-05/06/09 commit on `feature/v3-unified-base` follows `da235f69`. See [the master roadmap](VROOMI_MASTER_ROADMAP.md). Changes cover `public/index.html`, `public/sw.js`, the browser fixture, TRUST-003 upgrade checks and the PLUS-001 quick-expense guard. Existing JSON keys and the worker protocol are unchanged.

- A scoped read failure pauses writes and uploads until a fresh load. If available, raw invalid text is copied to a scoped backup in local storage, falling back to session storage. If both stores reject writes, the source remains intact. Do not clear it.
- A rejected legacy client receives an update message only after shell verification. Older pages without a listener need a manual refresh after saving. The update button verifies the tab's shift draft again at activation. Other edited forms require confirmation.
- Pending sync and interrupted setting edits use the current account and tab. A full tab close can discard session storage. On fresh startup, saved local records are still merged after the matching owner read. A rejected form save requires an explicit retry. No draft is posted as a saved shift.

A mobile regression check exposed intermittent horizontal overflow while moving from Today to Tools at the largest font. The sliding tab highlight reached 393 px on a 390 px viewport. Reduced its horizontal overshoot and added a regression check sampling 21 positions across the transition. No page-level clipping or test tolerance changes.

Final local run on synthetic fixtures passed 438/438 checks. Trust, Plus and SQLite passed 342/342, Node including Chromium passed 72/72, browser regression passed 23/23 and inline CSP verification passed 1/1. Recheck quota exhaustion and updates on physical devices during isolated UAT. AUD-01 remains open. Production stayed locked. No deployment, Cloudflare login, D1 schema change or Care navigation change.

## Prefab Batch 1

12 December 2026 ICT · `feature/v3-unified-base` · parent `79065374057b348002ef8ce60f87e98f32905dbd`. The single commit containing this section updates `public/index.html`, `src/sync-merge.js`, `tests/cloud-sync.test.mjs`, `tests/frontend-v3.browser.test.mjs`, the [master roadmap](VROOMI_MASTER_ROADMAP.md) and this handoff. Preflight blobs were `addfb0c3` (AGENTS), `028480ff` (roadmap), `fe86043d` (design through §10) and `bf93d33f` (app). The only repository workflow targets a different branch on schedule or manual dispatch. External auto-deploy status relies on the CEO confirmation. Production remains locked.

- The two free disclosures are in Summary above history. The daily split uses saved shift cash before reserves, including tips and quick expenses exactly once. New shifts record the fixed-cost type. Legacy amounts without a type stay visible with a warning because old records cannot reliably distinguish rental from installment. Synthetic single and double shift cases both charged ฿200 + ฿15 once. With two new shifts totaling ฿715 the app showed ฿500 left. A deficit of ฿345 showed zero available. The original profit calculation and migration passed the source comparison.
- The existing scoped config holds the plan, a map of explicit signed satang entries by unique ID, and one last reminder day. The Worker unions movement IDs, ignores whole-map replacements and keeps the latest day. Undo uses a deterministic compensating ID. Test retries, stale tabs, account switching, original backup restore, withdrawals on concurrent devices and payload limits in isolated UAT. Independent offline withdrawals can exceed the balance after reconciliation. Review the entries and reverse any incorrect one. Existing data size limits remain.
- The daily goal rounds the monthly personal budget up to whole baht per driving day. Applying it replaces today's override and preserves other dates. The monthly simulation never writes its trial values back. Hours are entered per shift. Missing, invalid, repeated linked trips and totals over 24 hours suppress time-based reminders. Duration-only records cannot establish unreported overlap. Same-origin Web Locks coordinate tabs. Devices that save before exchanging state can each show a reminder.
- App blob `9cc8a793b6bfadf963b2236c73f00448e69406c2`. Inline CSP hashes were `sha256-4VqnY+NhwZJs5czfmLRt1pWaJIcHRpC0C7y1XyIPEdA=` and `sha256-Yv3/iaYh0g6gSN20AVWc8iTd2tzaloQ6fu/BiBzFmjo=`. SVG 4,075 bytes, CSS 1,062 bytes and progress/animation logic 1,556 bytes, totaling 6,693 bytes uncompressed. One 460 ms drop after confirmation, none under active Eye Shield or reduced motion. Verified empty, fractional thresholds, full and over-plan states.
- Local Chromium 158 checked widths 360/375/382/390, scales 100/110/118%, light/dark/dark with Eye Shield and both motion settings. Measured minimum new card text contrast 9.24:1 after overlay and controls at least 44 CSS px. Automated fixture input through save took 71–90 ms on this run, excluding human input time. A separate loopback smoke check loaded the cached shell offline, saved a 10-hour shift and a ฿130 deposit, then reloaded offline at 360px/118% and retained the ฿100 target, 130% label and full jar.
- Local tests passed **462/462** with synthetic data. Trust, Plus and SQLite passed 342/342. Node Worker, driver tools and browser tests passed 96/96 with no skips. The five-version loopback suite passed 23/23 and inline CSP passed 1/1. Use the commands above with `tests/driver-tools.test.mjs` added to the Node test invocation. The 24 new cases are named `Prefab:`.
- Next verify physical Android and iOS PWA layout, keyboards, Thai midnight, real account sync/older clients and restore on separate staging after AUD-01. Legal artwork review, privacy review, Data Integrity UAT, Risk & Audit and CEO release approval remain open. No Cloudflare login, deployment, migration, D1 schema or insurance navigation change.

## Prefab Batch 2

12 December 2026 ICT · `feature/v3-unified-base` · parent `01cd7e03b97d47e0c538fc8457e078c9259fcaeb`. Preflight last-change commits were `0dc359b4350f8872cdd2aee85c12e15fd96db6ef` for AGENTS, `01cd7e03b97d47e0c538fc8457e078c9259fcaeb` for the roadmap and `79065374057b348002ef8ce60f87e98f32905dbd` for the design system through §10. The [roadmap](VROOMI_MASTER_ROADMAP.md) records the current scope.

- EX-052 applies to the Poster Studio shift preview. The switch starts off and lasts for the page session. Private output keeps the date, mileage, energy category and local artwork. Its renderer receives no amounts, goal, sign, platform or free text. The Chromium test compared downloaded and simulated shared files byte-for-byte against the preview and checked identical hidden PNGs after changing a loss to a profit. It exercised three themes, two ratios and rapid toggles. Previously saved files remain unchanged.
- EX-053 uses one or more saved shifts in the selected period with both positive distance and positive energy cost. Amounts may include the original automatic estimates. No separate fuel receipts, missing values or vehicle payments enter the calculation. The editable example starts at ฿4.50/kWh and 6.5 km/kWh. Inputs reset on reload and add no network or sync fields. A separate offline smoke check at 360 px and 118% loaded the cached shell, saved a shift, produced a private 1080×1350 PNG, compared 100 km at ฿6.50 and 6.5 km/kWh for ฿100, then reloaded with the installment still off and the default EV estimate back at ฿69.23.
- Turning monthly installments off or saving zero sets `config.installmentPaidOff`. Older partial writes cannot re-enable the payment. Deliberately selecting a new positive payment clears the marker. Both card faces use the same monthly targets, including tax-only months. Old daily amounts remain in the ledger. The original shift and daily aggregation source comparisons passed. The ฿200 installment and ฿15 insurance totaled ฿215 for both one and two shifts.
- A4 Preview keeps Gregorian ISO filter values and renders Buddhist years for the picker, period, creation date and actual records. Chromium generated six PDFs. Poppler `pdftotext` checked the embedded years in this run. Install Poppler to repeat that extra check locally.
- The mobile matrix covered 360/375/382/390 CSS px, 100/110/118%, light, dark, dark with Eye Shield and both motion settings. An intermediate theme color dipped below the contrast target during QA. Restricting the affected controls' transitions to border and shadow kept the final measured minimum at 7.94:1 across Poster controls, EV and the annual PDF dialog. Touch targets in this matrix measured at least 44 CSS px. The uncompressed app grew by 10,016 bytes. No new external library or artwork.
- App blob `fdb1394d23410e024ff757965e6cf6f20d360bcf`. Inline CSP hashes are `sha256-ZQNbWWiAwpIADgcxSl1NIE1U4waHmuj1XAcb20HpkZc=` and `sha256-3z2TgzkZzGgppEmHreaIX3uVSEsoG96hPjJUEai2Y2M=`.
- Local synthetic suite passed **477/477** on Node 24 and Chromium 158. The original 462 passed alongside 15 new cases (6 unit, 1 Worker sync and 8 browser). Totals were Trust including SQLite 240, Plus 102, Worker sync 17, tools and helpers 12, Chromium 82, loopback regression 23 and CSP 1. TRUST-003 passed 58/58. No skipped Node cases.
- Physical UAT remains open for Android and iOS PWA sharing, long-press saving, Thai decimal keyboards, print pagination, browser-supplied date headers and footers, and two-device sync with an older client on isolated staging. Keep AUD-01, privacy review, Risk & Audit and CEO release gates in place. Production is locked. No deployment, OAuth, schema change or Energy Card work.

## Wave 2 Modern Minimal · WP2-001–007 · 13 ธันวาคม 2569

พัฒนาใน `feature/v3-modern-minimal-polish` เท่านั้น อ้างอิง commit ที่เพิ่มหัวข้อนี้ โดยมี parent `3987ad98e0afd0be7df8e9fed2a0361e3bd3f779` ตรวจแล้วว่าโค้ดแอปตรงกับ `fd86f4ef` ก่อนเริ่ม อ่าน AGENTS ที่ `0dc359b4`, Master Roadmap ที่ `7f94d72f` และ Design System ที่ `79065374` บนฐานดังกล่าว

### สิ่งที่เปลี่ยนใน public/index.html

- WP2-001 และ 006 เดิมตัวบอกแท็บเริ่มที่ซ้าย เปิด transition ไว้ตั้งแต่แรก และรอเฟรมถัดไปเพื่อวัดปุ่ม การเปิดหน้าที่ซ่อนอยู่และทางลัดที่เลือกแท็บหลังเริ่มแอปจึงเห็นการเลื่อนผิดจังหวะ ตอนนี้จัดตำแหน่งก่อนแสดง ใช้ 200 ms เมื่อผู้ใช้เลือกแท็บ ปิดการเลื่อนเมื่อเปิดใช้ reduced motion และวัดใหม่เมื่อฟอนต์หรือขนาดปุ่มเปลี่ยน ทั้งสองแถบสรุปใช้พื้นครีม ปุ่มลอย และ aria-pressed
- WP2-002 และ 003 เครื่องมือเรียงสี่การ์ดและแผนชีวิตเต็มแถว เปิดเทียบ EV เป็นหน้าต่างตามช่วงที่เลือกในสรุปยอด แผนชีวิตแสดงหน่วยรายเดือนและปรับเป็นหนึ่งคอลัมน์ตามพื้นที่ ซ่อนเมนูเก็บบิลตามคำสั่งโดยคง Roadmap
- WP2-004 เดิมหน้าหลักและแถบสะสมคำนวณซ้ำ ส่วนกระปุกปัดเป็นสตางค์แล้วแสดงทศนิยมได้ และหน้าหลักกลับเป็นศูนย์เมื่อโหลดใหม่ ตอนนี้ใช้ netProfit จาก aggregateByDay และ wholeBaht ร่วมกันเมื่อดูยอดที่บันทึกแล้ว รวมสองกะ ฿801.50 แสดง ฿802 ตรงกัน เมื่อขาด ฿100 กระปุกแสดงเหลือ ฿0 และระบุส่วนขาด ฿100 คงการพรีวิวกะที่กำลังกรอกและยอดเก็บถอนจริงละเอียดถึงสตางค์
- WP2-005 รองรับภาพโปร่งใส 320×320 ที่ public/illustrations/pocket-jar-{low,medium,full}.webp โดยใช้ระดับเดิม เก็บ SVG กรณีไม่มีเงินเก็บ ไม่มีเป้า ภาพหาย หรือขนาดผิด ทดสอบด้วย WebP สังเคราะห์ในเบราว์เซอร์ ยังไม่มีไฟล์ภาพจริงในชุดนี้
- WP2-007 โหมดมอเตอร์ไซค์ใช้เวลาตัวอย่าง 07:00–09:00, 11:00–13:30 และ 17:00–20:00 พร้อมคำกำกับว่าเป็นค่าประมาณ ไม่เรียกข้อมูลสนามบิน เมื่อกลับเป็นรถยนต์ใช้ข้อมูลเดิม

### หลักฐานตรวจรับในเครื่อง

ชุดทดสอบข้อมูลจำลอง Node 24.24, Chromium 149 และ Python SQLite ผ่าน **485/485** ไม่มีรายการข้าม ใช้คำสั่งหัวข้อ Run locally โดยเพิ่ม tests/driver-tools.test.mjs ใน node --test ใช้ tests/browser-regression.py กับไฟล์ห้ารุ่นตามตารางด้านบน ทดสอบ Plus เทียบต้นฉบับ Stage 1 โดยใช้ tests/daily-display-fixture.mjs ระบุบรรทัดแสดงผลที่เปลี่ยนโดยตรงใน tests/plus001.test.mjs และ tests/plus002.test.mjs คงการตรวจสูตรเดิม ส่วน tests/frontend-v3.browser.test.mjs เพิ่มเคส WP2 จำนวน 8 เคส รวมอยู่ใน 90 เคสของ Chromium แล้ว

| ชุด | ผ่าน | ไม่ผ่าน |
| --- | ---: | ---: |
| TRUST รวม WebCrypto และ SQLite | 240 | 0 |
| Plus | 102 | 0 |
| Cloud Sync จำลอง | 17 | 0 |
| เครื่องมือและฟังก์ชันคำนวณ | 12 | 0 |
| Chromium รวม WP2 | 90 | 0 |
| Browser Regression ผ่าน loopback | 23 | 0 |
| Inline CSP | 1 | 0 |

ที่ 360/375/382/390 px ทดสอบอักษร 100/110/118% โหมดสว่าง มืด และ Eye Shield พร้อมตรวจ reduced motion ปุ่มสรุปทั้งหกมีพื้นที่แตะอย่างน้อย 48×48 px คอนทราสต์ต่ำสุด 7.54:1 กลุ่มกระปุกและแผนชีวิตต่ำสุด 9.24:1 การป้อนข้อมูลและบันทึกอัตโนมัติใช้ 73–122 ms ไม่รวมเวลาพิมพ์ของคนขับ

| ภาพหน้าจอจำลอง 360 px อักษร 118% | ก่อน | หลัง |
| --- | --- | --- |
| สรุปยอด | [เดิม](qa/wp2/beforehistory.png) | [ปุ่มลอย](qa/wp2/finalhistory.png) |
| เครื่องมือมอเตอร์ไซค์ | [เดิม](qa/wp2/beforetools.png) | [สี่การ์ดและแผนชีวิต](qa/wp2/finaltools.png) |

[ตัวอย่างงานชุกวันนี้ใน Eye Shield ที่ 390 px](qa/wp2/motoshield.png)

ขั้นถัดไปเมื่อตรวจรับรุ่น ทดสอบ Android และ iOS PWA บนเครื่องจริง รวมคีย์บอร์ด การเปิดผ่านไอคอน และการซิงก์สองเครื่องใน Staging ที่แยกแล้ว ตรวจภาพจริงและงบ 30 KB เมื่อมีไฟล์ ตรวจการตั้งค่า Auto-deploy ภายนอกกับเจ้าของระบบก่อนปล่อย ไม่พบ workflow ที่สั่ง deploy จากสาขานี้ ไม่มีการเรียก Wrangler, OAuth, deploy, migration หรือ merge คง Production LOCKED และรอ Risk & Audit กับมติ CEO ก่อนปล่อย

## WP2-005 · Coin Drop · 13 ธันวาคม 2569

ต่อจาก `19ac3d2e` บน `feature/v3-modern-minimal-polish` ใน commit เดียวกับหัวข้อนี้ ตรวจ AGENTS, Master Roadmap และ Design System ตามรุ่นเดิมด้านบนแล้ว

[ภาพตัวอย่างจาก Chromium ที่ 390 px ด้วย SVG เดิม](qa/wp2/pocket-coin-drop.gif) ภาพตัวอย่างวนซ้ำเพื่อให้ตรวจได้สะดวก ในแอปเล่นครั้งเดียวต่อการยืนยันเก็บเงินสำเร็จ

- `public/index.html` แยกเหรียญ V และประกายสามจุดไว้เหนือกล่องภาพเดียวกันสำหรับ WebP และ SVG เหรียญตก 380 ms แบบ ease-in ขวดเด้ง 140 ms โดยยุบมากสุดเมื่อเหรียญลงถึงขวด จากนั้นป้ายแสดงเฉพาะเงินที่เพิ่งเก็บ เช่น +฿50.75 ลอยขึ้นและจางใน 600 ms ทุก keyframe ใช้เฉพาะ transform และ opacity ไม่มีไลบรารีเพิ่ม
- หากโหลพ้นพื้นที่มองเห็นหลังกรอกยอด ระบบเลื่อนให้เห็นด้วยระยะสั้นที่สุด ข้ามการเลื่อนและเอฟเฟกต์เมื่อเปิดลดการเคลื่อนไหวหรือใช้ Eye Shield ในโหมดมืด คงยอดจริงระดับสตางค์และระบบบันทึกเดิม
- `tests/frontend-v3.browser.test.mjs` ทดสอบ WebP สังเคราะห์ 320×320 และ SVG ตรวจตำแหน่งและขนาดกล่องเดิมระหว่างเล่น ตรวจการยกเลิก การแตะซ้ำ การหยอดต่อเนื่อง ถอน ย้อนรายการ เขียนไม่สำเร็จ และสลับลดการเคลื่อนไหวกลางคัน ตรวจขนาดส่วนภาพและโค้ดกระปุก 10,864 ไบต์จากงบ 30,000 ไบต์ ยังไม่มี WebP งานจริง
- ผลในเครื่องผ่าน 488/488 รวม CSP 1, TRUST และ SQLite 240, Plus 102, Cloud Sync 17, เครื่องมือ 12, Chromium 93 และ loopback 23 ใช้คำสั่งและไฟล์ฐานห้ารุ่นด้านบน ตรวจหน้าจอ 360/375/382/390 px อักษร 100/110/118% ในธีมสว่าง มืด และ Eye Shield วัดคอนทราสต์กลุ่มกระปุกและแผนชีวิตต่ำสุด 8.13:1
- รอตรวจตำแหน่งปากโหลกับ WebP จริงและการปิดคีย์บอร์ดมือถือบน Android/iOS ก่อนปล่อย ไม่มีการแตะ Production, deploy, merge, เปลี่ยน schema หรือเรียก Wrangler/OAuth

## Smart Pocket UX · 13 ธันวาคม 2569 · EX-047–051 และ EX-056–060

สาขา `feature/v3-smart-pocket-ux-polish` ใน commit เดียวกับบันทึกนี้ ฐาน `f9649fbd75d111caef8bbec24ceb73fb382b95be` ตรวจ AGENTS, TRUST, PLUS, Master Roadmap (blob `028d6e75`) และ Design System (blob `fe86043d`) ก่อนแก้

- `public/index.html` แยกแผนคงเหลือรายกระปุกจากยอดสะสม นับเฉพาะเงินเก็บวันนี้ที่ยังไม่ถูกย้อน การถอนและย้อนถอนคงความคืบหน้ารายวัน แบ่งสตางค์ตามสัดส่วนที่เหลือ ปัดส่วนดูแลรถก่อนแล้วให้ส่วนต่างกับค่างวด วันขาดทุนให้พักและเลือกเก็บเองได้ ยอดเกินแผนต้องเลือกกระปุก ยืนยันทุกครั้ง
- ใช้ `config.pocketEntries` ตามบัญชีเหมือนเดิม รหัส `split_<id>_wear` และ `split_<id>_fixed` เขียนพร้อมกันครั้งเดียว หากมีเพียงใบเดียวใช้รหัสรายการเดี่ยว ชดเชยด้วย `undo_<original-id>` ตรวจยอดทั้งก่อนยืนยันและก่อนเขียนใน Web Lock ตามบัญชี กลุ่มไม่ครบหรือยอดติดลบให้ทวนรายการ เก็บประวัติเดิมทั้งหมด
- `public/sw.js` และ shell ใช้ RC3 เก็บ RC2 ตามรูปแบบเดิม ตรวจภาพ WebP 384×384 จริง 4 ภาพรวม 83,848 ไบต์ สูงสุด 28,546 ไบต์ ภาพและการเคลื่อนไหว inline 12,416 ไบต์ ตามข้อยกเว้น CEO รอ decode ก่อนสลับภาพ หน่วงหลังปิดยืนยัน 120 ms เหรียญลง 480 ms ถอนลอยขึ้น 480 ms พร้อมป้าย 560 ms
- ตรวจในเครื่องด้วยข้อมูลจำลอง **502/502** ตามคำสั่ง Run locally ด้านบน TRUST/SQLite 240, Plus 102, Cloud Sync 18, Driver Tools 12, frontend 105, loopback 24, CSP 1 ใช้ `node tests/check-inline-csp.mjs --write` แล้วตรวจซ้ำ ชุดทดสอบที่แก้คือ `tests/trust003.test.mjs`, `tests/cloud-sync.test.mjs`, `tests/frontend-v3.browser.test.mjs` และ `tests/browser-regression.py` ใช้ไฟล์ฐานห้ารุ่นตามตารางเดิมและเพิ่ม `--rc2-index` กับ `--rc2-sw` จาก `f9649fbd` ทดสอบออฟไลน์หลังอัปเกรด รวมกรณีสองแท็บ ยอดเปลี่ยนขณะยืนยัน กดซ้ำ เขียนไม่สำเร็จ คืนสำรองซ้ำ และหน่วง decode
- Chromium ตรวจ 360/375/382/390 px × 100/110/118% × สว่าง/มืด/Eye Shield × เปิด/ลดการเคลื่อนไหว ครบ 72 แบบ คอนทราสต์ต่ำสุดในกลุ่ม wellness 8.13:1 เป้ากดอย่างน้อย 44×44 px ระบบทดสอบกรอกและบันทึกกะ 81–139 ms ยังต้องจับเวลาผู้ใช้จริง
- ภาพ 390 px ใช้ข้อมูลเดียวกัน [ก่อน](qa/wp2/pocket-before.png) · [หลัง](qa/wp2/pocket-after.png) · [ยืนยันแบ่ง 100 บาท](qa/wp2/pocket-confirm.png) · [กันถอนเกิน](qa/wp2/pocket-guard.png) · [360 px 118% Eye Shield](qa/wp2/pocket-large.png)
- ยังรอตรวจมือถือจริง Android/iOS และ Batch UAT บน Staging แยกเมื่ออนุมัติ เบราว์เซอร์ที่ไม่มี Web Locks จะตรวจซ้ำก่อนเขียนแต่ไม่ได้ล็อกข้ามแท็บ อุปกรณ์ที่ออฟไลน์แยกกันอาจเกิดยอดติดลบหลังซิงก์ ระบบขึ้นให้ทวนรายการ ควรทดสอบกรณีนี้ก่อนปล่อย ไม่แตะ Production ไม่มี Merge, Deploy, OAuth หรือ Migration

## 14 ธ.ค. 2569 · Batch C และ AUD-FIN-01 · ปิดขอบเขต V3.0

ฐาน `31b777f5` บน `feature/v3-smart-pocket-ux-polish` ใช้ commit ที่เพิ่มหัวข้อนี้และ parent โดยตรงเป็นชุดส่งมอบ อ้างอิง Roadmap `d1ae78d` และ Design System `7906537`

- Batch C ใน `public/index.html` และ `src/sync-merge.js` แยก `depreciationUpdatedAt` ออกจาก `updatedAt` ของกะ ทั้งตอนรับข้อมูลจาก Worker และตอนส่งข้อมูลกลับหลังเจอ 409 การแก้ย้อนหลังคง ID และเวลาของกะไว้ ใช้อัตราที่แก้ล่าสุดกับระยะของกะที่ชนะ แล้วหากำไรจากเงินสดของกะนั้น ถ้าเวลาแก้ค่าเสื่อมเท่ากันทั้งสองเครื่อง เลือกอัตราที่สูงกว่าและใช้ยอดค่าเสื่อมที่สูงกว่าเมื่ออัตราเท่ากันเพื่อให้ได้ผลเดียวกัน กฎนี้จำกัดเฉพาะค่าเสื่อม การแก้รายได้ชนกันเองยังใช้กติกาเดิม
- ตัวเลือกเริ่มที่เฉพาะรายการใหม่ อีกสองทางเลือกเป็นเดือนปัจจุบันเวลาไทยและย้อนหลังทั้งหมด มีตัวอย่างก่อนยืนยัน การคืนครั้งล่าสุดเก็บเฉพาะเครื่องและบัญชีที่แก้ หยุดเมื่อพบการแก้ภายหลังหรือรายการที่ถูกลบ ใช้กลไกย้อนกลับเมื่อเขียนหลายคีย์ล้มเหลว ไม่รับประกันกรณีระบบปิดกลางการเขียน ไม่มีการเปลี่ยนยอดยืนยัน Smart Pocket หรือรื้อประวัติ AUD-02
- AUD-FIN-01 ใช้ยอดเงินสดของทุกกะและรายการด่วน หักค่าใช้รถประจำวัน ค่าเสื่อม และเงินกัน พ.ร.บ./ภาษีรถ/ประกันตามลำดับเดียวกับ Summary หักยอดระดับวันครั้งเดียวในวันที่มีกะ เงินกันไม่ถูกนำไปเพิ่มรายจ่ายจำลองภาษี รายงานและ Coach ยังอยู่หลัง `?plus=preview`
- หลักฐานจาก `tests/driver-cost.test.mjs`, `tests/cloud-sync.test.mjs`, `tests/plus002.test.mjs`, `tests/plus003.test.mjs` และ `tests/frontend-v3.browser.test.mjs` รวมในชุดเต็ม CSP 1/1, Unit 389/389 (รวม TRUST-003 58/58) และ Chromium 152/152 ทดสอบ 320/360/390 px โหมดสว่างและมืด ใช้ข้อมูลจำลอง สองหน้าต่างแยกพื้นที่จัดเก็บ รวมถึง Worker กับ SQLite ในเครื่อง ทดสอบพร้อมกันและออฟไลน์ได้รายได้ 1,200 ค่าเสื่อม 50 กำไร 1,050 บาท ตัวอย่างอีกชุดเงินสด 765 ค่าเสื่อม 150 เงินกัน 10 ได้ 605 บาททั้ง Summary การ์ดสามธีม Coach และ PDF
- รอบ Chromium เริ่มต้นพบ Energy Share Card หมดเวลารอภาพ 7 วินาที รอบตรวจรับใช้ Chromium แบบวาดภาพด้วย CPU (--disable-accelerated-2d-canvas --disable-gpu) ไม่ปรับเวลา ไม่ลดข้อทดสอบ ให้ตรวจเวลาสร้างภาพบนมือถือจริงอีกครั้ง
- คงข้อยกเว้นเดิมเฉพาะ Python Browser สามกลุ่มและการเคลื่อนไหวเดิมของฟอร์มเติมน้ำมัน รอ Antigravity ตรวจ Worker, Routes และ D1 แยกก่อนทดสอบ Staging ด้วยมือถือสองเครื่อง ไม่มีการเปลี่ยน D1 Schema หรือ Deploy ในงานนี้ Production ยังล็อกอยู่

## 14 ธ.ค. 2569 · เปิดสมุดเติมน้ำมันในหนึ่งแตะ

Commit `feat(ux): add 1-tap fuel log shortcut and PWA app shortcuts` ต่อจาก `f5f0cee4` บน `feature/v3-smart-pocket-ux-polish` อ้างอิง Roadmap `d1ae78d` และ Design System `7906537`

- `public/index.html` เพิ่มปุ่มใต้แถบราคาหน้าจดวันนี้ เปิดฟอร์มเดิมและเก็บรายการที่กำลังแก้ รถ EV เปิดฟอร์มชาร์จเดิม คงเมนูรถและปุ่ม SOS
- `public/manifest.json` ใช้ `?action=today`, `?action=fuel` และ `?action=summary` ตามลำดับ หน้าแอปยังรับ `?shortcut=` เดิม ส่วน `public/sw.js` ตรวจเมนูใหม่เมื่อออนไลน์และใช้แคชเมื่อออฟไลน์
- ผ่าน CSP 1/1, Unit 390/390 รวม `tests/driver-tools.test.mjs` และ `tests/frontend-v3.browser.test.mjs` 161/161 ใน Chromium แบบวาดภาพด้วย CPU ไม่มีข้ามในชุดตรวจรับ ทดสอบสว่างและมืดที่ 320/360/390 px ปุ่มสูง 44 px ไม่ทับ SOS ตรวจเพิ่มในเครื่องด้วย Service Worker จริง เปิดได้ครบสามทางลัดเมื่อออฟไลน์ และกลับมาแก้รายการเดิมได้เมื่อใช้ตัวอักษรขนาดใหญ่
- พร้อมให้ Antigravity ตรวจบน Staging หลังได้รับอนุมัติ ตรวจการกดค้างไอคอนบน Android ทั้งแอปติดตั้งใหม่และแอปเดิมที่อัปเดตเมนู เพราะยังไม่ได้ทดสอบเมนูของระบบบนมือถือจริง ไม่มีการ Deploy หรือเปลี่ยน D1 และ Production ยังคงล็อก

## V3.0.2 Smart Shift Assistant · 18 ธันวาคม 2569

พัฒนาบน `feature/v3.0.2-smart-shift` จาก `656d21f` เท่านั้น รออนุมัติ Staging UAT

- `758505d` เพิ่มวงจรกะและการพักใน `public/index.html` ทดสอบด้วย `node tests/smart-shift.test.mjs`
- `723476e` เชื่อมตัวจับเวลา ฟอร์ม และร่างกะ เพิ่ม `public/icons/icon-shift-{start,end}.webp` ลงใน `public/sw.js` และปรับรุ่นที่ตรวจใน `tests/trust003.test.mjs` และ `tests/browser-regression.py`
- คอมมิตที่มีบันทึกนี้แก้การเทียบรายการหลังบันทึกและการรับเหตุการณ์อัปเดต เพิ่มการตรวจ Voice/Scan ใน `tests/plus-phase1.browser.test.mjs` และการย้ายตัวจับเวลาเดิมใน `tests/browser-regression.py`
- รัน `python tests/smart-shift.browser.py` ด้วย Python Playwright และ Chromium ระบุ executable ผ่าน VROOMI_CHROME ได้ ตั้ง SSA_SHOTS เป็นโฟลเดอร์เพื่อเก็บภาพ 8 ภาพ ใช้ข้อมูลสมมติบน loopback และ `?plus=preview`
- ผ่าน CSP/SRI, Node 402, SQLite 44, EV 3, Plus 15, Frontend 164 และตรวจเฉพาะส่วนซ้ำ 35 บนโค้ดสุดท้าย, browser-regression 26 กลุ่ม และ Smart Shift 9 กลุ่ม ทดสอบ 320/360/390/430 px รวมจอแคบและ Eye Shield
- ปิดเครือข่ายแล้วพบ ERR_INTERNET_DISCONNECTED จาก /api/me เหมือนฐานเดิม เปิดกะค้างและไอคอนได้ การหมดสิทธิ์จำลองด้วยการออกจาก Preview ต้องตรวจ Back, suspend/resume และอัปเดตบน iOS/Android ที่ติดตั้งจริงหลังอนุมัติ ไม่มีการเปลี่ยน Production หรือฐานข้อมูล

### UAT follow-up · 18 ธันวาคม 2569

- คอมมิต `fix(shift): preserve rapid payout drafts and polish status and bottom sheet` ต่อจาก `a73b099` แก้ `public/index.html` ให้บันทึกร่างก่อนเปิดหน้าต่าง เทียบสถานะกะ 7 ฟิลด์ และป้องกันการเขียนทับร่างจากอีกแท็บ ปรับสีสถานะและแผ่นเมนูชิดขอบล่าง
- ยืนยันบั๊กบนฐานเดิม เพิ่มการทดสอบใน `tests/smart-shift.browser.py` ผ่าน 10 กลุ่ม รวมกรอกยอดแล้วปิดทันที พักในอีกแท็บ และตรวจหน้าต่าง 320–540 px บน Chromium ผ่าน CSP/SRI, Smart Shift unit 8, Plus 15 และ Frontend ที่เกี่ยวข้อง 20
- เฉพาะ Staging ตรวจซ้ำบนมือถือจริงเมื่อเปิดคีย์บอร์ดและบนจอมี safe area ยังไม่เปลี่ยน Production
