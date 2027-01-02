-- The mailbox an account sends its cold emails from. The password is sealed before it gets here.
-- Mirrors ensureTables() in lib/outreach/mailbox-store.ts.
CREATE TABLE IF NOT EXISTS outreach_mailboxes (
  workspace_key TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  provider TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  secret JSONB NOT NULL,
  since BIGINT NOT NULL,
  last_sent_at BIGINT NOT NULL DEFAULT 0
);
