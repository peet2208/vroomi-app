# Vroomi V3 Stage 1 backend handoff

Branch `feature/vroomi-v3-on-v252` starts from V2.5.2 (`ecfc4d4`) and integrates the Trust backend from `6bdaa7e`.

- OAuth requires PKCE S256, an independent session secret, and host-bound revocable D1 sessions. Protected routes require the matching account, origin, and deletion generation where applicable.
- Sync keeps the V2.5.2 merge, revision, conflict and Undo behavior. Reads join against a live session, while the compare-and-swap update checks the session and the expected revision in one statement. Sync never creates an account row.
- Feedback remains open to guests. Telegram receives the case ID, fixed category, and timestamp only after D1 persistence. The admin inbox uses the server-side Google-subject allowlist and no-store responses.
- Account deletion invalidates all sessions and removes linked data atomically. Consent uses a versioned append-only history. Retention remains disabled by default and has no HTTP endpoint or cron configuration.
- Static files and the V2.5.2 fuel-price and campaign handlers stay in place. Auth and private APIs can set a stricter `no-referrer` policy. Public responses retain the V2.5.2 header policy.

## Local regression

Run from the repository root with Node 24 and Python 3 with SQLite.

```powershell
node --test tests/cloud-sync.test.mjs
node tests/check-inline-csp.mjs
Get-ChildItem tests/trust*.test.mjs | ForEach-Object {
  node $_.FullName --backend-only
  if ($LASTEXITCODE -ne 0) { throw "Failed $($_.Name)" }
}
Get-ChildItem tests/*_sqlite.test.py | ForEach-Object {
  python -X utf8 $_.FullName
  if ($LASTEXITCODE -ne 0) { throw "Failed $($_.Name)" }
}
```

The Trust suites keep their client assertions for Stage 2. Run them without `--backend-only` after integrating the frontend, then run the Plus and browser suites. The Stage 1 branch still serves the V2.5.2 frontend, which lacks the Trust account headers and cannot use the new cloud sync contract. Plan a compatible frontend and service worker rollout before any deployment. The Stage 1 checks use synthetic data and local SQLite. Real OAuth, Cloudflare D1, and browser acceptance remain pending.

On 2026-12-11 ICT, the Stage 1 scope passed 190/190 checks locally with Node 24.18.0 and Python 3.12.14. This includes 133 Trust Worker and WebCrypto checks, 12 V2.5.2 Worker integration checks using SQLite and simulated providers, 44 Python SQLite checks, and the V2.5.2 inline script and CSP check.

## Isolated D1 setup

Use `schema.sql` for a fresh database and retain the separate V2.5.2 campaign migration. For an existing isolated copy of V2.5.2, confirm the baseline `feedback` table exists, then apply `sql/trust004_sessions.sql`, `sql/trust002_deletion.sql`, `sql/trust006_consent.sql`, and `sql/trust005_retention.sql` in that order. Track the one-time feedback column migration and keep foreign keys enabled. Configure the isolated HTTPS OAuth callback and `AUTH_ALLOWED_ORIGINS` for the staging host. Production deployment and migrations are outside Stage 1.
