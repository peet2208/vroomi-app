-- TRUST-005: explicitly reviewed feedback retention, no changes to financial data.
CREATE TABLE IF NOT EXISTS feedback_retention_review (
  feedback_id INTEGER PRIMARY KEY REFERENCES feedback(id) ON DELETE CASCADE,
  closed_at INTEGER NOT NULL CHECK(closed_at>0),
  reviewed_at INTEGER NOT NULL CHECK(reviewed_at>=closed_at),
  hold INTEGER NOT NULL DEFAULT 1 CHECK(hold IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_feedback_retention_due ON feedback_retention_review(hold,closed_at,feedback_id);
