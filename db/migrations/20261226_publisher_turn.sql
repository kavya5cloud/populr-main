-- One publishing pass at a time. Vercel and GitHub both start it (lib/autopilot/heartbeat.ts).
ALTER TABLE publisher_heartbeat ADD COLUMN IF NOT EXISTS busy_until BIGINT NOT NULL DEFAULT 0;
