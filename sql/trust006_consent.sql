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
