import { db, RUNTIME_DDL, type Sql } from "@/lib/db";
import type { Receipt } from "./shop";

// The latest receipt for each website, so a shared link shows everyone the same one.

export interface ReceiptStore {
  get(domain: string): Promise<Receipt | null>;
  save(r: Receipt): Promise<void>;
}

export class InMemoryReceiptStore implements ReceiptStore {
  private rows = new Map<string, Receipt>();
  async get(domain: string) { return this.rows.get(domain) ?? null; }
  async save(r: Receipt) { this.rows.set(r.domain, r); }
}

let ready = false;
async function ensure(sql: Sql) {
  if (ready || !RUNTIME_DDL) { ready = true; return; }
  await sql`CREATE TABLE IF NOT EXISTS lost_sales (
    domain TEXT PRIMARY KEY,
    receipt JSONB NOT NULL,
    made_at BIGINT NOT NULL
  )`;
  ready = true;
}

export class NeonReceiptStore implements ReceiptStore {
  constructor(private sql: Sql) {}
  async get(domain: string) {
    await ensure(this.sql);
    const rows = (await this.sql`SELECT receipt FROM lost_sales WHERE domain = ${domain}`) as { receipt: Receipt }[];
    return rows[0]?.receipt ?? null;
  }
  async save(r: Receipt) {
    await ensure(this.sql);
    await this.sql`
      INSERT INTO lost_sales (domain, receipt, made_at) VALUES (${r.domain}, ${JSON.stringify(r)}::jsonb, ${r.at})
      ON CONFLICT (domain) DO UPDATE SET receipt = EXCLUDED.receipt, made_at = EXCLUDED.made_at`;
  }
}

// On globalThis for the reason lib/check/store.ts gives.
const g = globalThis as unknown as { __populrReceipts?: ReceiptStore };
export function receiptStore(): ReceiptStore {
  if (!g.__populrReceipts) { const sql = db(); g.__populrReceipts = sql ? new NeonReceiptStore(sql) : new InMemoryReceiptStore(); }
  return g.__populrReceipts;
}
