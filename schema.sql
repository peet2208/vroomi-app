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

