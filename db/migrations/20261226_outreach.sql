-- Cold email: one plan per account, and the businesses on its list.
-- Mirrors ensureTables() in lib/outreach/store.ts.
CREATE TABLE IF NOT EXISTS outreach_plans (
  workspace_key TEXT PRIMARY KEY,
  plan JSONB NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS outreach_people (
  id TEXT PRIMARY KEY,
  workspace_key TEXT NOT NULL,
  host TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  added_at BIGINT NOT NULL,
  written_at BIGINT,
  sent_at BIGINT,
  followed_at BIGINT,
  UNIQUE (workspace_key, host)
);
