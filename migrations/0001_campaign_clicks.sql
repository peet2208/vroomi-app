CREATE TABLE IF NOT EXISTS campaign_clicks (
  code TEXT PRIMARY KEY NOT NULL,
  click_count INTEGER NOT NULL CHECK (click_count >= 0),
  last_clicked_at INTEGER NOT NULL
);
