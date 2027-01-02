import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import { parseTouch } from "./attribution";

// Who has an account, for the owner's own page (/admin/people).
//
// The channel counts in store.ts say nothing about anyone. This is the other half: one line for
// each account, made from what the account already holds, plus when it was last open and where it
// first came from. Visitors without an account stay numbers. Admins only, see the route.

/** Accounts made while building and testing Populr. A guess from the address alone, so the pages say how many it set aside. */
export const TEST_LIKE = String.raw`(^|[._+-])(test|e2e|demo|probe)([0-9._+-]|@)|@(example\.(com|org|net)|test\.com|mailinator\.com)$`;
/** Opened a page this recently counts as here now. */
export const HERE_MS = 10 * 60_000;

let ready = false;
async function ensure(sql: Sql) {
  if (ready || !RUNTIME_DDL) { ready = true; return; }
  await sql`CREATE TABLE IF NOT EXISTS account_seen (
    user_id TEXT PRIMARY KEY,
    seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    days INT NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT '',
    campaign TEXT NOT NULL DEFAULT ''
  )`;
  ready = true;
}

/** Their first visit's channel, kept with the account it became. Never throws: it must not cost a signup. */
export async function noteJoined(userId: string, cookie: string | null | undefined): Promise<void> {
  const sql = db(); if (!sql) return;
  const t = parseTouch(cookie);
  try {
    await ensure(sql);
    await sql`INSERT INTO account_seen (user_id, source, campaign) VALUES (${userId}, ${t.source}, ${t.campaign})
      ON CONFLICT (user_id) DO UPDATE SET source = EXCLUDED.source, campaign = EXCLUDED.campaign`;
  } catch { /* a line on a page, not worth failing for */ }
}

/** They have Populr open. Written at most every four minutes for each account. */
export async function noteSeen(userId: string): Promise<void> {
  const sql = db(); if (!sql) return;
  try {
    await ensure(sql);
    await sql`INSERT INTO account_seen (user_id) VALUES (${userId})
      ON CONFLICT (user_id) DO UPDATE SET seen_at = now(),
        days = account_seen.days + CASE WHEN account_seen.seen_at::date < now()::date THEN 1 ELSE 0 END
      WHERE account_seen.seen_at < now() - interval '4 minutes'`;
  } catch { /* as above */ }
}

export type Person = {
  id: string; email: string; test: boolean; joined: number;
  business: string; site: string;
  /** "" when they joined before this was kept. */
  source: string; campaign: string;
  seen: number | null; days: number;
  drafts: number; posts: number; accounts: string[]; asked: number;
  paying: boolean;
};

const PAID = new Set(["active", "trialing", "past_due"]);

/** Everyone with an account, newest first. Null without a database. */
export async function people(now = Date.now(), limit = 500): Promise<Person[] | null> {
  const sql = db(); if (!sql) return null;
  await ensureSchema(sql); await ensure(sql);
  // Each of these tables is made the first time its feature is used, so any of them may be missing.
  const tally = async <T,>(rows: Promise<unknown>): Promise<Map<string, T>> => new Map(((await rows.catch(() => [])) as (T & { k: string })[]).map((r) => [r.k, r]));
  const [users, drafts, posts, linked, asked, paid] = await Promise.all([
    sql`SELECT u.id, u.email, u.created_at, u.email ~* ${TEST_LIKE} AS test, s.seen_at, s.days, s.source, s.campaign,
          w.state->>'url' AS site, w.state->'profile'->>'name' AS business, w.updated_at
        FROM users u LEFT JOIN account_seen s ON s.user_id = u.id LEFT JOIN workspaces w ON w.wsid = 'user:' || u.id
        ORDER BY u.created_at DESC LIMIT ${limit}` as unknown as Promise<Record<string, string | number | boolean | Date | null>[]>,
    tally<{ n: number }>(sql`SELECT tenant AS k, count(*)::int AS n FROM social_drafts WHERE tenant LIKE 'user:%' GROUP BY 1` as unknown as Promise<unknown>),
    tally<{ n: number }>(sql`SELECT tenant AS k, count(*)::int AS n FROM social_history WHERE tenant LIKE 'user:%' AND published_at IS NOT NULL GROUP BY 1` as unknown as Promise<unknown>),
    tally<{ on: string[] }>(sql`SELECT tenant AS k, array_agg(DISTINCT platform) AS on FROM social_accounts WHERE tenant LIKE 'user:%' AND status = 'connected' GROUP BY 1` as unknown as Promise<unknown>),
    tally<{ n: number }>(sql`SELECT subject AS k, sum(used)::int AS n FROM ai_usage WHERE subject LIKE 'user:%' GROUP BY 1` as unknown as Promise<unknown>),
    tally<{ status: string; current_period_end: string | number | null }>(sql`SELECT user_id AS k, status, current_period_end FROM subscriptions` as unknown as Promise<unknown>),
  ]);
  const at = (v: unknown) => (v ? new Date(v as string).getTime() : null);
  return users.map((u) => {
    const key = `user:${u.id}`, sub = paid.get(String(u.id)), end = sub?.current_period_end == null ? null : Number(sub.current_period_end);
    return {
      id: String(u.id), email: String(u.email), test: !!u.test, joined: at(u.created_at)!,
      business: String(u.business ?? "").slice(0, 80), site: String(u.site ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "").slice(0, 80),
      source: String(u.source ?? ""), campaign: String(u.campaign ?? ""),
      // Before their visits were kept, the last time they saved anything is the best there is.
      seen: at(u.seen_at) ?? at(u.updated_at), days: Number(u.days ?? 0),
      drafts: drafts.get(key)?.n ?? 0, posts: posts.get(key)?.n ?? 0, accounts: linked.get(key)?.on ?? [], asked: asked.get(key)?.n ?? 0,
      paying: !!sub && PAID.has(sub.status) && (end === null || end > now),
    };
  });
}
