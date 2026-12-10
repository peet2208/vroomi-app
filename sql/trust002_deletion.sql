-- TRUST-002: additive deletion generation guard; no existing records changed.
-- Apply only to explicitly approved isolated staging until release.
CREATE TABLE IF NOT EXISTS account_deletion_guard (
  subject_digest TEXT PRIMARY KEY,
  generation TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);

-- Upgrade existing database once (do not apply twice or after fresh schema.sql).
ALTER TABLE feedback ADD COLUMN owner_sub TEXT REFERENCES user_sync(google_sub) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_feedback_owner ON feedback(owner_sub);
