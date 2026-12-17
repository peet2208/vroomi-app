# Vroomi Plus Phase 1 — AI Scan + Cash Quick Add + Thai Voice Logging Handoff

Date: 2026-12-14 (Asia/Bangkok)  
Branch: `feature/v3-smart-pocket-ux-polish`  
Base Commit: `f3daa1b61f09b3a6ee48e1734c61865ee54018af`  
Production Status: **STRICTLY LOCKED (V2.5.4 untouched)**

## Architecture (Zero Fixed Monthly Cost)

1. **AI OCR (`src/ai-scan.js` + `src/worker.js`)**
   - Endpoint: `POST /api/ai-scan`, `GET /api/ai-scan/status`
   - Default model `gemini-3.5-flash-lite`. HTTP 500 or 503 retries once, then uses `gemini-3.5-flash` (or default if Flash was primary) within the same timeout.
   - `GEMINI_API_KEY` is Worker Secret only (never in frontend/repo/logs).
   - Fail-closed guards: kill switch (`AI_SCAN_ENABLED=false`), missing key, missing rate limit binding/fallback, or disallowed model -> `503 DISABLED`.
   - Server-side auth & entitlement: requires verified revocable D1 session (`verifySession`), `X-Vroomi-Owner`, `X-Vroomi-Generation`, `X-Vroomi-AI: scan-v1`, same-origin CSRF check, and server-side allowlist (`PLUS_PREVIEW_SUBS` / `ADMIN_GOOGLE_SUBS`, or `PLUS_PREVIEW_OPEN=1` on `staging` only). Never authorizes via `?plus=preview`.
   - Configurable rate limit (default 5 req/min/user + IP limit + concurrency limit 2/user).
   - No D1 schema changes, no R2, no LINE OA Push, no paid Speech/OCR API.

2. **Financial Accuracy & Anti-Double-Counting**
   - Integer satang arithmetic in deterministic JS; AI never computes totals.
   - Extracts net driver earnings only; flags/blocks gross fare, wallet balance, withdrawal/payout slips, and outgoing/refund/top-up/unknown PromptPay transfers.
   - Multi-image up to 4 photos/round + `+ สแกนเพิ่ม`; partial failure preserves successful results.
   - Deduplication: image SHA-256 hash + semantic fingerprint (never amount alone) + overlapping period detection + cumulative snapshot proposal (e.g. 800 -> 1,500 proposes 1,500 instead of 2,300) + best-effort local history warning.
   - Weekly/monthly/multi-day/unknown period: yellow warning banner (`ภาพนี้อาจเป็นยอดหลายวัน กรุณาตรวจสอบก่อนใช้`) and excluded from auto-sum.
   - Never overwrites driver distance or work hours from app screenshots; never auto-saves.

3. **Cash / Off-App Quick Add (Free Utility)**
   - Secondary button `+ บวกเงินสด / งานนอก` under `#inp-payout`.
   - Zero AI, zero auto-save, integer satang math, double-tap guard, multi-round add/edit/undo, manual payout edit reconciliation, preserves existing notes (`เงินสด/งานนอก +X บาท`), ticks `งานนอก`.

4. **Energy Receipt AI Scan (Fuel / LPG / EV)**
   - Inside existing Fuel Logbook (`สมุดเติมพลังงาน`), gated by Plus Preview.
   - Reads station, date, energy family, total, quantity, unit price, discount/VAT/service/EV parking/idle fees with deterministic math & unit consistency checks.
   - Never guesses fuel subtype, never changes Fuel Mode, never overwrites ODO, uses existing save/edit/backdate/Undo 5s flow.

5. **Thai Voice Logging (`src/voice-parser.js` + `public/index.html`)**
   - Local Web Speech API (`SpeechRecognition || webkitSpeechRecognition`, `lang="th-TH"`), deterministic Thai number & command parser, zero Gemini calls.
   - Supports Thai numerals, colloquial spoken Thai numbers (`พันสอง`, `สองร้อยห้าสิบ`, `ห้าร้อยบาทห้าสิบสตางค์`), multi-app income, distance, hours, expenses, and energy.
   - Editable transcript preview before applying, ambiguous speech guard, repeated transcript dedup, PWA lifecycle auto-stop (`visibilitychange`/`pagehide`), safety banner (`กรุณาใช้เมื่อจอดรถปลอดภัยเท่านั้น`), and manual fallback.

## Privacy & PDPA
- Client Canvas preprocessing strips EXIF metadata, preserves number legibility (max 1600px JPEG), and optionally masks top/bottom status bars before upload.
- Explicit disclosure before scanning (`Google Gemini API`, no server retention of raw images/audio/PII).
- All AI endpoints return `Cache-Control: private, no-store, max-age=0` and are never cached by `public/sw.js`.

## 2026-12-17 · fix/ai-scan-voice-polish · base ca5668e

- This commit updates src/ai-scan.js, src/voice-parser.js and public/index.html. Grab dark labels, Bolt deduction total, per-image tip and campaign inclusion choices, spoken extras and per-shift km/L. Unknown inclusion requires a choice before splitting. Per-image fallback can incur extra API cost.
- Regression maintenance in tests covers the Thai date picker, stable V3 shell and previous cache, active-day snapshots, privacy poster, fuel warning and existing quick-save UI. The single light-mode gap text color correction brings the tested minimum to 7.46:1.
- Local synthetic checks passed. Node non-browser 91, SQLite 44, Chromium frontend 71 + 91, Plus and EV 16, Python browser 18 PASS groups using legacy 188d2ca. Inline CSP and EV SRI verified. Plus/EV and unit tests rechecked after grouped voice inclusion polish.
- Staging dry run confirmed vroomi-db-staging. No schema, production or Life changes. Verify live authenticated Gemini access, actual slip recognition and microphone on a phone separately. Do not merge as part of this handoff.

### 2026-12-17 · mobile speech follow-up on c39bffa7

- This commit updates public/index.html and src/voice-parser.js together. Thai and English STT variants feed the existing tip field. Standalone อิน and in require a numeric amount. InDrive and In Drive retain platform income. ทริป with a monetary amount is treated as a tip per mobile feedback. Review ambiguous transcripts before saving.
- Rates carry a unit through preview, overwrite confirmation and apply. Auto mode must match the active vehicle unit. EV input accepts หน่วย, kWh and spoken กิโลวัตต์ in the distance-per-unit phrase. No permanent setting changes.
- tests/voice-and-cash.test.mjs and tests/plus-phase1.browser.test.mjs cover typed transcripts and EV save/reset. Node non-browser 94/94, SQLite 44/44, Chromium 71+91+17 passed, Python browser 18 groups passed, CSP/SRI and isolated staging dry run passed. Physical microphone recognition still needs phone UAT. No production, Life or schema changes.

### 2026-12-17 · English Grab Driver labels on 83ca31a

This commit updates src/ai-scan.js and tests/ai-scan.test.mjs. Any of the five English Grab cues can correct a Bolt prediction independently of theme. Document eligibility and financial checks still apply. Node 96/96 including 16 AI Scan tests, Chromium 179/179, SQLite 44/44, Python browser 18 groups and CSP/SRI passed locally. Synthetic OCR responses only. Verify recognition with real English screenshots in both themes during staging UAT. No production or schema changes.
