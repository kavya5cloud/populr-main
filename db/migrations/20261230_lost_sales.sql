-- The latest receipt from the ten AI buyers at /lost-sales, one per website.
-- Mirrors ensure() in lib/lost-sales/store.ts.
CREATE TABLE IF NOT EXISTS lost_sales (
  domain TEXT PRIMARY KEY,
  receipt JSONB NOT NULL,
  made_at BIGINT NOT NULL
);
