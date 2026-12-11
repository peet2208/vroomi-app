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
node --test tests/cloud-sync.test.mjs tests/frontend-v3.browser.test.mjs
```

Set `VROOMI_CHROME` to a Chrome executable when using an installed browser instead of Playwright's bundled Chromium. For a static UI preview, serve the whole `public/` directory on loopback and open `/?plus=preview`.

On 2026-12-11 ICT, the local gate passed 362/362 checks with Node 24, Python SQLite, and Google Chrome. It covered 240 Trust and SQLite checks, 102 Plus checks, 13 Worker integration checks, six Chrome scenarios, and one CSP check. Chrome verified the two JSON restore and edit paths, A4 PDF output, account isolation and import, consent and deletion with backup, and the protected V2.5.2 tools and illustrations.

The older `tests/browser-regression.py` uses an actual loopback server for its service-worker lifecycle checks. Run it in an environment that allows those connections. Real OAuth and D1, rollout and recovery, and release approval remain staging gates. This branch receives no production deployment or migration.
