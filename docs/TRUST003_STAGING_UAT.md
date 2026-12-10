# TRUST-003 — Staging UAT (CEO checklist, 6 items)
Status: NOT RUN. Use two dedicated Google test accounts A/B and synthetic data only. CEO verifies isolated D1/OAuth bindings, branch preview and production auto-deploy before testing. Record browser/OS, origin, commit and PASS/FAIL with sanitized evidence. Test both supported staging origin equivalents where feasible; never use production credentials or data.

| # | Test | Expected outcome | Result |
|---|---|---|---|
| 1 | On isolated staging, log in with Google A; record 2 shifts and a daily cost. Log out, log in B, then return A. | B never sees A data; A sees its own 2 shifts and unchanged costs; no mismatch write to D1. | Pending |
| 2 | Seed old-version local legacy records, including one already in A's cloud. Upgrade and sign in A; tap “นำเข้าบัญชีนี้” once. | Popup count/account correct; no duplicates or overwritten cloud values; new entries present; original retained; reload/retry does not duplicate. | Pending |
| 3 | Repeat with separate fresh legacy fixture; tap “ยังไม่นำเข้า”, reload, then import manually from Google Sync. Open B afterward. | Defer leaves data intact and no cloud import; manual import works; claimed source unavailable to B; if browser lacks Web Locks or quota fails, visible error and no partial upload. | Pending |
| 4 | Keep old app and old SW tab open, then deploy new build to isolated staging; cause old sync, inspect 428 and update behavior. | Old unsafe request denied; new SW cache/owner header active; once controlled, old tab updates/reloads, saved entries retained; no silent sync failure, no reload loop. Verify unsaved-draft handling; stop rollout if unacceptable. | Pending |
| 5 | Two tabs/devices, switch accounts mid-sync; simulate offline/reconnect and failed first GET. | Stale request rejected; no write to wrong account; failed GET/pending import blocks POST; local data preserved; successful reconnection restores valid sync. | Pending |
| 6 | Regression: existing Guest and signed-in user, export/restore synthetic backup, old/new origin storage independence, calculations and offline PWA. | Existing free features work; historical amounts unchanged, no unwanted redirect or clearing; verify staging DB isolation and release/rollback plan. | Pending |

Release requires completed UAT evidence, Risk & Audit signoff and explicit CEO release authorization. General 2,000-record limit is deferred to TRUST-009 and not a TRUST-003 release blocker; oversized import must not silently truncate. If any test fails, do not merge/deploy.
