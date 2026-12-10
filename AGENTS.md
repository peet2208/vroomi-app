# Vroomi — AI Engineering & Executive Board Operating Rules

Status: CEO-approved direction, not a release authorization.
Date: 2026-12-10 (Asia/Bangkok).
Repository: peet2208/vroomi-app
Active sprint branch: feature/vroomi-trust-sprint01

## Mandatory for every agent (Codex, ChatGPT, Google Antigravity and others)
Read this file and docs/VROOMI_TRUST_SPRINT01.md before editing. Do not assume previous chat context is accurate. Inspect actual branch, git status, commits and source. Do not overwrite another agent's uncommitted changes. Coordinate one writer per task; commit small changes; record tests and handoff. This file is a shared instruction document, not a guarantee that any external AI auto-loads it.
Keep UI Thai, mobile-first and the current 10-second logging workflow. Preserve existing free functions, history, export, guest/offline mode and both existing origins (vroomi.app and vroomi-app.peet2208.workers.dev). Browser storage is origin-specific; do not redirect old guest users, clear localStorage, or silently copy data between accounts/origins.
Do not use actual user records, tokens, secrets or production DB contents in AI prompts, logs, fixtures or commits. Use synthetic test data only.
No production deployment, production migration, destructive DB operation, credential changes, main edits, merge, or real marketing publication without the required approval and verification. Check CI and Cloudflare auto-deploy settings first; use isolated preview/staging with separate D1 and OAuth configuration. Never point preview tests at production D1.
Do not change financial calculations, historical snapshots or free entitlements as incidental changes. Backward compatibility is required. Never treat a signed cookie as encrypted. Do not promise tax/bank acceptance or insurance eligibility.
Before release, require Risk & Audit review with reproducible evidence and CEO release approval. If any P0/P1 risk remains unresolved or a release gate is unverified, stop and report.

## Business decisions
- BD-001 keep existing features free; no six-month history paywall.
- BD-002 develop Plus; final pricing/payment release not approved.
- BD-003 develop Tax and Income Passport; supporting reports only; verify tax treatment and bank acceptance.
- BD-004 develop Care; insurance sales only after licensing and applicable requirements are verified.
- BD-005 simulated AI Executive Board; CEO retains decisions.
- PD-001–010 privacy principles approved: minimize data, lawful purpose, no sale, no automatic sharing to financial/insurance partners, separate marketing choice, rights handling, limited access, security and incidents, retention, third-party/cross-border review.
- EX-001 read-only audit approved; EX-002 2570 roadmap preliminary; EX-003 Sprint 01 approved; EX-004 separate branch; EX-005 Risk review before merge/deploy; EX-006 marketing in parallel.
- CEO instruction at meeting #003: no impact to current users; support alternate AI when quota is exhausted.

## Handoff protocol
At each task start: read current branch and latest handoff; declare scope and acceptance criteria. At each task end: update sprint document with status, changed files, commit, tests (actual results only), risks, blockers, next smallest task, and whether anything touched production. Do not mark complete without evidence. Never reset or force-push another agent's work. If switching AI, commit safe work or explicitly note pending changes and stop previous writer.
CEO report in Thai: outcome, 1–3 critical findings, example impact, decisions required, actual tests, blockers, and production impact. Detailed technical evidence stays in GitHub.

## TRUST-003 account isolation (mandatory)
Follow Phase 1A/1B and test gates in docs/VROOMI_TRUST_SPRINT01.md. Never auto-merge unowned legacy or Guest records into a Google account. Preserve old records; one-click explicit import after confirmed cloud read, with source count, destination account, defer and frozen owner claim. Backup/restore is optional, not required. Bind every cloud sync/logout request and response to the selected account, invalidate stale tabs, and require a successful matching cloud read before upload. Never bypass owner checks to make old clients work. Rehearse the old-client/service-worker upgrade and migration/recovery on isolated staging before release; no main/production work until Audit and CEO approval. Run `node tests/trust003.test.mjs` locally and report actual results; isolated tests do not replace browser or actual OAuth/D1 staging acceptance.

CEO #005: TRUST-009 general 2,000-record cap deferred to next sprint, not a TRUST-003 release gate; never silently truncate an import. Use docs/TRUST003_STAGING_UAT.md (six checks). Reject legacy requests without owner and trigger safe app/SW update; never replay unsafe writes. CEO verifies isolated Cloudflare settings; no release without UAT/Audit/CEO approval. Growth continues independently, no unapproved spend or publishing.

CEO Brief #006 decision (2026-12-10): TRUST-003 Code Complete (Pending Batch UAT); preserve six-item checklist. Complete security code in feature/vroomi-trust-sprint01: TRUST-004 then TRUST-001; one task = one commit (code + tests + sprint handoff), 100% automated checks, unrelated limitations to backlog. Consolidated Staging UAT only after security group, then Audit/CEO release approval. No main edits, merge, deploy or production migration. CEO owns organic marketing. TRUST-004 uses opaque revocable origin-bound D1 sessions and independent SESSION_SECRET; additive staging SQL and re-auth/SW upgrade must be tested before release; never bypass session or owner guards.

CEO Brief #007 acceptance: TRUST-004 Code Complete (Pending Batch UAT); retain one-time Google re-login release message. TRUST-001: Telegram allowlist only numeric case ID, fixed category and server timestamp; never pass user text, contact, email, name, subject, or device details. D1 must persist before notification. Admin reads require verified revocable Google session, exact server-side ADMIN_GOOGLE_SUBS, same-origin request, live-session SQL predicate and no-store/no SW caching. Keep driver feedback Guest-friendly, no extra click. Phase 1A code complete after TRUST-001; wait for CEO Phase 1B decision and consolidated UAT. One task = one commit, no main/merge/deploy/production migration.

CEO Brief #008 decision: Phase 1A accepted 3/3 (Pending Batch UAT). Phase 1B authorized; TRUST-002 first, TRUST-006 next. Account deletion must be self-service with exact typed confirmation, authenticated owner/origin/generation guard, atomic account + all sessions + linked feedback deletion, no stale resurrection, no unrelated local/cloud deletion, transparent backup/unlinked feedback limits. Do not guess feedback ownership. New generation after deletion must never auto-import old data. Use separate default-off marketing opt-in in TRUST-006; no consent bundling or forced marketing. One task = one commit, run all regressions and new tests; no main/merge/deploy/production migration; batch UAT and CEO release gate unchanged.

CEO Brief #009 decision: TRUST-002 CEO Accepted (Pending Batch UAT); TRUST-006 authorized. Marketing consent separate from service, default OFF, first-party Vroomi email only with versioned Thai wording covering news/tips/benefits and driver ancillary products/services including vehicle care and insurance; explicit server-authoritative grant and withdrawal, append-only evidence with owner/session/generation guard, no stale replay/backup restoration, no forced consent, no marketing sending/sharing by default. Consent does not waive legal/insurance obligations or cover materially changed purposes/channels/recipients. Privacy Center provides local/cloud driver downloads, rights request and TRUST-002 deletion; full notice controller/contact/retention/transfer details must be finalized before release. One task=one commit, rerun all regressions, Batch UAT only after group complete, no main/merge/deploy/production migration.
