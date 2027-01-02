import { afterEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";

// The owner's page of who uses Populr, against a real Postgres (PGlite, in memory).

const h = vi.hoisted(() => ({ sql: null as unknown, admin: false }));
vi.mock("@/lib/db", () => ({ RUNTIME_DDL: true, db: () => h.sql, ensureSchema: async () => undefined }));
vi.mock("@/lib/admin", () => ({ isAdmin: async () => h.admin }));

async function start() {
  vi.resetModules();
  const pg = new PGlite();
  h.sql = async (strings: TemplateStringsArray, ...values: unknown[]) => (await pg.query(strings.reduce((t, part, i) => `${t}$${i}${part}`), values)).rows;
  await pg.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE workspaces (wsid TEXT PRIMARY KEY, state JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    INSERT INTO users (id, email, password_hash, created_at) VALUES ('a', 'ann@latewren.example.in', 'x', now() - interval '3 days'), ('b', 'test.bea@gmail.com', 'x', now())`);
  return { pg, ...(await import("@/lib/growth/people")) };
}
afterEach(() => { h.sql = null; h.admin = false; });

describe("who uses Populr", () => {
  it("still loads when most of its tables have never been made", async () => {
    const { people } = await start();
    const all = (await people())!;
    expect(all.map((p) => [p.id, p.test])).toEqual([["b", true], ["a", false]]);
    expect(all[1]).toMatchObject({ seen: null, drafts: 0, posts: 0, accounts: [], asked: 0, paying: false, source: "" });
  });
  it("keeps where they came from, and when they were last here", async () => {
    const { people, noteJoined, noteSeen, pg } = await start();
    await noteJoined("a", "fb|january|%2F"); await noteSeen("a");
    const a = async () => (await people())!.find((p) => p.id === "a")!;
    expect(await a()).toMatchObject({ source: "fb", campaign: "january", days: 1 });
    await pg.exec(`UPDATE account_seen SET seen_at = now() - interval '2 days'`); const before = (await a()).seen!;
    await noteSeen("a"); await noteSeen("a");
    const after = await a(); expect(after.seen!).toBeGreaterThan(before); expect(after).toMatchObject({ days: 2, source: "fb" });
  });
  it("adds up what each one made, and only theirs", async () => {
    const { people, pg } = await start();
    await pg.exec(`CREATE TABLE social_drafts (id TEXT, tenant TEXT); INSERT INTO social_drafts VALUES ('1','user:a'),('2','user:a'),('3','anon:zz');
      CREATE TABLE subscriptions (user_id TEXT, status TEXT, current_period_end BIGINT); INSERT INTO subscriptions VALUES ('a','active', ${Date.now() - 1}), ('b','active', ${Date.now() + 86_400_000});
      INSERT INTO workspaces (wsid, state) VALUES ('user:a', '{"url":"https://www.latewren.example.in/","profile":{"name":"Latewren"}}')`);
    const [b, a] = (await people())!;
    expect(a).toMatchObject({ drafts: 2, site: "latewren.example.in", business: "Latewren" }); expect(a.paying, "their time ran out").toBe(false);
    expect(b).toMatchObject({ drafts: 0, paying: true });
  });
  it("is shown to the owner and nobody else", async () => {
    await start();
    const { GET } = await import("@/app/api/admin/people/route");
    const no = await GET(); expect(no.status).toBe(403); expect(JSON.stringify(await no.json())).not.toContain("latewren");
    h.admin = true; const yes = await GET(); expect(yes.status).toBe(200); expect(yes.headers.get("cache-control")).toBe("no-store");
    expect((await yes.json()).people).toHaveLength(2);
  });
});
