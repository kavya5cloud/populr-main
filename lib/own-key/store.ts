import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import { open, seal } from "@/lib/social/crypto";
import { isKeyProvider, modelFor, type KeyProblem, type KeyProvider } from "./models";

// One OpenAI or Claude key per account.
//
// The key is stored encrypted, with the account's id sealed in beside it: a row copied onto
// another account opens to the wrong id and is refused. Nothing here logs, and only `secret`
// returns the key itself, to the code that is about to call the company it belongs to.

/** What the rest of the app, and the browser, may know. */
export type OwnKey = { userId: string; provider: KeyProvider; model: string; last4: string; problem: KeyProblem | null; createdAt: number };

type Row = { user_id: string; provider: string; model: string; last4: string; problem: string | null; sealed: string; created_at: string | number };

export interface OwnKeyRepo {
  get(userId: string): Promise<Row | null>;
  put(row: Row): Promise<void>;
  /** Changes a detail only while the same key is still there, so late news can't mark its replacement. */
  patch(userId: string, sealed: string, change: { model?: string; problem?: KeyProblem | null }): Promise<void>;
  remove(userId: string): Promise<void>;
}

export class InMemoryOwnKeyRepo implements OwnKeyRepo {
  private rows = new Map<string, Row>();
  async get(userId: string) { return this.rows.get(userId) ?? null; }
  async put(row: Row) { this.rows.set(row.user_id, row); }
  async patch(userId: string, sealed: string, change: { model?: string; problem?: KeyProblem | null }) {
    const row = this.rows.get(userId);
    if (row?.sealed === sealed) this.rows.set(userId, { ...row, ...change });
  }
  async remove(userId: string) { this.rows.delete(userId); }
}

async function ensureTable(sql: Sql) {
  if (!RUNTIME_DDL) return;
  await sql`
    CREATE TABLE IF NOT EXISTS own_ai_keys (
      user_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      last4 TEXT NOT NULL,
      problem TEXT,
      sealed TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )`;
}

export class NeonOwnKeyRepo implements OwnKeyRepo {
  private made = false;
  constructor(private sql: Sql) {}
  private async ready() {
    if (this.made) return;
    await ensureSchema(this.sql);
    await ensureTable(this.sql);
    this.made = true;
  }
  async get(userId: string) {
    await this.ready();
    const rows = (await this.sql`SELECT * FROM own_ai_keys WHERE user_id = ${userId}`) as Row[];
    return rows[0] ?? null;
  }
  async put(r: Row) {
    await this.ready();
    await this.sql`
      INSERT INTO own_ai_keys (user_id, provider, model, last4, problem, sealed, created_at)
      VALUES (${r.user_id}, ${r.provider}, ${r.model}, ${r.last4}, ${r.problem}, ${r.sealed}, ${r.created_at})
      ON CONFLICT (user_id) DO UPDATE SET provider = EXCLUDED.provider, model = EXCLUDED.model, last4 = EXCLUDED.last4,
        problem = EXCLUDED.problem, sealed = EXCLUDED.sealed, created_at = EXCLUDED.created_at`;
  }
  async patch(userId: string, sealed: string, change: { model?: string; problem?: KeyProblem | null }) {
    await this.ready();
    if (change.model) await this.sql`UPDATE own_ai_keys SET model = ${change.model} WHERE user_id = ${userId} AND sealed = ${sealed}`;
    if (change.problem !== undefined) await this.sql`UPDATE own_ai_keys SET problem = ${change.problem} WHERE user_id = ${userId} AND sealed = ${sealed}`;
  }
  async remove(userId: string) {
    await this.ready();
    await this.sql`DELETE FROM own_ai_keys WHERE user_id = ${userId}`;
  }
}

let memo: OwnKeyRepo | null = null;
function repo(): OwnKeyRepo {
  if (memo) return memo;
  const sql = db();
  memo = sql ? new NeonOwnKeyRepo(sql) : new InMemoryOwnKeyRepo();
  return memo;
}
export function useOwnKeyRepoForTests(r: OwnKeyRepo | null) { memo = r; }

/** Without its own encryption key a live server would lock these with one that is written in the code. */
export const canKeepKeys = () => Boolean(process.env.SOCIAL_TOKEN_KEY) || process.env.NODE_ENV !== "production";

const shown = (r: Row): OwnKey | null => isKeyProvider(r.provider)
  ? { userId: r.user_id, provider: r.provider, model: modelFor(r.provider, r.model), last4: r.last4, problem: r.problem as KeyProblem | null, createdAt: Number(r.created_at) }
  : null;

export async function ownKey(userId: string): Promise<OwnKey | null> {
  const row = await repo().get(userId);
  return row && shown(row);
}

export async function saveOwnKey(userId: string, provider: KeyProvider, model: string, key: string): Promise<void> {
  if (!canKeepKeys()) throw new Error("own_key_storage_off");
  await repo().put({
    user_id: userId, provider, model: modelFor(provider, model), last4: key.slice(-4), problem: null,
    sealed: JSON.stringify(seal(JSON.stringify({ u: userId, k: key }))), created_at: Date.now(),
  });
}

export const removeOwnKey = (userId: string) => repo().remove(userId);

/** The key itself, with a way to report on it. Null when there is none that opens for this account. */
export async function secret(userId: string): Promise<(OwnKey & { key: string; set: (c: { model?: string; problem?: KeyProblem | null }) => Promise<void> }) | null> {
  const row = await repo().get(userId);
  const about = row && shown(row);
  if (!row || !about) return null;
  const set = (c: { model?: string; problem?: KeyProblem | null }) => repo().patch(userId, row.sealed, c);
  try {
    const { u, k } = JSON.parse(open(JSON.parse(row.sealed))) as { u: string; k: string };
    if (u !== userId || !k) throw new Error("not_theirs");
    return { ...about, key: k, set };
  } catch {
    if (about.problem !== "unreadable") await set({ problem: "unreadable" });
    return null;
  }
}
