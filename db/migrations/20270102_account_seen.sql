-- When each account last had Populr open, and the channel it first came from, for /admin/people.
-- Mirrors ensure() in lib/growth/people.ts.
CREATE TABLE IF NOT EXISTS account_seen (
  user_id TEXT PRIMARY KEY,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  days INT NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT ''
);
