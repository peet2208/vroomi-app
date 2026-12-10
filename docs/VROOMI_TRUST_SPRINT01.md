# VROOMI TRUST — Sprint 01
Updated: 2026-12-10 (ICT). Owner: CEO. Branch: feature/vroomi-trust-sprint01.
Status: TRUST-003 Phase 1A/1B implemented in feature branch; isolated synthetic harness 41/41 PASS; ready for static/code review only. Browser/staging and release gates remain open. No production release approved.

## Baseline
Read-only audit inspected commit 188d2ca8bbc223a0e0c364504e0f5f210192c043 (worker.js, index.html, schema.sql, sw.js). Production parity not established. GitHub reported no push workflow runs for this commit; Cloudflare auto-deploy and preview bindings still unverified. Do not run application code, migrations or preview against production until isolated configuration is confirmed.
Existing app uses guest-first localStorage, Google OAuth, D1 JSON sync, feedback with optional Telegram, and analytics. Preserve old and new origins, snapshots, export, offline operation and all existing free functions.

## Backlog and acceptance
| ID | Priority | Task | Acceptance |
|---|---|---|---|
| TRUST-003 | P0 | Account isolation | A logout then B login never reads/uploads A's records; guest import explicit; legacy unowned local data preserved and quarantined pending ownership choice; same-account re-login works; no stale async sync across users; test both origins and two tabs. |
| TRUST-001 | P1 | Feedback data minimization | Telegram notification only reference/category, no message/contact/email/UA; D1 remains available for authorized support; no raw personal logs; verify runtime settings and retention. |
| TRUST-002 | P1 | Account/data deletion and rights | authenticated request, explicit confirmation, revoke sessions, prevent stale clients resurrecting deleted data, handle backups/retention/legal exceptions and feedback linkage; distinguish local deletion, cloud deletion and logout; export before deletion optional. |
| TRUST-004 | P1 | Session hardening | mandatory independent signing secret, minimize token claims, revoke/expire sessions, secure cookie and CSRF/origin checks; migration preserves user data and planned re-auth only if needed. |
| TRUST-006 | P1 | Privacy notice and center | accurate controller/contact, categories, purpose/basis, recipients, transfers, retention, rights, complaint channel; disclose feedback and analytics; separate opt-in marketing; no forced unrelated consent. |
| TRUST-005 | P1 | Retention | documented purpose-based retention for account, backups, feedback, logs and requests; no arbitrary six-month paywall; no automatic destructive cleanup without review. |
| TRUST-007 | P1 | Provider and cross-border review | inventory Google, Cloudflare, Telegram, fonts/analytics; verify actual settings, contracts and applicable transfer safeguards. |
| TRUST-008 | P1 | Incident response | incident register, containment, risk assessment, notification process and drills; legal review before claim of compliance. |

## TRUST-003 — Phase 1A / 1B (2026-12-10)
Phase split defined for implementation in this sprint; no production release approval.
- 1A: server-side account binding. /api/me exposes stable Google subject ID; sync GET/POST require expected owner header matching signed session, return 409 on mismatch and 428 for missing owner. No writes to D1 on mismatch. Logout protects against stale tabs. No schema changes. Old unguarded clients need a refresh; compatibility rollout must be rehearsed before production.
- 1B: client-side account isolation. Scope all personal storage keys by stable account ID; preserve legacy keys in place. Guest data remains usable before first authenticated transition; after transition use separate guest workspace. Never auto-import unowned data. Offer explicit ownership-confirmed legacy/guest backup recovery; no silent deletion or overwriting. Keep each tab's scope immutable, invalidate on workspace change and block stale sync. Offline uses last known local workspace with cloud writes disabled until verified; no claim of authentication while offline. Require successful same-owner remote read before any upload; never push on failed initial read. Logout only switches to guest after confirmed success.
- Both origins remain independent local storage; no cross-origin redirect, no data copying by default. Never alter calculations, historical amounts, or free entitlements. Test synthetic A/B, guest, legacy, offline, two tabs, failed reads/writes, and stale request. Full browser/staging and old-client upgrade required before release.
- Any historical pre-upgrade local data is unowned: existing guest can read it until an authenticated transition; do not assert historical ownership. Explicit recovery must warn users to only recover their own records. Browser local isolation is not encryption or protection against a person with device/DevTools access. Existing backups can still be explicitly restored by the user.
- Phase 1A/1B code and isolated unit tests only; no main/production changes, no DB migration, no real customer data. Risk & Audit and CEO approval required before release.

## Release gates (all required)
1. Confirm deployed commit, actual Cloudflare CI/branch behavior, separate staging D1/OAuth and both domains; never run against real customer records.
2. Synthetic regression tests: old guest records, same account sync, A/B switch, two tabs/devices, offline reconnect, failed local writes, delete/restore, daily fixed cost, historical calculations, export, OAuth both origins, rollback; no silent data loss.
3. Backward-compatible migrations and tested backup/restore plan; no destructive changes; review old clients/service worker cache.
4. Risk & Audit review with evidence, legal review for PDPA, CEO explicit release approval. Monitor post-release only after approval.
5. No production deploy or merge in this sprint until gates met.

## Handoff
- Completed: read-only initial audit, separate branch created, AGENTS.md shared rules.
- Current blocker: Cloudflare production/preview configuration not verified; no runtime test environment or deployment access established here.
- Next smallest task: Risk & Audit review of TRUST-003 code and synthetic test evidence, then verify isolated local/staging D1 + OAuth and execute browser acceptance. Do not merge/deploy.
- Marketing parallel: prepare draft education content; use aggregate non-identifying metrics only; no publishing or paid spend without instruction.
- CEO brief: report actual actions and tests, blockers and production impact. Do not mark untested changes complete.

## TRUST-003 implementation handoff — 2026-12-10
- Phase 1A: worker.js expected-owner header checked before D1 or request-body processing; HTTP 401/428/409; same-owner response marker; logout account binding; /api/me includes subject; invalid persisted JSON and non-object/array payload fail closed.
- Phase 1B: index.html selects scope before loading personal records; 7 personal keys per account; no automatic legacy/guest import; legacy source remains intact; explicit owner-confirmed JSON recovery using existing backup/restore; immutable tab scope and active-marker invalidation; offline last-known local scope without cloud authentication; no upload until successful owner-matched GET; stale response ignored; storage failure and oversized payload warnings. Financial calculations unchanged.
- Code commits: 3e439987455de737e374102fc7c26579fd810d4b, d4fd92fcc366d6f186ebda30f8c2aa311c6a6eea, 1674c0edc642a148ab158b7788a19e67f51b80ef, 7df875be07f492fe68d6d7a138723351684c5426, a599a20903f8926b9363df063b2d330dfeb8145c.
- Test commits: 11b60720a36ec4b984884279662537a1c976c95b, 5b718e47399b27992006737109d8feadd874ac66.
- Test evidence: 41/41 synthetic tests PASS executing the test harness core against fetched feature-branch source in an isolated JS runtime. Actual worker routing with mock session and D1; actual client storage/identity/sync functions with mock browser and fetch; syntax compilation. No real OAuth/session cryptography, DOM/Service Worker, browser multi-tab/device, actual D1 or production network tested. Reproduce locally with `node tests/trust003.test.mjs` (Node runner command not itself executed here).
- Important limitations: historical raw legacy records have no verified owner. Recovery is explicit export, not automatic or verified ownership; existing restore may overwrite current records, warn users and require a safe migration/restore rehearsal before release. Local scope is not encryption; cached account records remain accessible offline on that device. New server rejects legacy clients with 428 until refresh, so rollout must ensure compatible app shell/cache and avoid silent loss of pending writes. Same-account concurrency and existing 2,000-record limits remain pre-existing data integrity issues to assess prior to release. Current branch baseline not confirmed equal to deployed version.
- Production: no main edits, merge, migration, deployment command, production D1 access or real user records. Cloudflare automatic preview/deploy behavior unverified.
- Risk gates: browser A→logout→B and A re-login; guest migration/backup recovery, including nonempty cloud; offline/reconnect, two tabs, old service worker/client, local quota failures, both origins, real OAuth/D1 on separate staging; verify rollback and actual deployed baseline; Audit signoff and CEO release approval.
