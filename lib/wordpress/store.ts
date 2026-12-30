import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import { open, seal } from "@/lib/social/crypto";
import type { Kept, Login, Site } from "./client";

// One WordPress site per workspace, and which of its drafts came from which piece.
//
// The password is stored encrypted with the workspace's name sealed in beside it, so a row
// copied onto another workspace opens to the wrong name and is refused. `login` is the only
// thing that returns it, to the code about to call that site.

export type Connection = Site & { user: string; /** Set when WordPress stopped accepting the password. */ problem: string | null; createdAt: number };
type Row = Connection & { ws: string; sealed: string };

export interface WordPressRepo {
  get(ws: string): Promise<Row | null>;
  put(row: Row): Promise<void>;
  /** Only while it is still the same connection, so late news can't mark its replacement. */
  mark(ws: string, sealed: string, problem: string | null): Promise<void>;
  remove(ws: string): Promise<void>;
  draft(ws: string, home: string, piece: string): Promise<Kept | null>;
  keep(ws: string, home: string, piece: string, d: Kept): Promise<void>;
}

export class InMemoryWordPressRepo implements WordPressRepo {
  private rows = new Map<string, Row>();
  private drafts = new Map<string, Kept>();
  async get(ws: string) { return this.rows.get(ws) ?? null; }
  async put(row: Row) { this.rows.set(row.ws, row); }
  async mark(ws: string, sealed: string, problem: string | null) { const r = this.rows.get(ws); if (r?.sealed === sealed) this.rows.set(ws, { ...r, problem }); }
  async remove(ws: string) { this.rows.delete(ws); }
  async draft(ws: string, home: string, piece: string) { return this.drafts.get(`${ws} ${home} ${piece}`) ?? null; }
  async keep(ws: string, home: string, piece: string, d: Kept) { this.drafts.set(`${ws} ${home} ${piece}`, d); }
}

async function ensureTables(sql: Sql) {
  if (!RUNTIME_DDL) return;
  await sql`
    CREATE TABLE IF NOT EXISTS wordpress_sites (
      workspace_key TEXT PRIMARY KEY,
      api TEXT NOT NULL,
      home TEXT NOT NULL,
      name TEXT NOT NULL,
      username TEXT NOT NULL,
      problem TEXT,
      sealed TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS wordpress_drafts (
      workspace_key TEXT NOT NULL,
      home TEXT NOT NULL,
      piece TEXT NOT NULL,
      post_id BIGINT NOT NULL,
      modified TEXT NOT NULL,
      saved_at BIGINT NOT NULL,
      PRIMARY KEY (workspace_key, home, piece)
    )`;
}

export class NeonWordPressRepo implements WordPressRepo {
  private made = false;
  constructor(private sql: Sql) {}
  private async ready() {
    if (this.made) return;
    await ensureSchema(this.sql);
    await ensureTables(this.sql);
    this.made = true;
  }
  async get(ws: string) {
    await this.ready();
    const [r] = (await this.sql`SELECT * FROM wordpress_sites WHERE workspace_key = ${ws}`) as any[];
    return r ? { ws, api: r.api, home: r.home, name: r.name, user: r.username, problem: r.problem, sealed: r.sealed, createdAt: Number(r.created_at) } : null;
  }
  async put(r: Row) {
    await this.ready();
    await this.sql`
      INSERT INTO wordpress_sites (workspace_key, api, home, name, username, problem, sealed, created_at)
      VALUES (${r.ws}, ${r.api}, ${r.home}, ${r.name}, ${r.user}, ${r.problem}, ${r.sealed}, ${r.createdAt})
      ON CONFLICT (workspace_key) DO UPDATE SET api = EXCLUDED.api, home = EXCLUDED.home, name = EXCLUDED.name,
        username = EXCLUDED.username, problem = EXCLUDED.problem, sealed = EXCLUDED.sealed, created_at = EXCLUDED.created_at`;
  }
  async mark(ws: string, sealed: string, problem: string | null) {
    await this.ready();
    await this.sql`UPDATE wordpress_sites SET problem = ${problem} WHERE workspace_key = ${ws} AND sealed = ${sealed}`;
  }
  async remove(ws: string) {
    await this.ready();
    await this.sql`DELETE FROM wordpress_sites WHERE workspace_key = ${ws}`;
  }
  async draft(ws: string, home: string, piece: string) {
    await this.ready();
    const [r] = (await this.sql`SELECT post_id, modified FROM wordpress_drafts WHERE workspace_key = ${ws} AND home = ${home} AND piece = ${piece}`) as any[];
    return r ? { postId: Number(r.post_id), modified: r.modified } : null;
  }
  async keep(ws: string, home: string, piece: string, d: Kept) {
    await this.ready();
    await this.sql`
      INSERT INTO wordpress_drafts (workspace_key, home, piece, post_id, modified, saved_at)
      VALUES (${ws}, ${home}, ${piece}, ${d.postId}, ${d.modified}, ${Date.now()})
      ON CONFLICT (workspace_key, home, piece) DO UPDATE SET post_id = EXCLUDED.post_id, modified = EXCLUDED.modified, saved_at = EXCLUDED.saved_at`;
  }
}

// On globalThis for the same reason as lib/check/store.ts: two routes, one store, in development.
const g = globalThis as unknown as { __populrWordPress?: WordPressRepo };
export function wordpressRepo(): WordPressRepo {
  if (!g.__populrWordPress) { const sql = db(); g.__populrWordPress = sql ? new NeonWordPressRepo(sql) : new InMemoryWordPressRepo(); }
  return g.__populrWordPress;
}
export function useWordPressRepoForTests(r: WordPressRepo | null) { g.__populrWordPress = r ?? undefined; }

/** What the browser may know: everything but the password. */
export async function connection(ws: string): Promise<Connection | null> {
  const r = await wordpressRepo().get(ws);
  if (!r) return null;
  const { api, home, name, user, problem, createdAt } = r;
  return { api, home, name, user, problem, createdAt };
}

export async function connect(ws: string, site: Site, login: Login): Promise<void> {
  await wordpressRepo().put({ ws, api: site.api, home: site.home, name: site.name, user: login.user, problem: null, sealed: JSON.stringify(seal(JSON.stringify({ w: ws, p: login.password }))), createdAt: Date.now() });
}

/** The connection with its password, or null when there is none that opens for this workspace. */
export async function login(ws: string): Promise<{ site: Connection; login: Login; mark: (problem: string | null) => Promise<void> } | null> {
  const r = await wordpressRepo().get(ws);
  if (!r) return null;
  const mark = (problem: string | null) => wordpressRepo().mark(ws, r.sealed, problem);
  try {
    const { w, p } = JSON.parse(open(JSON.parse(r.sealed))) as { w: string; p: string };
    if (w !== ws || !p) throw new Error("not_theirs");
    return { site: r, login: { user: r.user, password: p }, mark };
  } catch {
    if (r.problem !== "unreadable") await mark("unreadable");
    return null;
  }
}
