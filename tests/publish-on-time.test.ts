import { existsSync, readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { MAYBE_SENT } from "@/lib/social/adapters";
import { LinkedInAdapter } from "@/lib/social/adapters-live";
import { SocialPublishingEngine } from "@/lib/social/engine";
import { InMemoryCredentialStore } from "@/lib/social/oauth";
import { AdapterRegistry, createAdapterRegistry } from "@/lib/social/registry";
import { TOO_LATE_MS } from "@/lib/social/scheduler";
import { InMemoryAccountStore, InMemoryHistoryStore, InMemoryJobStore, NeonJobStore, type JobStore } from "@/lib/social/store";
import type { PublishResult, SocialAdapter } from "@/lib/social/types";
import { InMemoryAutomationRepo, NeonAutomationRepo, type AutomationRepo } from "@/lib/automation/store";
import { retryFailed, runDue } from "@/lib/automation/runner";
import { createAutomations } from "@/lib/automation/engine";
import type { QueueItem } from "@/lib/automation/types";

// Posts people set a time for were never sent: the job that sends them ran out of time before
// it got to them. These hold the promises that came with fixing it. A post goes out on time,
// once, and not months later.

const st = vi.hoisted(() => ({ sql: null as unknown, engine: null as unknown, repo: null as unknown, wrote: [] as string[] }));
vi.mock("@/lib/db", async (load) => ({ ...(await load<typeof import("@/lib/db")>()), db: () => st.sql }));
vi.mock("@/lib/social/shared", () => ({ socialEngine: () => st.engine }));
vi.mock("@/lib/automation/shared", () => ({ automationRepo: () => st.repo }));
vi.mock("@/lib/automation/sources", () => ({ resolveContent: async (s: { id: string }) => { st.wrote.push(s.id); return { text: `Post ${s.id}`, assetIds: [], origin: "drafts" }; } }));
vi.mock("@/lib/assistant/shared", () => ({ assistantStore: () => ({ get: async () => null }) }));
vi.mock("@/lib/services/cmo-context", () => ({ loadCanonicalProfile: async () => null }));
vi.mock("@/lib/content/generation-log", () => ({ recordGeneration: async () => {} }));
vi.mock("@/lib/billing/meter", () => ({ backgroundAllowed: async () => true }));

const NOW = Date.UTC(2027, 0, 12, 9), MIN = 60_000;
const pg = new PGlite();
/** The code makes its tables once per process, so there is one database, emptied each time. */
const postgres = () => {
  const empty = pg.exec("DO $$ DECLARE t text; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP EXECUTE 'TRUNCATE ' || t; END LOOP; END $$");
  return (async (s: TemplateStringsArray, ...v: unknown[]) => { await empty; return (await pg.query(s.reduce((q, part, i) => q + (i ? `$${i}` : "") + part, ""), v)).rows; }) as never;
};

/** A platform that remembers what was put on it. */
function platform(answer: (text: string) => Partial<PublishResult> = () => ({})) {
  const up: string[] = [], real = createAdapterRegistry(() => NOW).get("linkedin")!;
  const adapter = new Proxy(real, { get: (t, k) => k !== "publish" ? Reflect.get(t, k)?.bind?.(t) ?? Reflect.get(t, k) : async (r: { content: { text: string } }) => {
    const a = answer(r.content.text);
    if (a.ok !== false) up.push(r.content.text);
    return { ok: true, platform: "linkedin", externalId: `x${up.length}`, permalink: "https://example.com/p", at: NOW, ...a };
  } }) as SocialAdapter;
  return { up, registry: new AdapterRegistry().register(adapter) };
}

type Shared = { accounts: InMemoryAccountStore; credentials: InMemoryCredentialStore; history: InMemoryHistoryStore; jobs: JobStore };
const shared = (jobs: JobStore): Shared => ({ accounts: new InMemoryAccountStore(), credentials: new InMemoryCredentialStore(), history: new InMemoryHistoryStore(), jobs });

for (const [name, make] of [["in memory", () => new InMemoryJobStore()], ["on Postgres", () => new NeonJobStore(postgres())]] as [string, () => JobStore][]) {
  describe(`a post with a time, ${name}`, () => {
    let time = NOW, stores: Shared, site: ReturnType<typeof platform>, acc: string;
    /** Every server has its own engine and they share only what is saved. */
    const server = () => new SocialPublishingEngine({ now: () => time, stores, registry: site.registry });
    const post = (text: string, key?: string) => ({ tenant: "t1", accountId: acc, platform: "linkedin" as const, content: { text, assetIds: [] }, assets: [], idempotencyKey: key });
    beforeEach(async () => { time = NOW; stores = shared(make()); site = platform(); acc = (await server().connectAccount("t1", "linkedin", "c", "@latewren")).id; });

    it("goes out once it is due, soonest first, and not before", async () => {
      await server().schedule(post("second"), NOW + 20 * MIN, "UTC");
      await server().schedule(post("first"), NOW + 10 * MIN, "UTC");
      await server().schedule(post("tomorrow"), NOW + 24 * 60 * MIN, "UTC");
      expect(await server().dispatchDue(NOW + 9 * MIN)).toEqual([]);
      await server().dispatchDue(NOW + 30 * MIN);
      expect(site.up).toEqual(["first", "second"]);
    });

    it("goes out once when two servers reach for it together", async () => {
      await server().schedule(post("hello"), NOW, "UTC");
      await Promise.all([server().dispatchDue(NOW + MIN), server().dispatchDue(NOW + MIN), server().dispatchDue(NOW + MIN)]);
      expect(site.up).toEqual(["hello"]);
    });

    it("is not sent more than a day late, and says so; retry sends it", async () => {
      const job = await server().schedule(post("tonight only"), NOW, "UTC");
      time = NOW + TOO_LATE_MS + MIN;
      const [late] = await server().dispatchDue(time);
      expect(late).toMatchObject({ id: job.id, state: "dead_letter", error: expect.stringContaining("more than a day late") });
      expect(site.up).toEqual([]);
      expect(await server().dispatchDue(time)).toEqual([]);
      const [a, b] = await Promise.all([server().retry("t1", job.id), server().retry("t1", job.id)]);
      expect([a!.state, b!.state]).toContain("published");
      expect(site.up).toEqual(["tonight only"]);
    });

    it("still goes out a few hours late", async () => {
      await server().schedule(post("morning"), NOW, "UTC");
      await server().dispatchDue(NOW + 6 * 60 * MIN);
      expect(site.up).toEqual(["morning"]);
    });

    it("cut off halfway is handed back, not sent again", async () => {
      const job = await server().schedule(post("hello"), NOW, "UTC");
      await stores.jobs.claim(job.id, NOW);                                 // and then that server died
      expect(await server().dispatchDue(NOW + MIN)).toEqual([]);            // it could still be working
      const [stuck] = await server().dispatchDue(NOW + 10 * MIN);
      expect(stuck.state).toBe("dead_letter");
      expect(stuck.error).toContain(MAYBE_SENT);
      expect(site.up).toEqual([]);
    });

    it("the platform never answered for isn't sent again; one it turned away is", async () => {
      site = platform((t) => ({ ok: false, error: t === "silence" ? `${MAYBE_SENT}: no answer.` : "busy" }));
      const silent = await server().publishNow(post("silence")), busy = await server().publishNow(post("busy"));
      expect([silent.state, busy.state]).toEqual(["dead_letter", "queued"]);
    });

    it("that breaks doesn't hold up the next one", async () => {
      site = platform((t) => { if (t === "bad") throw new Error("boom"); return {}; });
      await server().schedule(post("bad"), NOW, "UTC");
      await server().schedule(post("good"), NOW + 1, "UTC");
      const [bad, good] = await server().dispatchDue(NOW + MIN);
      expect([bad.state, bad.error, good.state]).toEqual(["queued", "Error: boom", "published"]);
    });

    it("cancelled on one server stays cancelled on the others", async () => {
      const a = server(), b = server(), job = await a.schedule(post("no"), NOW, "UTC");
      expect(await b.cancel("t1", job.id)).toBe(true);
      await a.dispatchDue(NOW + MIN);
      expect(site.up).toEqual([]);
      const sent = await a.schedule(post("yes"), NOW, "UTC");
      await a.dispatchDue(NOW + MIN);
      expect(await b.cancel("t1", sent.id)).toBe(false);
    });

    it("asked for twice with one key goes out once, whichever server is asked", async () => {
      const one = await server().publishNow(post("hello", "k")), two = await server().publishNow(post("hello, rewritten", "k"));
      expect(two.id).toBe(one.id);
      const e = server();
      await Promise.all([e.publishNow(post("twins", "k2")), e.publishNow(post("twins", "k2"))]);
      expect(site.up).toEqual(["hello", "twins"]);
      time = NOW + 3 * TOO_LATE_MS;                                         // days later it is a new request
      await server().publishNow(post("hello", "k"));
      expect(site.up).toHaveLength(3);
    });

    it("called off can be asked for again with the same key", async () => {
      const job = await server().schedule(post("hello", "k"), NOW + 60 * MIN, "UTC");
      await server().cancel("t1", job.id);
      expect((await server().publishNow(post("hello", "k"))).state).toBe("published");
    });
  });
}

describe("LinkedIn going quiet", () => {
  it("counts as maybe posted; a refused connection doesn't", async () => {
    const token = { accessToken: "a", refreshToken: "", expiresAt: null, scopes: [], externalId: "m", handle: "@x" };
    const send = () => new LinkedInAdapter().publish({ tenant: "t", accountId: "a", platform: "linkedin", content: { text: "x", assetIds: [] }, assets: [] }, token);
    const fetch = vi.spyOn(globalThis, "fetch");
    fetch.mockRejectedValueOnce(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    expect((await send()).error).toMatch(new RegExp(`^${MAYBE_SENT}`));
    fetch.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await send()).error).toContain("(retryable)");
    fetch.mockRestore();
  });
});

const slot = (id: string, over: Partial<QueueItem> = {}): QueueItem => ({
  id, tenant: "t1", automationId: "a1", platform: "linkedin", source: "ai_queue", at: NOW, state: "upcoming", jobId: null, order: 0, note: null, ...over,
});

for (const [name, make] of [["in memory", () => new InMemoryAutomationRepo()], ["on Postgres", () => new NeonAutomationRepo(postgres())]] as [string, () => AutomationRepo][]) {
  describe(`the automatic posts, ${name}`, () => {
    it("are all saved, and the last word on a slot wins", async () => {
      const repo = make();
      await repo.saveQueue(Array.from({ length: 620 }, (_, i) => slot(`q${i}`, { at: NOW + i })));
      await repo.saveQueue([slot("q1", { state: "failed" }), slot("q1", { state: "cancelled", note: "It's \"off\"" })]);
      const back = await repo.listQueue("t1", 1000);
      expect(back).toHaveLength(620);
      expect(back.find((q) => q.id === "q1")).toMatchObject({ state: "cancelled", note: "It's \"off\"" });
      expect(await repo.listQueue("t1", 1000, NOW + 600)).toHaveLength(20);
      await repo.saveQueue([]);
    });

    it("whose day has passed are closed, for everyone, and nothing else is", async () => {
      const repo = make(), old = { at: NOW - 40 * TOO_LATE_MS };
      await repo.saveQueue([slot("a", old), slot("b", { ...old, tenant: "t2", state: "waiting_approval" }), slot("c", { ...old, state: "published" }), slot("d", { at: NOW - MIN }), slot("e", { at: NOW + MIN, state: "waiting_approval" })]);
      expect(await repo.skipMissed(NOW - TOO_LATE_MS)).toBe(2);
      const states = Object.fromEntries([...(await repo.listQueue("t1")), ...(await repo.listQueue("t2"))].map((q) => [q.id, q.state]));
      expect(states).toEqual({ a: "skipped", b: "skipped", c: "published", d: "upcoming", e: "waiting_approval" });
      expect((await repo.listQueue("t2"))[0].note).toContain("Missed");
      expect(await repo.skipMissed(NOW - TOO_LATE_MS)).toBe(0);
    });
  });
}

describe("trying an automatic post again", () => {
  it("stops after three, though each failure rewrites the note", async () => {
    const nobody = { listAccounts: async () => [], publishNow: async () => { throw new Error("no"); } };
    let queue = [slot("q")], tries = 0;
    for (let i = 0; i < 10; i++) {
      const now = NOW + i * 15 * MIN;
      queue = (await runDue(retryFailed(queue, { now }).queue, "t1", { now, engine: nobody, content: async () => null })).queue;
      if (queue[0].tries !== tries) tries = queue[0].tries ?? 0;
    }
    expect(tries).toBe(3);
    expect(queue[0]).toMatchObject({ state: "failed", note: expect.stringContaining("No linkedin account") });
  });
});

describe("the job that sends them", async () => {
  const { GET } = await import("@/app/api/cron/automation-publish/route");
  const { beginPass, endPass, lastHeartbeat } = await import("@/lib/autopilot/heartbeat");
  const call = (headers: Record<string, string> = { authorization: "Bearer s3cret" }) => GET(new NextRequest("https://www.trypopulr.in/api/cron/automation-publish", { headers }));
  let site: ReturnType<typeof platform>, repo: InMemoryAutomationRepo, engine: SocialPublishingEngine, acc: string;

  beforeEach(async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    st.wrote = []; st.sql = null; site = platform();
    st.repo = repo = new InMemoryAutomationRepo();
    st.engine = engine = new SocialPublishingEngine({ registry: site.registry, stores: shared(new InMemoryJobStore()) });
    acc = (await engine.connectAccount("t1", "linkedin", "c", "@latewren")).id;
  });
  const rule = (over = {}) => ({ ...createAutomations("t1", "1 LinkedIn post every week", { release: "immediate", now: Date.now() }).automations[0], ...over });

  it("sends what people set a time for even if the rest never finishes", async () => {
    await engine.schedule({ tenant: "t1", accountId: acc, platform: "linkedin", content: { text: "Launch day", assetIds: [] }, assets: [] }, Date.now() - MIN, "UTC");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    repo.activeTenants = () => new Promise(() => {});
    const answer = call();
    await vi.advanceTimersByTimeAsync(54_000);
    expect(await (await answer).json()).toMatchObject({ incomplete: true, stoppedAt: "loading tenants" });
    vi.useRealTimers();
    expect(site.up).toEqual(["Launch day"]);
  });

  it("doesn't let out the posts that piled up before an account was connected", async () => {
    const a = rule(), now = Date.now();
    await repo.saveAutomation(a);
    await repo.saveQueue([...Array.from({ length: 30 }, (_, i) => slot(`old${i}`, { automationId: a.id, at: now - (i + 2) * TOO_LATE_MS })), slot("today", { automationId: a.id, at: now - MIN })]);
    const said = await (await call()).json();
    expect(said).toMatchObject({ missed: 30, report: [{ published: 1, failed: 0 }] });
    expect(site.up).toHaveLength(1);
    expect(st.wrote).toEqual(["today"]);
    await call();
    expect(site.up).toHaveLength(1);
  });

  it("leaves alone the slots of a plan that was replaced", async () => {
    const off = rule({ id: "off", active: false }), on = rule({ id: "on" }), now = Date.now();
    await repo.saveAutomation(off); await repo.saveAutomation(on);
    await repo.saveQueue([slot("x", { automationId: "off", at: now - MIN }), slot("y", { automationId: "on", at: now - MIN })]);
    await call();
    expect(st.wrote).toEqual(["y"]);
  });

  it("writes back only what it changed", async () => {
    const a = rule(), now = Date.now();
    await repo.saveAutomation(a);
    await repo.saveQueue([slot("due", { automationId: a.id, at: now - MIN }), slot("later", { automationId: a.id, at: now + 5 * MIN })]);
    const saved: string[] = [], save = repo.saveQueue.bind(repo);
    repo.saveQueue = async (items) => { saved.push(...items.map((i) => i.id)); await save(items); };
    await call();
    expect(saved).toContain("due");
    expect(saved).not.toContain("later");
  });

  it("a pass cut off after sending finds the post it sent", async () => {
    const a = rule(), now = Date.now();
    await repo.saveAutomation(a);
    const s = slot("due", { automationId: a.id, at: now - MIN });
    await repo.saveQueue([s]);
    await call();
    await repo.saveQueue([s]);                                              // its last write never landed
    st.engine = new SocialPublishingEngine({ registry: site.registry, stores: { ...(engine as unknown as Shared) } });
    await call();
    expect(site.up).toHaveLength(1);
    expect((await repo.listQueue("t1")).find((q) => q.id === "due")!.state).toBe("published");
  });

  it("runs one at a time, and a pass that died doesn't block the next for long", async () => {
    st.sql = postgres();
    const turn = await beginPass(NOW, 70_000);
    expect(turn).not.toBeNull();
    expect(await lastHeartbeat()).toBeNull();                               // started is not finished
    expect(await beginPass(NOW + 30_000, 70_000)).toBeNull();
    const next = await beginPass(NOW + 71_000, 70_000);
    expect(next).not.toBeNull();
    await endPass(turn!);                                                   // the dead one can't end this one's turn
    expect(await beginPass(NOW + 72_000, 70_000)).toBeNull();
    await endPass(next!);
    expect(await beginPass(NOW + 73_000, 70_000)).not.toBeNull();
  });

  it("does nothing while another is running, then runs", async () => {
    st.sql = postgres();
    const turn = await beginPass(Date.now(), 70_000);
    expect(await (await call()).json()).toMatchObject({ ok: true, busy: true });
    await endPass(turn!);
    expect(await (await call()).json()).toMatchObject({ ok: true, tenants: 0 });
    expect(await (await call()).json()).toMatchObject({ ok: true, tenants: 0 });
    expect((await lastHeartbeat())!.at).toBeGreaterThan(0);
  });

  it("doesn't take a caller's word that it is Vercel", async () => {
    expect((await call({ "x-vercel-cron": "1" })).status).toBe(401);
    for (const job of readdirSync("app/api/cron")) {
      const { GET: start } = await import(`@/app/api/cron/${job}/route.ts`);
      expect((await start(new NextRequest("https://www.trypopulr.in/x", { headers: { "x-vercel-cron": "1" } }))).status, job).toSatisfy((s: number) => s === 401 || s === 403);
    }
  });

  it("is started by Vercel as often as the free plan allows", () => {
    const { schedules, crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
    const s = schedules["publish-due"];
    expect(s).toEqual({ schedule: "*/15 * * * *", path: "/api/cron/automation-publish", requestMethod: "GET" });
    expect(existsSync(`app${s.path}/route.ts`)).toBe(true);
    expect(crons.map((c: { path: string }) => c.path)).not.toContain(s.path);
  });
});
