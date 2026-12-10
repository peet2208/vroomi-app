-- Vroomi V2 — Cloudflare D1 Schema
-- Run once with: npx wrangler d1 execute vroomi-db --remote --file=./schema.sql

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
  created_at INTEGER NOT NULL
);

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
