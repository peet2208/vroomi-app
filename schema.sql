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
