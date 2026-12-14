# Vroomi Plus Phase 1 — AI Scan + Cash Quick Add + Thai Voice Logging Handoff

Date: 2026-12-14 (Asia/Bangkok)  
Branch: `feature/v3-smart-pocket-ux-polish`  
Base Commit: `f3daa1b61f09b3a6ee48e1734c61865ee54018af`  
Production Status: **STRICTLY LOCKED (V2.5.4 untouched)**

## Architecture (Zero Fixed Monthly Cost)

1. **AI OCR (`src/ai-scan.js` + `src/worker.js`)**
   - Endpoint: `POST /api/ai-scan`, `GET /api/ai-scan/status`
   - Default model: `gemini-2.5-flash-lite` (read from `GEMINI_MODEL` via strict allowlist; never auto-upgrades to expensive models).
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
