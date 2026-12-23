-- Creators who joined to film for businesses, each business's own shortlist, and stored
-- YouTube searches (kept at most 30 days). Mirrors ensureTables() in lib/creators/store.ts.
CREATE TABLE IF NOT EXISTS creators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  handle TEXT NOT NULL,
  url TEXT NOT NULL,
  city TEXT NOT NULL,
  languages TEXT NOT NULL DEFAULT '',
  niches JSONB NOT NULL DEFAULT '[]'::jsonb,
  rate TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS creator_shortlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_key TEXT NOT NULL,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  url TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'saved',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_key, url)
);

CREATE TABLE IF NOT EXISTS creator_searches (
  query TEXT PRIMARY KEY,
  results JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
