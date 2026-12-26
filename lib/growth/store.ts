import { db, RUNTIME_DDL, type Sql } from "@/lib/db";
import { parseTouch, type Touch } from "./attribution";

// The steps from arriving to signing up, per day and per channel — counted, not logged.
//
//   visit   a browser's first page here (once every 30 days)
//   check   gave us their site
//   draft   had something written, before having an account
//   signup  made an account
//
// One row per day × event × source × campaign × landing page, holding a count. No user, no
// email, no address: a signup adds one to its channel's count and nothing else is kept.

export type GrowthEventName = "visit" | "check" | "draft" | "signup";
export type GrowthRow = Touch & { day: string; event: GrowthEventName; count: number };

export interface GrowthStore {
  record(event: GrowthEventName, touch: Touch, at: number): Promise<void>;
  rows(sinceDay: string): Promise<GrowthRow[]>;
}

const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

export class InMemoryGrowthStore implements GrowthStore {
  private counts = new Map<string, GrowthRow>();
  async record(event: GrowthEventName, t: Touch, at: number) {
    const day = dayOf(at);
    const k = [day, event, t.source, t.campaign, t.landing].join("\u0000");
    this.counts.set(k, { day, event, ...t, count: (this.counts.get(k)?.count ?? 0) + 1 });
  }
  async rows(sinceDay: string) {
    return [...this.counts.values()].filter((r) => r.day >= sinceDay);
  }
}

let ready = false;
async function ensure(sql: Sql) {
  if (ready || !RUNTIME_DDL) { ready = true; return; }
  await sql`CREATE TABLE IF NOT EXISTS growth_daily (
    day DATE NOT NULL,
    event TEXT NOT NULL,
    source TEXT NOT NULL,
    campaign TEXT NOT NULL DEFAULT '',
    landing TEXT NOT NULL DEFAULT '',
    count INT NOT NULL DEFAULT 0,
    PRIMARY KEY (day, event, source, campaign, landing)
  )`;
  ready = true;
}

export class NeonGrowthStore implements GrowthStore {
  constructor(private sql: Sql) {}
  async record(event: GrowthEventName, t: Touch, at: number) {
    await ensure(this.sql);
    await this.sql`
      INSERT INTO growth_daily (day, event, source, campaign, landing, count)
      VALUES (${dayOf(at)}, ${event}, ${t.source}, ${t.campaign}, ${t.landing}, 1)
      ON CONFLICT (day, event, source, campaign, landing) DO UPDATE SET count = growth_daily.count + 1`;
  }
  async rows(sinceDay: string) {
    await ensure(this.sql);
    const rows = (await this.sql`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, event, source, campaign, landing, count
      FROM growth_daily WHERE day >= ${sinceDay}::date`) as (Omit<GrowthRow, "count"> & { count: number | string })[];
    return rows.map((r) => ({ ...r, count: Number(r.count) }));
  }
}

let store: GrowthStore | null = null;
export function growthStore(): GrowthStore {
  if (!store) { const sql = db(); store = sql ? new NeonGrowthStore(sql) : new InMemoryGrowthStore(); }
  return store;
}

/** Counts one event against the channel in the visitor's cookie. Never throws: a lost count must not cost a signup. */
export async function recordGrowth(event: GrowthEventName, cookie: string | null | undefined, at = Date.now(), s: GrowthStore = growthStore()): Promise<void> {
  await s.record(event, parseTouch(cookie), at).catch(() => undefined);
}

export type GrowthSteps = { visits: number; checks: number; drafts: number; signups: number };
export type GrowthSummary = {
  steps: GrowthSteps;
  bySource: (GrowthSteps & { source: string })[];
  byCampaign: (GrowthSteps & { source: string; campaign: string })[];
  byLanding: (GrowthSteps & { landing: string })[];
};

const STEP = { visit: "visits", check: "checks", draft: "drafts", signup: "signups" } as const;
const none = (): GrowthSteps => ({ visits: 0, checks: 0, drafts: 0, signups: 0 });

/** Totals per channel, campaign and landing page, most signups first. */
export function summarizeGrowth(rows: GrowthRow[]): GrowthSummary {
  const add = (to: GrowthSteps, r: GrowthRow) => { to[STEP[r.event]] += r.count; };
  const tally = <K extends string>(key: (r: GrowthRow) => string, fields: (r: GrowthRow) => Record<K, string>) => {
    const m = new Map<string, Record<K, string> & GrowthSteps>();
    for (const r of rows) {
      const k = key(r);
      const cur: Record<K, string> & GrowthSteps = m.get(k) ?? { ...fields(r), ...none() };
      add(cur, r);
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => b.signups - a.signups || b.checks - a.checks || b.visits - a.visits);
  };
  const steps = none();
  for (const r of rows) add(steps, r);
  return {
    steps,
    bySource: tally((r) => r.source, (r) => ({ source: r.source })),
    byCampaign: tally((r) => `${r.source}\u0000${r.campaign}`, (r) => ({ source: r.source, campaign: r.campaign })).filter((c) => c.campaign),
    byLanding: tally((r) => r.landing, (r) => ({ landing: r.landing })),
  };
}
