import { randomUUID } from "node:crypto";
import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import type { CreatorRow, CreatorStatus, JoinInput, ListedCreator, Niche, ProfileLink, Saved, Stage } from "./types";

// People who joined to film, and each business's own list of who it's talking to.

export interface CreatorRepo {
  /** A second go with the same email replaces the first only while it's waiting, so nobody can rewrite a listing by typing its owner's email. */
  join(input: JoinInput): Promise<void>;
  approved(): Promise<ListedCreator[]>;
  all(): Promise<CreatorRow[]>;
  decide(id: string, status: CreatorStatus): Promise<boolean>;
  saved(workspaceKey: string): Promise<Saved[]>;
  save(workspaceKey: string, s: { name: string; link: ProfileLink }): Promise<void>;
  setStage(workspaceKey: string, id: string, stage: Stage): Promise<boolean>;
  remove(workspaceKey: string, id: string): Promise<void>;
  /** A stored search younger than `maxAge`. Older ones are deleted on the way past. */
  cached(query: string, maxAge: number): Promise<unknown | null>;
  cache(query: string, results: unknown): Promise<void>;
}

const listed = ({ id, name, platform, handle, url, city, languages, niches, rate }: CreatorRow): ListedCreator =>
  ({ id, name, platform, handle, url, city, languages, niches, rate });

export class InMemoryCreatorRepo implements CreatorRepo {
  private people = new Map<string, CreatorRow>();
  private lists = new Map<string, Map<string, Saved>>();
  private searches = new Map<string, { at: number; results: unknown }>();

  async join(i: JoinInput) {
    const known = [...this.people.values()].find((p) => p.email === i.email);
    if (known && known.status !== "new") return;
    const id = known?.id ?? randomUUID();
    this.people.set(id, { id, name: i.name, email: i.email, platform: i.link.platform, handle: i.link.handle, url: i.link.url, city: i.city, languages: i.languages, niches: i.niches, rate: i.rate, status: "new", createdAt: known?.createdAt ?? Date.now() });
  }
  async approved() { return [...this.people.values()].filter((p) => p.status === "approved").map(listed); }
  async all() { return [...this.people.values()].sort((a, b) => b.createdAt - a.createdAt); }
  async decide(id: string, status: CreatorStatus) {
    const p = this.people.get(id);
    if (!p) return false;
    this.people.set(id, { ...p, status });
    return true;
  }
  private list(ws: string) { let l = this.lists.get(ws); if (!l) this.lists.set(ws, (l = new Map())); return l; }
  async saved(ws: string) { return [...this.list(ws).values()].sort((a, b) => b.updatedAt - a.updatedAt); }
  async save(ws: string, s: { name: string; link: ProfileLink }) {
    const l = this.list(ws);
    if ([...l.values()].some((x) => x.url === s.link.url)) return;
    const id = randomUUID();
    l.set(id, { id, name: s.name, platform: s.link.platform, url: s.link.url, stage: "saved", updatedAt: Date.now() });
  }
  async setStage(ws: string, id: string, stage: Stage) {
    const s = this.list(ws).get(id);
    if (!s) return false;
    this.list(ws).set(id, { ...s, stage, updatedAt: Date.now() });
    return true;
  }
  async remove(ws: string, id: string) { this.list(ws).delete(id); }
  async cached(q: string, maxAge: number) { const hit = this.searches.get(q); return hit && Date.now() - hit.at < maxAge ? hit.results : null; }
  async cache(q: string, results: unknown) { this.searches.set(q, { at: Date.now(), results }); }
}

async function ensureTables(sql: Sql) {
  if (!RUNTIME_DDL) return;
  await sql`
    CREATE TABLE IF NOT EXISTS creators (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      handle TEXT NOT NULL,
      url TEXT NOT NULL,
      city TEXT NOT NULL,
      languages TEXT NOT NULL DEFAULT '',
      niches JSONB NOT NULL DEFAULT '[]'::jsonb,
      rate TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS creator_shortlist (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_key TEXT NOT NULL,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      url TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'saved',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (workspace_key, url)
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS creator_searches (
      query TEXT PRIMARY KEY,
      results JSONB NOT NULL,
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`;
}

type PersonRow = { id: string; email: string; name: string; platform: string; handle: string; url: string; city: string; languages: string; niches: Niche[]; rate: string | null; status: string; created_at: string };
const toRow = (r: PersonRow): CreatorRow => ({
  id: r.id, email: r.email, name: r.name, platform: r.platform as ProfileLink["platform"], handle: r.handle, url: r.url, city: r.city,
  languages: r.languages, niches: r.niches, rate: r.rate, status: r.status as CreatorStatus, createdAt: new Date(r.created_at).getTime(),
});
const UUID = /^[0-9a-f-]{36}$/i;

export class NeonCreatorRepo implements CreatorRepo {
  constructor(private sql: Sql) {}
  private made: Promise<void> | null = null;
  /** Once per connection, and tried again if it failed. */
  private ready() {
    return (this.made ??= (async () => { await ensureSchema(this.sql); await ensureTables(this.sql); })()
      .catch((e) => { this.made = null; throw e; }));
  }

  async join(i: JoinInput) {
    await this.ready();
    await this.sql`
      INSERT INTO creators (email, name, platform, handle, url, city, languages, niches, rate)
      VALUES (${i.email}, ${i.name}, ${i.link.platform}, ${i.link.handle}, ${i.link.url}, ${i.city}, ${i.languages}, ${JSON.stringify(i.niches)}::jsonb, ${i.rate})
      ON CONFLICT (email) DO UPDATE SET
        name = EXCLUDED.name, platform = EXCLUDED.platform, handle = EXCLUDED.handle, url = EXCLUDED.url,
        city = EXCLUDED.city, languages = EXCLUDED.languages, niches = EXCLUDED.niches, rate = EXCLUDED.rate
      WHERE creators.status = 'new'`;
  }
  async approved() {
    await this.ready();
    return ((await this.sql`SELECT * FROM creators WHERE status = 'approved' ORDER BY created_at DESC LIMIT 500`) as PersonRow[]).map(toRow).map(listed);
  }
  async all() {
    await this.ready();
    return ((await this.sql`SELECT * FROM creators ORDER BY created_at DESC LIMIT 500`) as PersonRow[]).map(toRow);
  }
  async decide(id: string, status: CreatorStatus) {
    if (!UUID.test(id)) return false;
    await this.ready();
    return ((await this.sql`UPDATE creators SET status = ${status} WHERE id = ${id} RETURNING id`) as unknown[]).length > 0;
  }
  async saved(ws: string) {
    await this.ready();
    const rows = (await this.sql`SELECT * FROM creator_shortlist WHERE workspace_key = ${ws} ORDER BY updated_at DESC LIMIT 200`) as { id: string; name: string; platform: string; url: string; stage: string; updated_at: string }[];
    return rows.map((r) => ({ id: r.id, name: r.name, platform: r.platform as ProfileLink["platform"], url: r.url, stage: r.stage as Stage, updatedAt: new Date(r.updated_at).getTime() }));
  }
  async save(ws: string, s: { name: string; link: ProfileLink }) {
    await this.ready();
    await this.sql`
      INSERT INTO creator_shortlist (workspace_key, name, platform, url)
      VALUES (${ws}, ${s.name}, ${s.link.platform}, ${s.link.url})
      ON CONFLICT (workspace_key, url) DO NOTHING`;
  }
  async setStage(ws: string, id: string, stage: Stage) {
    if (!UUID.test(id)) return false;
    await this.ready();
    return ((await this.sql`UPDATE creator_shortlist SET stage = ${stage}, updated_at = now() WHERE id = ${id} AND workspace_key = ${ws} RETURNING id`) as unknown[]).length > 0;
  }
  async remove(ws: string, id: string) {
    if (!UUID.test(id)) return;
    await this.ready();
    await this.sql`DELETE FROM creator_shortlist WHERE id = ${id} AND workspace_key = ${ws}`;
  }
  async cached(query: string, maxAge: number) {
    await this.ready();
    const oldest = new Date(Date.now() - maxAge).toISOString();
    await this.sql`DELETE FROM creator_searches WHERE fetched_at < ${oldest}`;
    const rows = (await this.sql`SELECT results FROM creator_searches WHERE query = ${query}`) as { results: unknown }[];
    return rows[0]?.results ?? null;
  }
  async cache(query: string, results: unknown) {
    await this.ready();
    await this.sql`
      INSERT INTO creator_searches (query, results) VALUES (${query}, ${JSON.stringify(results)}::jsonb)
      ON CONFLICT (query) DO UPDATE SET results = EXCLUDED.results, fetched_at = now()`;
  }
}

let memo: CreatorRepo | null = null;
export function creatorRepo(): CreatorRepo {
  if (memo) return memo;
  const sql = db();
  memo = sql ? new NeonCreatorRepo(sql) : new InMemoryCreatorRepo();
  return memo;
}
