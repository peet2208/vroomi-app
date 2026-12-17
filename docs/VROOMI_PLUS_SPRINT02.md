# VROOMI — Sprint 02 Plus Engine (Preview Mode)
Date: 2026-12-11 ICT | CEO authorized without another planning approval
Branch: feature/vroomi-sprint02-plus-engine
Base/frozen TRUST branch: feature/vroomi-trust-sprint01 @ 94183e1ff1078d8d2093cb97de72e194c8fccbb2.
Sprint 01: CEO accepted 8/8 including TRUST-007/008; Pending Batch UAT, frozen. Main remains 188d2ca8bbc223a0e0c364504e0f5f210192c043. Production LOCKED. Do not change either branch, merge, deploy, run production migration or access real user data. No payment, card, membership, paywall or reduction of free rights. One task = one commit. Before release: original consolidated TRUST gates, additional Plus gates, legal review, independent Risk & Audit and separate explicit CEO approval.

## Tasks
| Task | Deliverable | Status |
|---|---|---|
| PLUS-001 | Additive financial data foundation, optional detail and expense categories | CEO Accepted · Pending Batch UAT |
| PLUS-002 | Smart Profit Coach: net per hour/km/day, actual date/period, platform comparison, expense scenarios | Code Complete · Pending CEO review / isolated Batch UAT |
| PLUS-003 | Printable A4 Tax & Income Summary, supporting evidence checklist | Code Complete · Pending Full Batch UAT |

## PLUS-001 data contract
- Existing payout remains net receipts entered by user; existing energyCost, extra, cashFlow, net, wearCost, hours, dailyFixed, dates, platforms, and all calculation formulas unchanged. No new mandatory field or recalculation of old records. No invented gross, fees or withholding. Optional record.plusFinance absent for legacy/blank entries; version 1 fields grossSatang, platformFeeSatang, withholdingSatang are nullable nonnegative safe integers (satang; decimal input max 10 whole digits, 2 decimal digits, explicit 0 distinct from null). Never calculate tax liability from these fields. Values self-reported; not verified receipts or official withholding certificates. Invalid optional input blocks save only when preview is used and invalid details are present; user may leave blank. Reconciliation is derived from gross minus fees minus WHT minus payout when all three known; exact match or review difference, incomplete otherwise. Mismatch may reflect bonuses, refunds, other adjustments or timing; do not rewrite payout or assume tax treatment. Payout can include cash receipts; use platform statement/evidence to avoid duplicates and distinguish payouts from gross taxable receipts. No extra deduction of platform fees/WHT from existing net profit.
- Existing extraItems label/amount remain. Optional categoryCode on item: toll, parking, vehicle_cleaning, maintenance, vehicle_rent, vehicle_installment, vehicle_insurance, vehicle_registration, energy, communications, personal_or_mixed, uncategorized. Explicit selection overrides exact-label suggestion; unknown stays uncategorized. Quick expense remains unchanged; derive category from label. plusExpenseBreakdown uses existing extra as authoritative; missing item allocations go uncategorized, inconsistent total marked review without inflating costs. No tax deductibility inference; mixed/personal costs, rental vs installment principal/interest, actual vs estimated energy and depreciation need evidence and legal treatment. Energy cost stays separate (mode auto = estimate; bill = user-entered bill); wearCost is estimate, not tax depreciation; dailyFixed is per-date once, not per shift. Future report must not count these twice or classify them as automatically deductible. Report must show coverage of known vs unknown values, not sum unknown as zero.
- UI: preview via explicit URL query ?plus=preview on isolated preview origin only; default OFF; collapsed optional receipt detail, category selector only inside existing expanded expense rows. No billing or entitlement changes. Query is a local display flag, not authorization; after navigation/login may need to re-open query; never publish preview branch. In flag-off edits preserve existing optional finance and category. In preview edits restore fields; clearing all removes v1 finance extension; unknown future version preserved, not interpreted. No schema migration, API or D1 changes. Existing local scoped storage, cloud payload and JSON backup/restore transport whole record; existing CSV unchanged (does not include new detail; future PLUS-003 separate report). No new data sent to Google or Telegram. Privacy notice purpose/retention and data minimization review before release.
- Backward-compatible additive contract tested for known legacy shapes and unchanged source formulas. Not a universal guarantee across untested clients. Old clients may discard unknown fields on editing, same-account last-write-wins can overwrite newer records, browser quota and ~1M payload cap still exist (TRUST-009). Preview-only until version interoperability, edit/sync across devices, full backup/restore, storage failure and no loss verified; do not migrate old records by filling missing fields. No actual browser or production tests. No recovery promise for old losses.
- Files: public/index.html; tests/plus001.test.mjs; docs/VROOMI_PLUS_SPRINT02.md; AGENTS.md. One task commit includes this section. No other source files changed.
- Actual checks: existing 188 synthetic JS route/storage/UI/retention cases rerun on exact candidate HTML with unchanged source and existing harness cores in isolated JS runtime (mock D1/platform/crypto/network/DOM), PLUS-001 28 helper/integration/source-comparison checks passed. Existing 7 native WebCrypto + 44 SQLite (7+14+13+10) executed again on exact verified worker excerpts and original native scripts/schema/migrations in local Node/Python; extract hash 4017a772e4759193b35a86eae664a70a740fc565 (marker-only delimiters restored for runner); retention extract 9325a5629eb6e8aa05eb29828aae79d911576645. TOTAL 267/267 (239 prior +28 new; 216 synthetic/source checks +51 native). Full native checkout/browser/real D1/OAuth/Telegram not tested. No independent staging UAT or production verification. Reproduce in checkout all Sprint 01 test commands and node tests/plus001.test.mjs (requires frozen base commit locally).
- Plus UAT: flag off/on, no extra required steps, blank vs 0, decimal/partial/mismatch, edit and clear, categorized/unclassified expense, old data unchanged, mixed records backup/restore/CSV/sync, two accounts/devices, older client/version, storage quota and oversized payload, existing totals/history and per-day fixed once. All existing TRUST UAT gates stay mandatory.
- No production deploy/migration, main edit, frozen Sprint 01 edit, payment or marketing. Git tree had no workflow files; Cloudflare auto-deploy actual settings not independently verified. CEO owns verification before preview deployment. Next PLUS-002, separate commit after CEO review. Thai income tax expense options depend on applicable income category, year, actual eligibility and supporting documents; verify official sources before implementing simulations, do not assume 60% applies universally or treat WHT as an expense; disclaimer, not official tax advice. PLUS-003 reports self-recorded, never certificate/bank guarantee.

## CEO response to Brief #013
- PLUS-001 accepted 267/267 previously reported, Pending Batch UAT. PLUS-002 authorized immediately on same Sprint 02 branch, no separate planning approval. Preview only. Three views: actual profit/hour and/km with date/period insight; platform net receipts and profit/shift/hour; selectable hypothetical expense percentage vs recorded costs, not tax advice/eligibility. Full 267 regression + new checks. All release locks preserved.

## PLUS-002 — Smart Profit Coach (Brief #014)
Status: Code Complete · Pending CEO review and isolated Batch UAT. One task = one commit containing this section.
- Read-only Coach in history tab under existing ?plus=preview flag, default hidden, respects existing 7-day/month/all period filter and workspace guard. Uses current scoped records only, no new network call, no config persistence for simulator, no payment or gated existing free features. Existing history/daily profit calculations remain unchanged. Actual UI helper uses textContent not untrusted HTML. No worker, service worker, D1 schema or migration changes.
- Profit calculation: day net = sum of record cashFlow minus wearCost minus dailyFixed once on days with driving shifts; quick expenses included via saved cashFlow once; expense-only days are included in total and reported separately, not in per-hour/km/day-driving metrics or platform allocation. Invalid date/financial input suppresses affected results rather than silently adding 0. Profit/hour and /km use sum of profit divided by sum of corresponding hours/km only for complete driving days (all shifts have positive known denominator); coverage shown. Net/day average uses valid driving days. Best date by highest recorded daily net only if at least 2 driving days and all dated records valid; weekday insight by weighted profit/hour among at least 2 weekday groups with 2 complete distinct days each. These are descriptive historical comparisons, not a recommendation/prediction or universal peak-time claim.
- Actual time-of-day not available in legacy data: never infer from record save time. Added optional plusShiftPeriod in existing collapsed Preview details: morning 06–11:59, afternoon 12–17:59, evening 18–23:59, night 00–05:59, mixed or unspecified; self-reported main driving period, not GPS or exact start/end. No extra mandatory step, legacy remains unknown, flag-off edit preserves saved field, Preview edit can change/clear. Known tagged shifts with recorded hours and valid day costs enter weighted period comparison; mixed/unknown excluded; require at least 2 distinct dates in each of 2 comparable groups. Show coverage. Like PLUS-001, older editing clients may discard extensions; verify before release.
- Platform: group exact recorded labels (empty -> unspecified); total net receipts (payout), average net per shift and weighted profit/hour. Allocate shared daily fixed and quick costs equally across driving shifts of the same date solely for this estimated comparison; sum platform profit + valid expense-only profit equals overall valid profit. No duplicate fee/WHT deduction. Suppress missing financial or denominator metrics, one shift explicitly insufficient to infer performance. This allocation is an approximation, not actual platform-specific overhead; no platform winner or unsupported recommendation. If users drive multiple platforms in one shift, cannot infer per-platform split; separate shifts only if user records separately.
- Tax Simulator: user explicitly selects 50%, 60% or custom 0–100% (up to 2 decimal places); no default statutory rate or eligibility inference. Period basis = gross explicitly recorded in PLUS-001, not net payout. Compare hypothetical gross * chosen rate vs recorded cost (extra including quick expense once + user-entered energy bill + saved daily fixed once + known platform fees). Separate auto energy estimates, estimated wear, ambiguous energy and WHT (not expense). Recorded expenses may include mixed/personal costs, installment or duplicate real-world entries; no assumption of lawful deduction or documented actual amount. Suppress scenario if gross/fee/cost inputs incomplete or ambiguous nonzero energy; show coverage and mismatched receipt warning. WHT coverage separately, not used as deduction/credit calculation. Show hypothetical remaining amount before allowances; no tax payable, no tax brackets, no advice on method choice. Rates are arbitrary what-if inputs only. Thai official references: https://www.rd.go.th/2375.html (Royal Decree No. 11, categories and actual expense conditions); https://www.rd.go.th/5937.html (Revenue Code); https://www.rd.go.th/60580.html (FAQ, expense rates must follow law). Verify income category, current tax year, actual eligibility/evidence with RD or qualified professional before filing; this is not legal advice or certification.
- Files: public/index.html, tests/plus002.test.mjs, docs/VROOMI_PLUS_SPRINT02.md, AGENTS.md. Exact candidate HTML blob 330f672bc2a62f70f77c96bf28302a980b91821d; tests blob a6c70f6944e5c8f6debebfafb9aebed6299e4ec2. One commit; no change to existing tests.
- Actual test evidence: 188 TRUST synthetic JS harness cases + 28 PLUS-001 helper/source cases rerun on exact final HTML, new PLUS-002 33 cases including arithmetic, sparse data, period coverage, tax rates, legacy/free compatibility and actual render helper with synthetic DOM; 249/249. One intermediate run had HTTP Headers fixture lookup case-sensitivity error; corrected mock only, reran all suites, no assertions removed. Native 7 WebCrypto and 44 SQLite (7+14+13+10) actually rerun using existing local scripts, schemas and exact verified excerpts of unchanged worker. Native extract 4017a772e4759193b35a86eae664a70a740fc565 (two sentinel delimiters added for runner; removal and trailing newline normalization verified hash), retention extract 9325a5629eb6e8aa05eb29828aae79d911576645 verified; worker 07ce4097fcc31acce20f65d84d1faa463a7a71dd, schema 8430cc696f655cd6d5466a2d154ab1076507444f. Local native scripts and SQL hashes match GitHub. TOTAL 300/300 (267 regression +33 new; 249 synthetic/source/mock DOM +51 native/extracted). This was not a full native checkout or browser execution. Reproduce from checkout all Sprint 01 scripts, node tests/plus001.test.mjs and node tests/plus002.test.mjs (requires parent commits). No real OAuth/D1/Cloudflare/browser integration test or production access.
- Additional Batch UAT: preview flag OFF/ON; filters and empty/partial/negative records, complete day denominators, platform allocation and totals, quick-only dates, optional main period and edit/backup/sync/flag-off preservation, user-selected tax rate/unknown gross/fee/zero/mismatch; mobile layout, account switch/old client, large history performance. Existing TRUST/PLUS-001 gates unchanged. Check provider/PDPA purpose coverage and accountant review before release. Existing TRUST-009 capacity/concurrent overwrite/older client limitation not fixed here.
- Main and frozen Sprint 01 refs verified unchanged before commit. No merge, deploy, production migration, payment, actual data or marketing. Cloudflare auto-deploy remains unverified externally. Next PLUS-003 printable report, separate commit; distinguish self-recorded data, unknown coverage, actual vs estimated cost and WHT; no official tax/bank certificate, no financial acceptance guarantee.

## CEO response to Brief #017 / PLUS-003 (Brief #018)
- CEO authorized completing Sprint 02 after 100% Plus-only checks; defer the 239 TRUST cases to Full Batch UAT. This is a one-task commit waiver, not a release waiver. Status: Sprint 02 Code Complete 3/3 · Pending Full Batch UAT. Production LOCKED.
- Added read-only printable A4 report under the existing default-off ?plus=preview panel. Report selector independent of free history and Coach: 7 inclusive days; selected month; trailing 6 or 12 calendar months (current month to today plus 5/11 earlier months); selected calendar year Jan–Dec (current year to today); all. Bangkok date boundaries, explicit date range and actual recorded dates, inclusive endpoints, no future records in bounded periods. Invalid dates excluded from bounded reports with count disclosed; all includes invalid with warning. Month/year optional default current; reject future/malformed values. No report range setting persisted.
- Report separates net payout, known gross/fees/WHT with coverage, extra categories, energy bill vs estimate vs unknown, daily fixed once per driving date, estimated wear, and recorded net via existing Coach. Missing not zero, no duplicate fee/WHT deductions, no official tax liability/eligibility/certification or bank guarantee. Evidence checklist is advisory. No account identity, network/upload, external PDF library, worker, D1, service worker, migration, free feature or storage change. Native browser print dialog/Save as PDF; device support varies. Named A4 page scoped to print sheet; stale workspace guard, afterprint/failure cleanup. Browser pagination, cancel, mobile, account switching and actual PDF verification pending.
- Exact candidate automated result: PLUS-001 28/28 + PLUS-002 33/33 + PLUS-003 41/41 = 102/102 PASS (existing harness cores and new helper/source/mock DOM tests on connector-fetched exact source and historical baselines in isolated JS runtime, URLSearchParams fixture; no native checkout or real browser). Full Batch UAT target 341 tests (239 TRUST + 102 Plus) from checkout; all original TRUST/native tests not rerun in this task per CEO waiver. No real user data. Test file includes executable Node runner. New period tests include Bangkok rollover, leap February, year crossing, future/malformed input, inclusive boundaries, unknown dates, selection/fixed cost and actual mocked print UI.
- Files: public/index.html; tests/plus003.test.mjs; docs/VROOMI_PLUS_SPRINT02.md; docs/BATCH_UAT_PRE_RELEASE.md; AGENTS.md. One task commit with this section. No explicit deployment/merge, no main or Sprint 01 edit. No GitHub workflow files in base tree; Cloudflare external auto-deploy settings not independently verified; verify provider settings before staging access. Release gate remains HOLD pending all original TRUST and Plus UAT, provider/legal, independent Audit and separate CEO approval.

## EX-086–095 · Opt-in prototype · 18 Dec 2026 ICT

Branch `feature/v3.0-plus-trial-optin` from `f49e74a`. This handoff ships in the same
commit as the prototype. Roadmap `d1ae78d`, design system `7906537`. No main edit,
Production change, D1 schema change, payment activation or live deployment.

### Staging configuration and operating limits

- `wrangler.toml` selects `src/staging.js` only in staging. Enabling requires BOTH
  APP_ENV=staging and PLUS_TRIAL_OPTIN_ENABLED=1. Set the latter to 0 to hide the
  invitation and disable trial access. Existing Preview and Admin rules still apply.
  Leave PLUS_PREVIEW_OPEN=0 and use an ordinary Google test account without the
  preview URL, Admin or paid configuration for acceptance.
- Existing D1 tables cover driver sync, sessions, deletion, feedback and consent.
  None is a safe entitlement store. The first staging deploy would create an isolated
  SQLite-backed Cloudflare Durable Object namespace (trial-v1), separate from D1.
  Verify the staging slot, namespace, origin, D1, secrets and cost before deploying.
  Do not delete the namespace to switch off the feature.
- `src/worker.js` reuses session, owner and generation validation. The Worker signs
  the Google subject using a domain-separated HMAC. The private object receives
  only this pseudonymous key. A server transaction stores and checks the first
  start, 168-hour end, Bangkok daily usage and total dispatched image count. No
  client bearer grant. Repeated starts or a cleared device cannot advance the end.
  Rotating SESSION_SECRET would change that key. Before release, approve a stable
  key strategy, account deletion/retention rules, load testing and privacy review.
- PLUS_PAID_UNTIL_JSON is a staging-only server fixture mapping synthetic account
  subjects to expiration times in Unix milliseconds. Paid takes priority over
  preview/admin and trial. No billing verification or production subscription store.
- AI_SCAN_ENABLED=0 is the emergency stop and checked-in staging default. Use a
  separate STAGING_GEMINI_API_KEY only after staging approval. The trial path never
  falls back to GEMINI_API_KEY. Keep the existing minute limiter. The staging
  in-memory fallback is per isolate. One private ledger serializes image limits
  across isolates with a 120-second request lease. PLUS_TRIAL_IMAGES defaults to 5.
  PLUS_GLOBAL_IMAGES is set to 100 per Bangkok day across all tiers on this prototype.
  This conservative test value is not an approved production budget.
- `src/ai-scan.js` charges validated images immediately before dispatch. Invalid
  entries do not count. An over-limit batch is rejected as a whole. Provider errors
  after dispatch still count. Internal retries of the same image do not consume
  additional image slots. This is not a monetary cap on provider charges.
- `public/index.html` uses the supplied WebP from `public/assets/` and live Thai
  controls. The local invitation, dismissal and expiry notices are scoped to each
  workspace and device. Clearing storage can repeat a notice, never the trial.
  Only dispatched images are reported. Voice and Coach usage are not tracked.
  The support sheet is informational only. For a test LINE contact use
  TRIAL_TEST_LINE_URL (https://lin.ee/ test link) or TRIAL_TEST_LINE_QR set to
  /assets/staging-line-oa.webp after adding a test-only contact image. Both are
  absent by default. Never supply a payment QR or accept money here.

### Evidence and release gate

- `tests/ai-scan.test.mjs` uses mock Gemini and synthetic SQLite sessions. Includes
  two sessions, logout/replay, account isolation, 168-hour boundary, paid priority,
  admin, preview, ordinary user, concurrent charges, invalid images, quota and OFF.
- `tests/plus-phase1.browser.test.mjs` covers the invitation, first save, history,
  dismissal, Google prompt, retry, reload, device clock, offline expiry and recovery.
  Chromium checked the card at 320/360/390/430, light/dark and reduced motion.
  Manual screenshot review at 320 confirmed the Thai badge and controls. The
  original image has small embedded text at 320. Accessible alt text is included.
- Local workerd with the bundled staging class returned identical expiration for
  two starts, accepted one of two concurrent 4-image charges and left 1 of 5.
  Staging dry-run and CSP/SRI passed. Run node tests/check-inline-csp.mjs,
  each tests/*.test.mjs and tests/*sqlite.test.py, plus tests/browser-regression.py
  with the legacy through RC2 fixtures documented in VROOMI_V3_STAGE2.md.
- Staging returned HTTP 200 but its page differed from the base (EV and Coach
  changes absent). Wrangler reported no authenticated account. Confirm ownership
  of the existing staging build before replacing it. Live Google, two physical
  devices, real isolated provider costs and release audit remain outstanding.
  Production requires separate approval after the pitch. Do not promote this
  staging-only storage configuration to production.
