-- A workspace's WordPress site, its password encrypted, and the drafts Populr saved there.
-- Mirrors ensureTables() in lib/wordpress/store.ts.
CREATE TABLE IF NOT EXISTS wordpress_sites (
  workspace_key TEXT PRIMARY KEY,
  api TEXT NOT NULL,
  home TEXT NOT NULL,
  name TEXT NOT NULL,
  username TEXT NOT NULL,
  problem TEXT,
  sealed TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS wordpress_drafts (
  workspace_key TEXT NOT NULL,
  home TEXT NOT NULL,
  piece TEXT NOT NULL,
  post_id BIGINT NOT NULL,
  modified TEXT NOT NULL,
  saved_at BIGINT NOT NULL,
  PRIMARY KEY (workspace_key, home, piece)
);
