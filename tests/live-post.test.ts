import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Approve: what leaves the building is what was on the screen, for the person who pressed it.

const session = vi.hoisted(() => vi.fn());
const plan = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());
const schedule = vi.hoisted(() => vi.fn());
const count = vi.hoisted(() => vi.fn());
const draw = vi.hoisted(() => vi.fn());
const gate = vi.hoisted(() => vi.fn());
const back = vi.hoisted(() => vi.fn());
const accounts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ getSession: session }));
vi.mock("@/lib/billing/gate", () => ({ requirePlan: plan }));
vi.mock("@/lib/billing/meter", () => ({ aiGate: gate, giveBack: back, monthOf: () => "2027-01" }));
vi.mock("@/lib/billing/usage-store", () => ({ usageRepo: () => ({ add: count }) }));
vi.mock("@/lib/intel", () => ({ workspaceKey: async () => "user:1" }));
vi.mock("@/lib/social/shared", () => ({ socialEngine: () => ({ publishNow: publish, schedule, listAccounts: accounts }) }));
vi.mock("@/lib/live/ai-picture", () => ({ canDraw: () => true, drawPicture: draw }));

import { automationRepo } from "@/lib/automation/shared";
import type { QueueItem } from "@/lib/automation/types";
import { InMemoryStorage, setStorage } from "@/lib/creative/storage";
import { keepPicture, loadPicture, measure, readPicture } from "@/lib/social/pictures";
import { POST as approve } from "@/app/api/live/post/route";
import { POST as picture } from "@/app/api/live/picture/route";

const png = (w: number, h: number) => { const b = Buffer.alloc(60); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const jpg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc4, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0]);
const url = (b: Buffer, mime = "image/png") => `data:${mime};base64,${b.toString("base64")}`;
let n = 0;
const req = (body: unknown) => new NextRequest("http://localhost/api", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": `10.1.0.${n++}` } });
const body = { accountId: "acc", text: "Nine days, by hand.", picture: url(png(1200, 900)), alt: "Nine days", idempotencyKey: "k1" };

beforeEach(() => {
  for (const f of [session, plan, publish, schedule, count, draw, gate, back, accounts]) f.mockReset();
  accounts.mockResolvedValue([{ id: "acc", platform: "linkedin" }, { id: "acc_x", platform: "x" }, { id: "acc_r", platform: "reddit" }, { id: "acc_ig", platform: "instagram_business" }]);
  session.mockResolvedValue({ userId: "1" }); plan.mockResolvedValue(null); gate.mockResolvedValue(null); count.mockResolvedValue(1);
  publish.mockResolvedValue({ state: "published", result: { permalink: "https://www.linkedin.com/feed/update/urn:li:share:7" }, error: null });
  schedule.mockResolvedValue({ state: "scheduled" });
  setStorage(new InMemoryStorage());
});

describe("Approve", () => {
  it("posts the words and the picture on the screen, once", async () => {
    const d = await (await approve(req(body))).json();
    expect(d).toMatchObject({ ok: true, permalink: "https://www.linkedin.com/feed/update/urn:li:share:7" });
    const sent = publish.mock.calls[0][0];
    expect(sent).toMatchObject({ tenant: "user:1", accountId: "acc", platform: "linkedin", idempotencyKey: "k1", content: { text: body.text } });
    expect(JSON.stringify(sent), "the saved job carries a key, not a megabyte").not.toContain("base64");
    expect((await loadPicture("user:1", sent.assets[0]))?.mime).toBe("image/png");
  });
  it("needs an account and a plan", async () => {
    session.mockResolvedValue(null); expect((await approve(req(body))).status).toBe(401);
    session.mockResolvedValue({ userId: "1" }); plan.mockResolvedValue(Response.json({}, { status: 402 })); expect((await approve(req(body))).status).toBe(402);
    expect(publish).not.toHaveBeenCalled();
  });
  it("posts nothing at all if the picture is bad or didn't save", async () => {
    expect((await approve(req({ ...body, picture: url(Buffer.from("<svg onload=alert(1)>".padEnd(80))) }))).status).toBe(422);
    setStorage({ id: "down", upload: async () => { throw new Error("down"); } } as never);
    expect((await approve(req(body))).status).toBe(503);
    expect((await approve(req({ ...body, text: "  " }))).status).toBe(422);
    expect(publish).not.toHaveBeenCalled();
  });
  it("goes where the account is, and sends X its picture too", async () => {
    expect((await approve(req({ ...body, accountId: "acc_ig", picture: undefined }))).status, "Instagram has no post without a picture").toBe(422);
    expect((await approve(req({ ...body, accountId: "acc_r", picture: undefined }))).status, "a person sends Reddit's").toBe(404);
    expect((await approve(req({ ...body, accountId: "someone-else" }))).status).toBe(404);
    expect(publish).not.toHaveBeenCalled();
    await approve(req({ ...body, accountId: "acc_x", picture: undefined, platform: "linkedin" }));
    expect(publish.mock.calls[0][0]).toMatchObject({ platform: "x", accountId: "acc_x", assets: [] });
    await approve(req({ ...body, accountId: "acc_x", ai: true }));
    expect(publish.mock.calls[1][0]).toMatchObject({ platform: "x", assets: [{ kind: "image", madeByAi: true }] });
  });
  it("waits for the time they chose, and refuses one that makes no sense", async () => {
    const at = Date.now() + 86_400_000;
    expect(await (await approve(req({ ...body, at, timezone: "Asia/Kolkata" }))).json()).toMatchObject({ ok: true, state: "scheduled", at });
    expect(schedule.mock.calls[0]).toMatchObject([{ accountId: "acc", platform: "linkedin" }, at, "Asia/Kolkata"]);
    for (const bad of [Date.now() - 1_000, Date.now() + 400 * 86_400_000]) expect((await approve(req({ ...body, at: bad }))).status).toBe(422);
    expect(publish).not.toHaveBeenCalled();
  });
  it("takes the place of that day's own post, for that app and that day only", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2027, 0, 4, 6) });
    const slot = (id: string, platform: string, day: number): QueueItem => ({ id, tenant: "user:1", automationId: "a", platform, source: "ai_queue", at: Date.UTC(2027, 0, day, 9), state: "upcoming", jobId: null, order: 0, note: null }) as QueueItem;
    const repo = automationRepo(); await repo.saveQueue([slot("li4", "linkedin", 4), slot("x4", "x", 4), slot("li5", "linkedin", 5)]);
    publish.mockResolvedValueOnce({ state: "failed", error: "no" }); await approve(req(body));
    expect((await repo.listQueue("user:1")).every((q) => q.state === "upcoming"), "nothing went out, so the day's post still should").toBe(true);
    await approve(req(body));
    expect(Object.fromEntries((await repo.listQueue("user:1")).map((q) => [q.id, q.state]))).toEqual({ li4: "skipped", x4: "upcoming", li5: "upcoming" });
    vi.useRealTimers();
  });
});

describe("a picture for a post", () => {
  it("is known by its bytes, not by what it's called", () => {
    expect(measure(png(1200, 900))).toEqual({ mime: "image/png", width: 1200, height: 900 });
    expect(measure(jpg(1180, 738))).toEqual({ mime: "image/jpeg", width: 1180, height: 738 });
    expect(readPicture(url(jpg(1180, 738), "image/png"))?.mime).toBe("image/jpeg");
    for (const bad of [url(png(20, 20)), url(png(9000, 9000)), "https://evil.example/x.png", "data:image/svg+xml;base64,AAAA", 7, null]) expect(readPicture(bad)).toBeNull();
  });
  it("is never handed to another business", async () => {
    const mine = await keepPicture("user:1", readPicture(body.picture)!, "");
    expect(await loadPicture("user:1", mine)).not.toBeNull();
    expect(await loadPicture("user:2", mine)).toBeNull();
    expect(await loadPicture("user:1", { ...mine, uri: "populr://media/0" })).toBeNull();
  });
});

describe("a picture drawn by AI", () => {
  const ask = { title: "Nine days", text: "Nine days, by hand.", brand: "Latewren" };
  it("takes an account, and stops at the month's number", async () => {
    session.mockResolvedValue(null); expect((await picture(req(ask))).status).toBe(401);
    session.mockResolvedValue({ userId: "1" }); count.mockResolvedValue(31);
    expect((await picture(req(ask))).status).toBe(402);
    count.mockRejectedValue(new Error("db")); expect((await picture(req(ask))).status, "no count, no spending").toBe(503);
    expect(draw).not.toHaveBeenCalled();
  });
  it("gives the turn back when nothing came out", async () => {
    draw.mockResolvedValue(null);
    expect((await picture(req(ask))).status).toBe(502);
    expect(count.mock.calls.map((c) => c[2])).toEqual([1, -1]); expect(back).toHaveBeenCalled();
  });
});
