import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The one button. It posts today's pieces and then writes and sends one a day while nobody is
// looking, so what matters is what it does on its own: one post a day and no more, only what the
// website backs up, and nothing at all once it's turned off.

const session = vi.hoisted(() => vi.fn());
const plan = vi.hoisted(() => vi.fn());
const generate = vi.hoisted(() => vi.fn());
const fetchText = vi.hoisted(() => vi.fn());
const accounts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ getSession: session }));
vi.mock("@/lib/billing/gate", () => ({ requirePlan: plan }));
vi.mock("@/lib/services/llm", () => ({ generateText: generate }));
vi.mock("@/lib/net/safe-fetch", async (orig) => ({ ...(await orig<object>()), safeFetchText: fetchText }));
vi.mock("@/lib/intel", () => ({ workspaceKey: async () => `user:${(await session())?.userId}` }));
vi.mock("@/lib/workspace-access", () => ({ workspaceToRead: async () => `user:${(await session())?.userId}`, noWorkspace: () => Response.json({}, { status: 400 }) }));
vi.mock("@/lib/social/shared", () => ({ socialEngine: () => ({ listAccounts: accounts, createDraft: async () => ({ id: "d" }), listDrafts: async () => [] }) }));
vi.mock("@/lib/social/registry", async (orig) => ({ ...(await orig<object>()), liveAdapterPlatforms: () => ["linkedin", "x"] }));

import { GET, POST } from "@/app/api/live/autopilot/route";
import { pausePlan, startPlan } from "@/lib/assistant/start";
import { InMemoryAssistantStore } from "@/lib/assistant/store";
import { assistantStore } from "@/lib/assistant/shared";
import { whyHold } from "@/lib/automation/checked";
import { prePublish } from "@/lib/automation/prepublish";
import { runDue, type PublishPort } from "@/lib/automation/runner";
import { automationRepo } from "@/lib/automation/shared";
import { resolveContent } from "@/lib/automation/sources";
import { InMemoryAutomationRepo } from "@/lib/automation/store";
import type { QueueItem } from "@/lib/automation/types";
import { InMemoryStorage, setStorage } from "@/lib/creative/storage";
import type { AssistantSetup } from "@/lib/assistant/types";
import type { ConnectedAccount } from "@/lib/social/types";

const DAY = 86_400_000, NOW = Date.UTC(2027, 0, 4, 6), SETUP: AssistantSetup = { cadence: "daily", platforms: ["linkedin", "x"], control: "handle_routine", goal: "customers" };
const LINE = "We alter every wedding dress by hand in Pune, and it takes nine days.", POSTED = `${LINE}\n\nA fitting takes forty minutes. Bring the shoes you will wear, because the hem depends on them.`;
const HOME = `<html><head><title>Latewren | Dress alterations</title></head><body><p>${LINE}</p><p>A fitting takes forty minutes. Bring the shoes you will wear, because the hem depends on them.</p></body></html>`;
const linked = (platform: string, over: object = {}) => ({ id: `acc_${platform}`, tenant: "t", platform, handle: "Latewren", externalId: "1", status: "connected", tokenExpiresAt: null, connectedAt: 1, ...over }) as unknown as ConnectedAccount;
let n = 0, user = 0;
const call = async (body?: object) => { const headers = { "x-forwarded-for": `10.2.0.${n++}` }, r = body ? await POST(new NextRequest("http://localhost/api", { method: "POST", body: JSON.stringify(body), headers })) : await GET(new NextRequest("http://localhost/api", { headers })); return { status: r.status, d: await r.json() }; };
const today = (q: QueueItem[]) => q.filter((x) => Math.floor(x.at / DAY) === Math.floor(NOW / DAY)).map((x) => `${x.platform} ${x.state}`).sort();

beforeEach(() => {
  for (const f of [session, plan, generate, fetchText, accounts]) f.mockReset();
  session.mockResolvedValue({ userId: `u${++user}` }); plan.mockResolvedValue(null); accounts.mockResolvedValue([linked("linkedin"), linked("x")]);
  generate.mockResolvedValue({ ok: false }); fetchText.mockImplementation(async (u: string) => (new URL(u).pathname === "/" ? { url: u, status: 200, text: HOME } : { url: u, status: 404, text: "" }));
  setStorage(new InMemoryStorage());
});

describe("starting to post every day", () => {
  const fresh = () => ({ store: new InMemoryAssistantStore(), repo: new InMemoryAutomationRepo() });
  it("makes one post a day for each app, and none today where today's is out", async () => {
    const s = fresh(), { queue } = await startPlan(s, "t", SETUP, { now: NOW, website: "https://latewren.example/", postedToday: ["linkedin"] });
    expect(today(queue!)).toEqual(["linkedin skipped", "x upcoming"]);
    for (const p of ["linkedin", "x"]) { const days = queue!.filter((q) => q.platform === p).map((q) => Math.floor(q.at / DAY)); expect(new Set(days).size, `${p}: one a day`).toBe(days.length); expect(days.length).toBeGreaterThan(6); }
    expect(await s.store.get("t")).toMatchObject({ website: "https://latewren.example/", paused: false });
  });
  it("pressed again the same day, still sends nobody a second post", async () => {
    const s = fresh(); await startPlan(s, "t", SETUP, { now: NOW });
    await s.repo.saveQueue((await s.repo.listQueue("t")).filter((q) => Math.floor(q.at / DAY) === Math.floor(NOW / DAY) && q.platform === "x").map((q) => ({ ...q, state: "published" as const })));
    await startPlan(s, "t", SETUP, { now: NOW + 60_000 });
    const on = new Set((await s.repo.listAutomations("t")).filter((a) => a.active).map((a) => a.id)), live = (await s.repo.listQueue("t")).filter((q) => on.has(q.automationId));
    expect(today(live)).toEqual(["linkedin upcoming", "x published"]); expect(on.size).toBe(2);
    await startPlan(s, "t", SETUP, { now: NOW + 120_000, postedToday: ["linkedin"] });
    expect(today(await s.repo.listQueue("t"))).toEqual(["linkedin skipped", "x published"]);
    await startPlan(s, "t", { ...SETUP, cadence: "few_weekly" }, { now: NOW + 180_000 });
    expect(today(await s.repo.listQueue("t")).filter((x) => /upcoming/.test(x)), "a different plan, still the same day").toEqual([]);
  });
  it("turned off and on again, doesn't wake the plan it replaced", async () => {
    const s = fresh(); await startPlan(s, "t", SETUP, { now: NOW }); await startPlan(s, "t", { ...SETUP, platforms: ["linkedin"] }, { now: NOW + 1_000 });
    await pausePlan(s, "t", true, NOW); expect((await s.repo.listAutomations("t")).some((a) => a.active)).toBe(false);
    await pausePlan(s, "t", false, NOW); expect((await s.repo.listAutomations("t")).filter((a) => a.active)).toHaveLength(1);
  });
});

describe("what the button asks the server", () => {
  it("tells a visitor nothing and starts nothing for them", async () => {
    session.mockResolvedValue(null);
    expect((await call()).d).toMatchObject({ signedIn: false, accounts: [], plan: null, held: [] });
    for (const op of ["on", "off", "approve", "skip"]) expect((await call({ op, url: "latewren.example.com", id: "x" })).status, op).toBe(401);
  });
  it("starts only with an account to post to, a plan, and a real website", async () => {
    accounts.mockResolvedValue([linked("linkedin", { status: "disconnected" }), linked("instagram_business")]);
    expect((await call({ op: "on", url: "latewren.example.com" })).status).toBe(409);
    accounts.mockResolvedValue([linked("linkedin")]);
    for (const url of ["http://127.0.0.1/", "http://169.254.169.254/", ""]) expect((await call({ op: "on", url })).status, url).toBe(400);
    plan.mockResolvedValue(Response.json({}, { status: 402 }));
    expect((await call({ op: "on", url: "latewren.example.com" })).status).toBe(402);
    expect((await call()).d.plan).toBeNull();
  });
  it("turns on, and off even when the plan has lapsed", async () => {
    expect((await call({ op: "on", url: "latewren.example.com", brand: "Latewren" })).d.ok).toBe(true);
    const on = (await call()).d; expect(on.plan).toMatchObject({ on: true, cadence: "daily", platforms: ["linkedin", "x"], reviewsAll: false }); expect(on.plan.nextAt).toBeGreaterThan(Date.now());
    plan.mockResolvedValue(Response.json({}, { status: 402 }));
    expect((await call({ op: "off" })).status).toBe(200); expect((await call()).d.plan.on).toBe(false);
    const tenant = `user:u${user}`; expect((await automationRepo().listAutomations(tenant)).some((a) => a.active)).toBe(false); expect((await assistantStore().get(tenant))!.paused).toBe(true);
  });
  it("shows a waiting post to its owner only, and sends it in the words they left it in", async () => {
    await call({ op: "on", url: "latewren.example.com" });
    const tenant = `user:u${user}`, repo = automationRepo(), [slot] = (await repo.listQueue(tenant)).filter((q) => q.state === "upcoming");
    await repo.saveQueue([{ ...slot, state: "waiting_approval", note: "Is it true?", written: { text: "Trusted by 400 shops.", assets: [] } }]);
    expect((await call()).d.held).toEqual([{ id: slot.id, platform: slot.platform, at: slot.at, why: "Is it true?", text: "Trusted by 400 shops.", picture: null }]);
    session.mockResolvedValue({ userId: "stranger" });
    expect((await call()).d.held).toEqual([]); expect((await call({ op: "approve", id: slot.id })).status).toBe(404);
    session.mockResolvedValue({ userId: `u${user}` });
    expect((await call({ op: "approve", id: slot.id, text: " " })).status).toBe(422);
    expect((await call({ op: "approve", id: slot.id, text: "Used by bridal shops." })).status).toBe(200);
    expect((await repo.listQueue(tenant)).find((q) => q.id === slot.id)).toMatchObject({ state: "upcoming", written: { text: "Used by bridal shops." } });
    expect((await call({ op: "skip", id: slot.id })).status, "answered once").toBe(404);
  });
});

describe("the post nobody reads first", () => {
  const slot = (over: Partial<QueueItem> = {}): QueueItem => ({ id: `s${n++}`, tenant: "t", automationId: "a", platform: "linkedin", source: "ai_queue", at: NOW, state: "upcoming", jobId: null, order: 0, note: null, ...over });
  const deps = { topic: "", audience: "founders", now: NOW, site: { website: "https://latewren.example.com/", brand: "Latewren", recent: [] } };
  const writes = (text: string, check: object | null = { lines: [] }) => generate.mockImplementation(async ({ prompt }: { prompt: string }) =>
    prompt.includes('"pieces":[') ? { ok: true, text: JSON.stringify({ pieces: [{ place: "linkedin", title: "Nine days for a wedding dress", quote: LINE, why: "Buyers ask.", card: LINE, text }], skip: [] }) } : check && /JSON/.test(prompt) ? { ok: true, text: JSON.stringify(check) } : { ok: false });
  const port = () => { const sent: { text: string; assets: number }[] = []; return { sent, engine: { listAccounts: async () => [linked("linkedin")], publishNow: async (r) => { sent.push({ text: r.content.text, assets: r.assets.length }); return { id: "j", state: "published", error: null }; } } as PublishPort }; };

  it("comes from the website, or isn't written at all", async () => {
    generate.mockResolvedValue({ ok: false });
    expect(await resolveContent(slot(), deps), "never handed to the writer nobody checks").toBeNull();
    writes(POSTED); const r = await resolveContent(slot(), deps);
    expect(r).toMatchObject({ checked: true }); expect(r!.text).toContain("nine days"); expect(r!.assets).toHaveLength(1);
    expect(generate.mock.calls.every((c) => !/founders/.test(c[0].prompt))).toBe(true);
  });
  it("waits for the owner when the website doesn't say it, or it couldn't be checked", () => {
    expect(whyHold({ confirm: [] })).toBeNull();
    expect(whyHold({ confirm: ["Trusted by 400 shops."] })).toContain("Trusted by 400 shops.");
    expect(whyHold({ confirm: [], unchecked: true })).toMatch(/couldn't check/);
  });
  it("is kept and not sent while it waits, then goes out word for word without being written again", async () => {
    const s = slot(), { sent, engine } = port(), content = vi.fn(async () => ({ text: "Trusted by 400 shops.", assetIds: [], assets: [], checked: true, hold: "Is it true?" }));
    const first = await runDue([s], "t", { now: NOW, engine, content });
    expect(sent).toEqual([]); expect(first.queue[0]).toMatchObject({ state: "waiting_approval", note: "Is it true?", written: { text: "Trusted by 400 shops." } });
    const yes = { ...first.queue[0], state: "upcoming" as const, written: { text: "Used by bridal shops in Pune.", assets: [] } };
    const second = await runDue([yes], "t", { now: NOW + 60_000, engine, content });
    expect(sent).toEqual([{ text: "Used by bridal shops in Pune.", assets: 0 }]); expect(second.queue[0].state).toBe("published"); expect(content).toHaveBeenCalledTimes(1); expect(generate).not.toHaveBeenCalled();
  });
  it("isn't rewritten after it was checked", async () => {
    const r = await prePublish({ text: POSTED, assetIds: [] }, { asWritten: true, platform: "linkedin" });
    expect(r.publishable).toMatchObject({ text: POSTED }); expect(generate).not.toHaveBeenCalled();
  });
});
