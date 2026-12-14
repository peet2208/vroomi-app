# TRUST-001 — Feedback Inbox: CEO admin guide
Status: code complete, not deployed. No credentials or live records in this guide.

## One-time setup (isolated staging only, after CEO approves Batch UAT)
1. Confirm separate D1 database, OAuth credentials/redirect URLs, SESSION_SECRET and AUTH_ALLOWED_ORIGINS (see TRUST-004). Apply the TRUST-004 additive sessions SQL to staging only if not already applied. TRUST-001 has no new schema.
2. Sign into the staging Vroomi app with the dedicated Google admin test account. On that origin, open browser DevTools Console and run the following self-account-only lookup:
   ```js
   fetch('/api/me',{cache:'no-store',headers:{'X-Vroomi-Client':'trust003-v2'}}).then(r=>r.json()).then(d=>console.log(d.loggedIn?d.user.sub:'Sign in first'))
   ```
   Keep the stable Google subject private; do not paste session cookies, credentials or account identifiers into chat, GitHub or Telegram.
3. In that staging Worker's server-side Variables and Secrets, set ADMIN_GOOGLE_SUBS to the exact authorized Google subject (comma-separated only if additional admin access is explicitly approved). No email-based permission or wildcard. Do not configure production yet. Do not reuse production credentials in staging. Staging Telegram settings, if tested, must point to a dedicated test chat/bot and synthetic cases.
4. Open the staging origin plus /admin/feedback in the same signed-in browser. Save a bookmark. A missing allowlist fails closed. A non-admin account gets 403; expired/absent session gets 401.

## Daily operation (after approved release)
- Telegram alert: "Vroomi Feedback #105", fixed category, Bangkok time only. No PII or user-supplied text; case ID is an internal reference.
- Open bookmarked /admin/feedback on the same origin, enter case number or tap newest case; click to open full message, optional contact, verified account email (if attached), technical details and time. No DB query required. Use earlier cases pagination or Refresh.
- Admin reads are read-only, authenticated and restricted. Never copy sensitive details into Telegram or third-party tools. Keep admin Google account protected (2-step verification recommended); revoke access via server allowlist and session controls as needed. Closing or hiding the page clears rendered case details, but does not revoke Google login. Log out via Vroomi when done on shared devices.
- If Telegram is unavailable the inbox still contains saved cases. If D1 is unavailable, the driver sees an error and can retry without a false success; no Telegram fallback.
- Production target after explicit release approval: https://vroomi.app/admin/feedback. This is a planned address; not live from this branch.

## API contract (internal)
POST /api/admin/feedback, Content-Type: application/json, X-Vroomi-Admin: feedback-v1, same-origin cookie and matching Origin.
List: {"action":"list"} or {"action":"list","before":105}. Detail: {"action":"detail","id":105}.
No write/delete/export endpoint, no CORS access, no caching. Page /admin/feedback is server-rendered without embedded case records; data reads use POST to bypass old service-worker caching.
