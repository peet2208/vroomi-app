# Vroomi V3 Driver Tools — Feature branch only

Base: `feature/vroomi-v3-on-v252` at `3d33e465`. Target: `feature/vroomi-v3-driver-tools`.

- No production deployment, migration or main/backup updates.
- 2×2 large buttons for drivers. Vehicle settings, fuel logs, fuel prices, SOS, maintenance and documents remain in the original panels, accessible through “รถของฉัน & ดูแลรถ”.
- Airport cards only show a real arrival count when the per-airport `updatedAt` is less than 90 minutes old and `arrivalsNextHour` is a verified nonnegative number. No live feed is provided in this stage. Peak-hour fallback is indicative only; it must NOT be interpreted as live demand, guaranteed customer volume or an airport queue forecast.
- Event cards show only events with `verified:true`, an explicit local date (today or tomorrow), venue, title and estimated end time. Production ingestion must verify event sources and record provenance before enabling.
- Data file `public/data/hotspots.json` is served at `/data/hotspots.json`. Example daily GitHub Action validates stale values and removes expired event entries. It is NOT an upstream live-flight/event scraper. Hosted Action schedule is inactive unless explicitly enabled on the default branch; no deployment happens here.
- Fare: distance × (1 or 2) × (automatic energy cost per km + wear rate) + toll/parking + desired profit, rounded up to whole baht. Price is a quote estimate, not guaranteed actual profit. Return trip assumes same total route distance in both directions. Does not silently mutate the user's config or historical logs.
- Test command for standalone checks: `node --test tests/driver-tools.test.mjs`. Full existing browser regression requires Playwright/Chromium and should be run in an environment with project dependencies installed.

## Local acceptance on 2026-12-11 ICT

Reviewed the seven changed files from `1bc1f0e` against their GitHub blob SHAs. Fixed the inline CSP hash, touch target and sheet sizing, focus on entering and leaving vehicle tools, the quote's settings breakdown, and Google Maps driving links. Updated the two browser suites to use the vehicle card as the new entry point and made the legacy offline scenario disconnect its loopback fixture.

- **381/381 checks:** 240 Trust and SQLite, 102 Plus, 13 Worker integration, 4 Driver Tools unit, 11 Chrome scenarios, 10 legacy Chrome regression scenarios, and 1 CSP check.
- Car care persisted the insurance, compulsory insurance, and tax dates with the Buddhist-calendar picker. Mileage reset survived reload. EV still opened charging, car care, and SOS.
- At 320 px, the quote used ฿35/litre, 14 km/litre, and ฿1.50/km wear. A 100 km example with ฿100 extras and ฿500 desired profit returned ฿1,000 one-way and ฿1,400 round-trip. Chrome read both quoted prices back from the clipboard. Stored settings and shifts matched their pre-quote values.
- Browser fixtures opened route URLs for BKK, DMK, and a verified example event. The visible Chrome preview also opened the real BKK route in Google Maps. The included data still has no live arrival feed or current event records.
- Chrome was left on the Tools tab at mobile width with synthetic examples. This was a mobile UX inspection without a participant study.
- Cloudflare showed `main` as the production branch. No production deployment, migration, database use, or change to `main` or `backup/v2.5.2-production`.

## 2B-2 · Customer offer · 2026-12-12 ICT

The commit adding this section on `feature/v3-unified-base` includes `public/index.html` and `tests/frontend-v3.browser.test.mjs`. The existing quote and clipboard workflow remains the default. The second mode takes the customer's total offer, doubles only the one-way distance for a round trip and subtracts energy (including the configured gas/petrol blend), configured wear and one toll/parking total. It leaves shifts, daily snapshots and vehicle preferences alone.

- Compare the unrounded margin against ฿2 and ฿5 per km. Below ฿5, target costs plus ฿5/km and round up by ฿50 for targets under ฿1,000 or ฿100 from ฿1,000. Empty return is a reminder only for one-way trips above 40 km.
- Local RC2 checks passed 403/403 with synthetic data. This includes 342 Trust/SQLite/Plus checks, 37 Node integration, tools and Chromium tests, 23 loopback browser scenarios and CSP verification. Three new Chromium cases cover the offer, reminder and dual-fuel calculation.
- Next check text scaling on the same sheets. Real-device acceptance and release approval remain pending. No production access or deployment.

## AUD-02 and AUD-08 · 2026-12-12 ICT

This commit on `feature/v3-unified-base` follows `740f7e3b`. See [Master Roadmap](VROOMI_MASTER_ROADMAP.md) for audit status.

- `public/index.html` stores the prior monthly installment and monthly tax/insurance target together with new settings under the existing scoped config. A closed Bangkok month with history gets one entry, including zero amounts. The monthly card and monthly export read the same targets. Missing or invalid entries fall back to current settings. The original daily ledger and shift calculation remain unchanged.
- `src/sync-merge.js` keeps closed months when an older client submits a whole-map edit. The existing JSON merge fills missing months. A client handling a revision retry also checks for older records that were absent on the offline device.
- Both charter modes use the configured automatic fuel blend or EV tariff. Bill entries, draft efficiency overrides and one-shift gas-only or petrol-only selections do not change the vehicle basis for a quote.
- `tests/cloud-sync.test.mjs`, `tests/frontend-v3.browser.test.mjs` and `tests/driver-tools.test.mjs` cover SQLite revision sync, November/December and Bangkok year rollover, disabled costs, a 409 retry, both fare modes and raw energy parity. Run the three scripts with Node's test runner and the fixture setup in [Stage 2](VROOMI_V3_STAGE2.md).
- Local gate passed 427/427 checks (342 Trust/SQLite/Plus, 61 Worker/tools/Chromium, 23 loopback scenarios and CSP). One parity test covers 5,184 input combinations. No deployment, schema changes or production access. Real account acceptance remains an isolated staging step after AUD-01.
