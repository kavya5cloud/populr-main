import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import { open, seal, type Sealed } from "@/lib/social/crypto";
import type { Login } from "./mailbox";
import type { Mailbox, ProviderId } from "./providers";

// The mailbox an account sends from. One each. The password is locked with the key that locks
// the social logins, opened only to send, and never given to the page.

export type Kept = Login & { provider: ProviderId; since: number };
export interface MailboxRepo {
  get(ws: string): Promise<Kept | null>;
  save(ws: string, m: Kept): Promise<void>;
  drop(ws: string): Promise<void>;
  /** Takes the next turn to send. False when the last one was less than `gap` ago, however many tabs are asking. */
  turn(ws: string, now: number, gap: number): Promise<boolean>;
}
export const shownMailbox = (m: Kept | null): Mailbox | null => m && { email: m.email, provider: m.provider, since: m.since };

export class InMemoryMailboxRepo implements MailboxRepo {
  private rows = new Map<string, Kept & { last: number }>();
  async get(ws: string) { const r = this.rows.get(ws); if (!r) return null; const { last: _last, ...m } = r; return m; }
  async save(ws: string, m: Kept) { this.rows.set(ws, { ...m, last: 0 }); }
  async drop(ws: string) { this.rows.delete(ws); }
  async turn(ws: string, now: number, gap: number) { const r = this.rows.get(ws); if (!r || now - r.last < gap) return false; r.last = now; return true; }
}

async function ensureTables(sql: Sql) {
  if (!RUNTIME_DDL) return;
  await sql`
    CREATE TABLE IF NOT EXISTS outreach_mailboxes (
      workspace_key TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      provider TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      secret JSONB NOT NULL,
      since BIGINT NOT NULL,
      last_sent_at BIGINT NOT NULL DEFAULT 0
    )`;
}

type Row = { email: string; provider: string; host: string; port: number; secret: Sealed; since: string | number };
export class NeonMailboxRepo implements MailboxRepo {
  constructor(private sql: Sql) {}
  private made: Promise<void> | null = null;
  private ready() { return (this.made ??= (async () => { await ensureSchema(this.sql); await ensureTables(this.sql); })().catch((e) => { this.made = null; throw e; })); }
  async get(ws: string) {
    await this.ready();
    const [r] = (await this.sql`SELECT email, provider, host, port, secret, since FROM outreach_mailboxes WHERE workspace_key = ${ws}`) as Row[];
    if (!r) return null;
    // Locked with a key we no longer have. Nothing opens it, so they connect it again.
    try { return { email: r.email, provider: r.provider as ProviderId, host: r.host, port: Number(r.port), password: open(r.secret), since: Number(r.since) }; } catch { return null; }
  }
  async save(ws: string, m: Kept) {
    await this.ready();
    await this.sql`
      INSERT INTO outreach_mailboxes (workspace_key, email, provider, host, port, secret, since)
      VALUES (${ws}, ${m.email}, ${m.provider}, ${m.host}, ${m.port}, ${JSON.stringify(seal(m.password))}::jsonb, ${m.since})
      ON CONFLICT (workspace_key) DO UPDATE SET email = EXCLUDED.email, provider = EXCLUDED.provider, host = EXCLUDED.host, port = EXCLUDED.port, secret = EXCLUDED.secret, since = EXCLUDED.since`;
  }
  async drop(ws: string) { await this.ready(); await this.sql`DELETE FROM outreach_mailboxes WHERE workspace_key = ${ws}`; }
  async turn(ws: string, now: number, gap: number) {
    await this.ready();
    const rows = (await this.sql`UPDATE outreach_mailboxes SET last_sent_at = ${now} WHERE workspace_key = ${ws} AND last_sent_at <= ${now - gap} RETURNING workspace_key`) as unknown[];
    return rows.length > 0;
  }
}

let memo: MailboxRepo | null = null;
export function mailboxRepo(): MailboxRepo {
  if (memo) return memo;
  const sql = db();
  memo = sql ? new NeonMailboxRepo(sql) : new InMemoryMailboxRepo();
  return memo;
}
