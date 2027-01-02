-- Populr in Slack: who is who, which messages were already answered, and what was written there.
-- Tokens are sealed before they get here. Mirrors ensureTables() in lib/slack/store.ts.
CREATE TABLE IF NOT EXISTS slack_links (
  team TEXT NOT NULL,
  who TEXT NOT NULL,
  team_name TEXT NOT NULL,
  workspace_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token JSONB NOT NULL,
  bot TEXT NOT NULL DEFAULT '',
  tz TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  since BIGINT NOT NULL,
  PRIMARY KEY (team, who)
);
CREATE INDEX IF NOT EXISTS slack_links_workspace ON slack_links (workspace_key);

CREATE TABLE IF NOT EXISTS slack_seen (id TEXT PRIMARY KEY, at BIGINT NOT NULL);

CREATE TABLE IF NOT EXISTS slack_pieces (
  id TEXT PRIMARY KEY,
  workspace_key TEXT NOT NULL,
  team TEXT NOT NULL,
  who TEXT NOT NULL,
  channel TEXT NOT NULL,
  thread TEXT NOT NULL DEFAULT '',
  ts TEXT NOT NULL DEFAULT '',
  app TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  quote JSONB,
  picture JSONB,
  shown TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  go_at BIGINT,
  tries INTEGER NOT NULL DEFAULT 0,
  made BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS slack_pieces_latest ON slack_pieces (team, who, channel, made DESC);
