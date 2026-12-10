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
