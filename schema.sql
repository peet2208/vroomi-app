-- Vroomi V2 — Cloudflare D1 Schema
-- Fresh isolated databases only; existing databases require the approved ordered migration files.

CREATE TABLE IF NOT EXISTS user_sync (
  google_sub TEXT PRIMARY KEY,
  email TEXT,
  name TEXT,
  picture TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}',
  user_email TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  owner_sub TEXT REFERENCES user_sync(google_sub) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_feedback_owner ON feedback(owner_sub);

-- TRUST-004: additive, idempotent session schema. Apply only to approved isolated staging until release approval.
CREATE TABLE IF NOT EXISTS auth_sessions (
  session_key TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL REFERENCES user_sync(google_sub) ON DELETE CASCADE,
  origin TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_owner ON auth_sessions(google_sub);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry ON auth_sessions(expires_at);

-- TRUST-002: additive deletion generation guard; no existing records changed.
-- Apply only to explicitly approved isolated staging until release.
CREATE TABLE IF NOT EXISTS account_deletion_guard (
  subject_digest TEXT PRIMARY KEY,
  generation TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);

-- TRUST-006: additive. Only approved isolated staging until release.
CREATE TABLE IF NOT EXISTS marketing_consent_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub TEXT NOT NULL REFERENCES user_sync(google_sub) ON DELETE CASCADE,
  granted INTEGER NOT NULL CHECK(granted IN (0,1)),
  wording_version TEXT NOT NULL,
  wording TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source='privacy_center'),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketing_consent_owner ON marketing_consent_events(google_sub,id DESC);

-- TRUST-005: explicitly reviewed feedback retention, no changes to financial data.
CREATE TABLE IF NOT EXISTS feedback_retention_review (
  feedback_id INTEGER PRIMARY KEY REFERENCES feedback(id) ON DELETE CASCADE,
  closed_at INTEGER NOT NULL CHECK(closed_at>0),
  reviewed_at INTEGER NOT NULL CHECK(reviewed_at>=closed_at),
  hold INTEGER NOT NULL DEFAULT 1 CHECK(hold IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_feedback_retention_due ON feedback_retention_review(hold,closed_at,feedback_id);

-- Release B: Vroomi Plus 7-Day Opt-in Trial & Supporter Entitlements (D1 Free Plan)
CREATE TABLE IF NOT EXISTS plus_entitlements (
  google_sub TEXT PRIMARY KEY,
  plan_status TEXT NOT NULL DEFAULT 'free',
  trial_started_at TEXT,
  trial_expires_at TEXT,
  plus_expires_at TEXT,
  ai_daily_count INTEGER NOT NULL DEFAULT 0,
  ai_daily_date TEXT,
  ai_total_count INTEGER NOT NULL DEFAULT 0,
  activated_by TEXT,
  note TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plus_entitlements_daily ON plus_entitlements(ai_daily_date);

