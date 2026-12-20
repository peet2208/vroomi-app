-- Release B: Vroomi Plus 7-Day Opt-in Trial & Supporter Entitlements (Cloudflare D1 Free Plan)
-- Additive migration; preserves all existing financial, session, feedback, and consent tables.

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
