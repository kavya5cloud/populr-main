-- An account's own OpenAI or Claude key, encrypted. Mirrors ensureTable() in lib/own-key/store.ts.
CREATE TABLE IF NOT EXISTS own_ai_keys (
  user_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  last4 TEXT NOT NULL,
  problem TEXT,
  sealed TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
