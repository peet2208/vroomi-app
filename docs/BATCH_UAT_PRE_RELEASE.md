# VROOMI — Batch UAT & Pre-Release Gate (one-page operational checklist)
สถานะทุกข้อ: PENDING / Production LOCKED. วันที่: ____  Candidate SHA: ____  CEO: ____  Reviewer: ____
ใช้บัญชีทดสอบ A/B/admin และข้อมูลสังเคราะห์เท่านั้น; ห้ามใช้ production DB/credentials. ช่องติ๊กคือหลักฐานผ่านจริง ไม่ใช่อนุมัติล่วงหน้า. เก็บหลักฐานที่ redact ในพื้นที่จำกัดสิทธิ์.

| ✓ | Gate | หลักฐานขั้นต่ำ |
|---|---|---|
| [ ] | 1. Isolated staging | ตรวจ Auto-deploy/branch, DB binding แยก, HTTPS origin/OAuth callbacks, independent SESSION_SECRET, ADMIN_GOOGLE_SUBS, Telegram test chat หรือ disabled; ไม่เปิด retention จริง; ยืนยัน deployed baseline และ rollback |
| [ ] | 2. Schema + full regression | Fresh DB ใช้ schema.sql หรือ existing staging DB ตามลำดับ TRUST-004 → TRUST-002 (ALTER ครั้งเดียว) → TRUST-006 → TRUST-005; backup/schema/FK; รัน test scripts ทั้งหมดจาก checkout (ฐาน 239 กรณี) และบันทึกผลจริง 100%; ไม่มี production migration |
| [ ] | 3. TRUST-003 + 004 | ทำครบ 6 ข้อใน TRUST003_STAGING_UAT.md: A/B, legacy import/defer, offline/หลายแท็บ/สอง origin, Guest/calculation/export; OAuth PKCE/relogin, logout/replay/expiry/wrong origin, D1 outage, SW upgrade และ unsaved draft; ไม่สูญข้อมูล |
| [ ] | 4. TRUST-001 | Guest/signed-in feedback, D1 write before alert, Telegram payload เฉพาะ case/category/time, non-admin denied, admin inbox/no-store; ปิด Telegram หาก vendor review ไม่ผ่าน |
| [ ] | 5. TRUST-002 + 006 | cancel/wrong phrase/backup; delete A และทุก session/linked feedback/consent โดย B ไม่กระทบ; stale OAuth/device/epoch denied, recreate empty/OFF; opt-in/withdrawal/history across devices, offline/conflict, rights form/exports, free usage unchanged |
| [ ] | 6. TRUST-005 + recovery | Disabled/dry-run no writes, staged bounded cleanup/holds/error/repeat, financial+consent+guard unchanged; >2000 save/merge and old tombstone, capacity error visible; isolated restore reconciles deleted accounts/records/withdrawals, revoke restored sessions, fail closed if missing evidence; no unsafe rollback |
| [ ] | 7. TRUST-007 + notice | CEO verifies controller name/address/contact, DPO applicability, rights handling, legal bases/retention/hold, provider roles/contracts/DPA/transfer safeguards, actual D1 jurisdiction/backup/logs and analytics/Fonts network; finalize notice; no marketing dispatch or insurance sale |
| [ ] | 8. TRUST-008 + release approval | Tabletop/kill-switch rehearsal, confirmed PDPC submission route/contact, recovery and notification plan; independent Risk & Audit review all evidence/no unresolved P0/P1; release note one-time Google login with legacy safety, staged rollout/monitor/stop plan; separate explicit CEO authorization before any main/merge/deploy/production migration |
 
Decision: ☐ HOLD (default) ☐ Ready for separate CEO release decision. UAT result ____ / 8; blockers ____; evidence location ____.
If any failed/unverified item: HOLD. No automatic promotion. Retention apply and marketing dispatch require separate approval. TRUST-009 remains backlog (capacity/large import/whole-payload concurrency); any actual data-loss or security failure remains a release blocker, not waived by backlog status.
Details: TRUST003_STAGING_UAT.md · VROOMI_TRUST_SPRINT01.md · TRUST001_ADMIN_GUIDE.md · TRUST005_RETENTION_RUNBOOK.md · TRUST007_PROVIDER_REGISTER.md · TRUST008_INCIDENT_RESPONSE.md.

## Sprint 02 / Plus gates — ALL PENDING
CEO Brief #018: isolated Plus-only code gate 102/102 PASS; 239 TRUST waived for this commit only. Full Batch UAT must rerun 341/341 (239 TRUST + 102 Plus), including native scripts from checkout; record real evidence, candidate SHA and reviewer. No release waiver.
- [ ] PLUS-001/002: flag off/on, no reduced free rights, sparse/legacy/zero/mismatch, complete denominators, daily fixed once, scenarios, older client/version, A/B workspace, edit/backup/restore/sync, capacity and large histories.
- [ ] PLUS-003: verify actual Chrome/Edge/Android/iOS print/Save PDF, A4 portrait, Thai glyphs, pagination, dark/light, empty/partial/negative data, cancel/reprint, unsupported print, no non-report UI, no external upload, account switch/logout/stale tab/failure/afterprint cleanup; all free functions and ordinary printing unaffected.
- [ ] Verify Bangkok boundary, 7 days, selected month/leap day, 6/12 calendar months including current through today, selected past/current calendar year, all, invalid dates and future exclusion. Reconcile exact dates, totals, known coverage, WHT/fees, expense categories and estimates; daily fixed once, quick expense once.
- [ ] Verify notice/purpose, legal/accountant and independent Risk & Audit review; no claim of official income/tax/loan certification. Confirm isolated Cloudflare branch/auto-deploy/DB/OAuth before opening staging. No release without separate explicit CEO approval. All eight original gates remain mandatory.
