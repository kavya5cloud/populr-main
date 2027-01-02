import { randomUUID } from "node:crypto";
import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import type { SitePage } from "@/lib/work/site";
import { isDue, type Person, type Plan, type Stage } from "./types";

// One plan per account, and everyone on its list.
//
// Every call names the workspace first, and a row is only found under the workspace that owns
// it. Rows are never deleted: a business that said no has to stay known, or the next search
// would suggest it again.

export type NewPerson = Pick<Person, "host" | "stage" | "name" | "url" | "email" | "why" | "pasted"> & { pages?: SitePage[] };
export type Change = Partial<Pick<Person, "stage" | "email" | "name" | "line" | "quote" | "quoteUrl" | "own" | "why" | "mid" | "writtenAt" | "sentAt" | "followedAt">> & { pages?: SitePage[] | null };

export interface OutreachRepo {
  plan(ws: string): Promise<Plan | null>;
  savePlan(ws: string, plan: Plan): Promise<void>;
  /** Everyone worth showing, newest first. Not the ones that couldn't be written to. */
  people(ws: string): Promise<Person[]>;
  person(ws: string, id: string): Promise<Person | null>;
  /** What we read on their site, kept only until their email is written. */
  pagesOf(ws: string, id: string): Promise<SitePage[]>;
  /** Every web address and email address already tried, whatever came of it. */
  known(ws: string): Promise<{ hosts: Set<string>; emails: Set<string> }>;
  /** False when that business is already on the list. */
  add(ws: string, p: NewPerson, now: number): Promise<boolean>;
  /** Changes one, and only while it is still in one of these stages. */
  change(ws: string, id: string, from: readonly Stage[], c: Change): Promise<Person | null>;
  writtenSince(ws: string, since: number): Promise<number>;
  /** First emails since then, and second ones. */
  sentSince(ws: string, since: number): Promise<{ first: number; second: number }>;
}

type Detail = Pick<Person, "name" | "url" | "line" | "quote" | "quoteUrl" | "own" | "why" | "pasted" | "mid"> & { pages?: SitePage[] | null };
const EMPTY: Detail = { name: "", url: "", line: "", quote: "", quoteUrl: "", own: "", why: "", pasted: false, mid: "" };

const split = (c: Change) => {
  const { stage, email, writtenAt, sentAt, followedAt, ...detail } = c;
  return { stage, email, writtenAt, sentAt, followedAt, detail };
};

type Held = Person & { ws: string; pages: SitePage[] | null };
const shown = ({ ws: _ws, pages: _pages, ...p }: Held): Person => p;

export class InMemoryOutreachRepo implements OutreachRepo {
  private plans = new Map<string, Plan>();
  private rows = new Map<string, Held>();
  private of(ws: string) { return [...this.rows.values()].filter((r) => r.ws === ws); }
  async plan(ws: string) { return this.plans.get(ws) ?? null; }
  async savePlan(ws: string, plan: Plan) { this.plans.set(ws, plan); }
  async people(ws: string) { return this.of(ws).filter((r) => r.stage !== "unfit").sort((a, b) => b.addedAt - a.addedAt).map(shown); }
  async person(ws: string, id: string) { const r = this.rows.get(id); return r?.ws === ws ? shown(r) : null; }
  async pagesOf(ws: string, id: string) { const r = this.rows.get(id); return r?.ws === ws ? r.pages ?? [] : []; }
  async known(ws: string) { const all = this.of(ws); return { hosts: new Set(all.map((r) => r.host)), emails: new Set(all.map((r) => r.email).filter(Boolean)) }; }
  async add(ws: string, p: NewPerson, now: number) {
    if (this.of(ws).some((r) => r.host === p.host)) return false;
    const id = randomUUID();
    this.rows.set(id, { ...EMPTY, ...p, id, ws, pages: p.pages ?? null, addedAt: now, writtenAt: null, sentAt: null, followedAt: null });
    return true;
  }
  async change(ws: string, id: string, from: readonly Stage[], c: Change) {
    const r = this.rows.get(id);
    if (!r || r.ws !== ws || !from.includes(r.stage)) return null;
    const next = { ...r, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) } as Held;
    this.rows.set(id, next);
    return shown(next);
  }
  async writtenSince(ws: string, since: number) { return this.of(ws).filter((r) => (r.writtenAt ?? 0) >= since).length; }
  async sentSince(ws: string, since: number) { const all = this.of(ws); return { first: all.filter((r) => (r.sentAt ?? 0) >= since).length, second: all.filter((r) => (r.followedAt ?? 0) >= since).length }; }
}

async function ensureTables(sql: Sql) {
  if (!RUNTIME_DDL) return;
  await sql`
    CREATE TABLE IF NOT EXISTS outreach_plans (
      workspace_key TEXT PRIMARY KEY,
      plan JSONB NOT NULL,
      updated_at BIGINT NOT NULL
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS outreach_people (
      id TEXT PRIMARY KEY,
      workspace_key TEXT NOT NULL,
      host TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL,
      detail JSONB NOT NULL DEFAULT '{}'::jsonb,
      added_at BIGINT NOT NULL,
      written_at BIGINT,
      sent_at BIGINT,
      followed_at BIGINT,
      UNIQUE (workspace_key, host)
    )`;
}

type Row = { id: string; host: string; email: string; stage: string; detail: Partial<Detail>; added_at: string | number; written_at: string | number | null; sent_at: string | number | null; followed_at: string | number | null };
const at = (v: string | number | null) => (v === null ? null : Number(v));
const toPerson = (r: Row): Person => {
  const { pages: _pages, ...d } = { ...EMPTY, ...r.detail };
  return { ...d, id: r.id, host: r.host, email: r.email, stage: r.stage as Stage, addedAt: Number(r.added_at), writtenAt: at(r.written_at), sentAt: at(r.sent_at), followedAt: at(r.followed_at) };
};

export class NeonOutreachRepo implements OutreachRepo {
  constructor(private sql: Sql) {}
  private made: Promise<void> | null = null;
  /** Once per connection, and tried again if it failed. */
  private ready() {
    return (this.made ??= (async () => { await ensureSchema(this.sql); await ensureTables(this.sql); })()
      .catch((e) => { this.made = null; throw e; }));
  }
  async plan(ws: string) {
    await this.ready();
    const rows = (await this.sql`SELECT plan FROM outreach_plans WHERE workspace_key = ${ws}`) as { plan: Plan }[];
    return rows[0]?.plan ?? null;
  }
  async savePlan(ws: string, plan: Plan) {
    await this.ready();
    await this.sql`
      INSERT INTO outreach_plans (workspace_key, plan, updated_at) VALUES (${ws}, ${JSON.stringify(plan)}::jsonb, ${Date.now()})
      ON CONFLICT (workspace_key) DO UPDATE SET plan = EXCLUDED.plan, updated_at = EXCLUDED.updated_at`;
  }
  async people(ws: string) {
    await this.ready();
    return ((await this.sql`
      SELECT id, host, email, stage, detail - 'pages' AS detail, added_at, written_at, sent_at, followed_at
      FROM outreach_people WHERE workspace_key = ${ws} AND stage <> 'unfit' ORDER BY added_at DESC LIMIT 500`) as Row[]).map(toPerson);
  }
  async person(ws: string, id: string) {
    await this.ready();
    const rows = (await this.sql`SELECT * FROM outreach_people WHERE id = ${id} AND workspace_key = ${ws}`) as Row[];
    return rows[0] ? toPerson(rows[0]) : null;
  }
  async pagesOf(ws: string, id: string) {
    await this.ready();
    const rows = (await this.sql`SELECT detail -> 'pages' AS pages FROM outreach_people WHERE id = ${id} AND workspace_key = ${ws}`) as { pages: SitePage[] | null }[];
    return rows[0]?.pages ?? [];
  }
  async known(ws: string) {
    await this.ready();
    const rows = (await this.sql`SELECT host, email FROM outreach_people WHERE workspace_key = ${ws}`) as { host: string; email: string }[];
    return { hosts: new Set(rows.map((r) => r.host)), emails: new Set(rows.map((r) => r.email).filter(Boolean)) };
  }
  async add(ws: string, p: NewPerson, now: number) {
    await this.ready();
    const { host, stage, email, ...detail } = p;
    const rows = (await this.sql`
      INSERT INTO outreach_people (id, workspace_key, host, email, stage, detail, added_at)
      VALUES (${randomUUID()}, ${ws}, ${host}, ${email}, ${stage}, ${JSON.stringify(detail)}::jsonb, ${now})
      ON CONFLICT (workspace_key, host) DO NOTHING RETURNING id`) as unknown[];
    return rows.length > 0;
  }
  async change(ws: string, id: string, from: readonly Stage[], c: Change) {
    await this.ready();
    const { stage, email, writtenAt, sentAt, followedAt, detail } = split(c);
    const rows = (await this.sql`
      UPDATE outreach_people SET
        stage = COALESCE(${stage ?? null}::text, stage),
        email = COALESCE(${email ?? null}::text, email),
        detail = detail || ${JSON.stringify(detail)}::jsonb,
        written_at = CASE WHEN ${writtenAt !== undefined}::boolean THEN ${writtenAt ?? null}::bigint ELSE written_at END,
        sent_at = CASE WHEN ${sentAt !== undefined}::boolean THEN ${sentAt ?? null}::bigint ELSE sent_at END,
        followed_at = CASE WHEN ${followedAt !== undefined}::boolean THEN ${followedAt ?? null}::bigint ELSE followed_at END
      WHERE id = ${id} AND workspace_key = ${ws} AND stage = ANY(string_to_array(${from.join(",")}::text, ','))
      RETURNING *`) as Row[];
    return rows[0] ? toPerson(rows[0]) : null;
  }
  async writtenSince(ws: string, since: number) {
    await this.ready();
    const rows = (await this.sql`SELECT count(*)::int AS n FROM outreach_people WHERE workspace_key = ${ws} AND written_at >= ${since}`) as { n: number }[];
    return rows[0]?.n ?? 0;
  }
  async sentSince(ws: string, since: number) {
    await this.ready();
    const rows = (await this.sql`SELECT count(*) FILTER (WHERE sent_at >= ${since})::int AS first, count(*) FILTER (WHERE followed_at >= ${since})::int AS second FROM outreach_people WHERE workspace_key = ${ws}`) as { first: number; second: number }[];
    return rows[0] ?? { first: 0, second: 0 };
  }
}

let memo: OutreachRepo | null = null;
export function outreachRepo(): OutreachRepo {
  if (memo) return memo;
  const sql = db();
  memo = sql ? new NeonOutreachRepo(sql) : new InMemoryOutreachRepo();
  return memo;
}

/** How many are owed their second email. */
export const followUpsDue = async (ws: string, now: number = Date.now()): Promise<number> => (await outreachRepo().people(ws)).filter((p) => isDue(p, now)).length;
