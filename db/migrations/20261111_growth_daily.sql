-- Signups and checks per day, per channel (lib/growth/store.ts). Counts only: no user, email
-- or address — the channel comes from a first-visit cookie (lib/growth/attribution.ts).
CREATE TABLE IF NOT EXISTS growth_daily (
  day DATE NOT NULL,
  event TEXT NOT NULL,
  source TEXT NOT NULL,
  campaign TEXT NOT NULL DEFAULT '',
  landing TEXT NOT NULL DEFAULT '',
  count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, source, campaign, landing)
);
