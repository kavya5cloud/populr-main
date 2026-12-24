import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { inventsExperience, figuresIn, unsupportedFigures } from "@/lib/ugc/claims";
import { editVersion, generateUgc } from "@/lib/ugc/engine";
import { buildPrompt } from "@/lib/ugc/ai";
import { InMemoryUgcRepo } from "@/lib/ugc/store";
import { AI_LABEL, cleanClip, planClip, withAiLabel } from "@/lib/ugc/video";
import { CREATOR_STYLES, UGC_FORMATS, type UgcBrief } from "@/lib/ugc/types";
import { InMemoryCreativeJobRepo } from "@/lib/creative/jobs";
import { InMemorySubscriptionRepo } from "@/lib/billing/store";
import { PRO_PLAN, UGC_PLAN, VIDEO_PACK } from "@/lib/billing/plans";

// UGC scripts, the AI clips made from them, and how many of those anyone may make.

const st = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  access: { allowed: true, reason: "trial", until: null } as { allowed: boolean; reason: string; until: number | null },
  jobs: null as unknown, subs: null as unknown, ugc: null as unknown,
  submitted: [] as string[],
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/billing/gate", () => ({ accessForUser: async () => st.access }));
vi.mock("@/lib/billing/store", async (load) => ({ ...(await load<typeof import("@/lib/billing/store")>()), subscriptionRepo: () => st.subs }));
vi.mock("@/lib/ugc/shared", () => ({ ugcRepo: () => st.ugc }));
vi.mock("@/lib/creative/shared", () => ({ creativeJobs: () => st.jobs, creativeContext: () => ({ jobs: st.jobs }) }));
vi.mock("@/lib/creative/lifecycle", () => ({ submit: async (_: unknown, job: { id: string }) => { st.submitted.push(job.id); return { ...job, status: "submitted" }; } }));

const { overLimit, videoAllowance, videosPerDay } = await import("@/lib/creative/allowance");
const { monthBefore, recordPack, ugcPlanFor, ugcPlanKey } = await import("@/lib/billing/ugc");
const { GET, POST } = await import("@/app/api/ugc/video/route");
const ugcRoute = await import("@/app/api/ugc/route");

const brief: UgcBrief = {
  product: "Asha's Bakery", audience: "families in Indiranagar", outcome: "fresh sourdough by 8 am",
  format: "testimonial", creatorStyle: "founder", voiceStyle: "conversational",
};
const CTX = {
  tenant: "user:u1", brand: { name: "Asha's Bakery", voice: [] }, audience: "families",
  market: { headline: "", trends: [], competitors: [], opportunities: [], keywords: [] },
  memory: [], learned: { patterns: [], insights: [] }, references: [], platforms: [], previousCampaigns: [], missing: [],
} as never;
const jobs = () => st.jobs as InMemoryCreativeJobRepo;
const subs = () => st.subs as InMemorySubscriptionRepo;
const make = (ws: string, n: number, tag = "a") => Promise.all(Array.from({ length: n }, (_, i) =>
  jobs().create({ workspaceKey: ws, idempotencyKey: `${ws}-${tag}-${i}`, provider: "seedance-video", brief: {}, storyboard: {}, costEstimate: null })));
const onUgcPlan = (over: Partial<{ status: "active" | "canceled" | "past_due" | "revoked"; end: number | null; updatedAt: number }> = {}) =>
  subs().upsert({ userId: ugcPlanKey("u1"), externalId: "sub_ugc", status: over.status ?? "active", currentPeriodEnd: over.end === undefined ? Date.now() + 10 * 86_400_000 : over.end, productId: "ugc-id", updatedAt: over.updatedAt ?? Date.now() });
const onPro = () => subs().upsert({ userId: "u1", externalId: "sub_pro", status: "active", currentPeriodEnd: Date.now() + 5 * 86_400_000, productId: "pro-id", updatedAt: Date.now() });

beforeEach(() => {
  st.session = { userId: "u1", email: "a@b.c" };
  st.access = { allowed: true, reason: "trial", until: null };
  st.jobs = new InMemoryCreativeJobRepo(); st.subs = new InMemorySubscriptionRepo(); st.ugc = new InMemoryUgcRepo();
  st.submitted = [];
  for (const [k, v] of Object.entries({ ARK_API_KEY: "test-key", POLAR_ACCESS_TOKEN: "t", POLAR_PRODUCT_ID: "main-id", POLAR_PRODUCT_ID_UGC: "ugc-id" })) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe("a script says nothing that isn't true", () => {
  const everything = UGC_FORMATS.flatMap((format) => CREATOR_STYLES.flatMap((creatorStyle) =>
    generateUgc("user:u1", { ...brief, format, creatorStyle }, { versions: 5 }).versions.flatMap((v) => [v.hook.text, ...v.scenes.map((s) => s.line), v.caption])));

  it("the built-in scripts never claim an experience for whoever reads them", () => {
    const outside = everything.map((l) => l.replace(/\[[^\]]*\]/g, "")).join("\n");
    expect(outside).not.toMatch(/I've (done|used|tried)|used to take me|last three I tried|I'd never done|I didn't think this would/i);
  });
  it("leaves a marked gap where only they can speak", () => {
    expect(everything.some((l) => /\[Say /.test(l))).toBe(true);
  });
  it("asks the model for the same, from the page, in the language asked for", () => {
    const p = buildPrompt({ ...brief, language: "hi-IN" }, 3, CTX);
    expect(p).toMatch(/square brackets/);
    expect(p).toMatch(/concrete detail from the page/);
    expect(p).toMatch(/Hindi/);
    expect(buildPrompt(brief, 3, CTX)).not.toMatch(/translated from English/);
  });
});

describe("figures nobody gave us", () => {
  const v = generateUgc("user:u1", brief, { versions: 1 }).versions[0];
  it("are listed for the owner to check", () => {
    const said = { ...v, scenes: [{ ...v.scenes[0], line: "Loaves from ₹180, baked at 4am, and 92% come back." }], caption: "Fresh by 8 am" };
    expect(unsupportedFigures(said, brief, "Sourdough loaf ₹180. We start baking early.")).toEqual(["4am", "92%"]);
  });
  it("match whatever way the site writes them", () => {
    const said = { ...v, scenes: [{ ...v.scenes[0], line: "Over 1,200 loaves" }], caption: "" };
    expect(unsupportedFigures(said, brief, "1200 loaves a week")).toEqual([]);
    expect(unsupportedFigures({ ...said, scenes: [{ ...v.scenes[0], line: "सिर्फ ₹१८०" }] }, brief, "₹180")).toEqual([]);
  });
  it("are times too, however they're written", () => {
    const said = { ...v, caption: "", scenes: [{ ...v.scenes[0], line: "Out the door in ten minutes, at yours in under 4 hours." }] };
    expect(unsupportedFigures(said, brief, "4 flavours. Order any day.")).toEqual(["ten minutes", "4 hours"]);
    expect(unsupportedFigures(said, brief, "Packed in 10 mins, delivered within four hours")).toEqual([]);
  });
  it("leave a small count alone, which is a way of talking", () => {
    expect(figuresIn("3 reasons to come by")).toEqual([]);
  });
});

describe("what a clip may show", () => {
  it("never a face, a customer, someone talking, a logo or a screen", () => {
    expect(cleanClip([
      "Hands shaping dough on a floured table", "A smiling customer holds up the bread", "Close-up of a woman's face",
      "The owner talks to camera", "The logo on the door", "A phone screen with the order",
    ])).toEqual(["Hands shaping dough on a floured table"]);
  });
  it("a shot that says so itself is fine", () => {
    expect(cleanClip(["Hands at the oven door, no faces visible"])).toHaveLength(1);
  });
  it("tells the maker the same rules every time, and fits the seconds exactly", () => {
    const { versions } = generateUgc("user:u1", brief, { versions: 1 });
    const plan = planClip(brief, versions[0]);
    expect(plan.spec.prompt).toMatch(/nobody speaks and no face is visible/);
    expect(plan.spec.prompt).toMatch(/No customers, reviews or testimonials/);
    expect(plan.shots.reduce((n, s) => n + s.durationSec, 0)).toBe(plan.spec.durationSec);
  });
  it("is labelled as AI once, however many times it's sent", () => {
    expect(withAiLabel(withAiLabel("Fresh bread"))).toBe(`Fresh bread\n\n${AI_LABEL}`);
  });
});

describe("how many videos", () => {
  const left = async (now = Date.now()) => videoAllowance(jobs(), "user:u1", "u1", now);

  it("none before paying or on the main plan, and says what does have them", async () => {
    for (const reason of ["trial", "subscription"]) {
      st.access = { allowed: true, reason, until: null };
      expect(await left()).toMatchObject({ limit: 0, left: 0 });
      expect((await left()).refusal).toMatch(/AI videos come with the UGC plan\. Videos made from your own photos are free/);
    }
  });
  it("Pro's own number, and both together", async () => {
    vi.stubEnv("POLAR_PRODUCT_ID_PRO", "pro-id");
    st.access = { allowed: true, reason: "subscription", until: null };
    await onPro();
    expect((await left()).limit).toBe(PRO_PLAN.videos);
    await onUgcPlan();
    expect((await left()).limit).toBe(PRO_PLAN.videos + UGC_PLAN.videos);
  });
  it("the pack's five, then what to do next, and it adds to a plan bought later", async () => {
    st.access = { allowed: false, reason: "trial_ended", until: null };
    vi.stubEnv("POLAR_PRODUCT_ID_PACK", "pack-id");
    expect(await left()).toMatchObject({ limit: 0, offerPack: true });
    await recordPack({ id: "ord_1", userId: "u1", productId: "pack-id", paidAt: Date.now() - 1000, refunded: false });
    expect(await left()).toMatchObject({ limit: VIDEO_PACK.videos, left: VIDEO_PACK.videos, refusal: null, offerPack: false });
    await make("user:u1", VIDEO_PACK.videos);
    expect((await left()).refusal).toBe("You've made the 5 videos in your pack. The UGC plan has 18 a month.");
    expect((await left(Date.now() + 15 * 86_400_000)).limit).toBe(0);
    await onUgcPlan({ end: Date.now() + 29 * 86_400_000 });
    expect((await left()).left).toBe(UGC_PLAN.videos);
  });
  it("not in the days after Pro's payment failed", async () => {
    vi.stubEnv("POLAR_PRODUCT_ID_PRO", "pro-id");
    st.access = { allowed: true, reason: "grace", until: null };
    await onPro();
    expect((await left()).limit).toBe(0);
  });
  it("the UGC plan's own number, on its own, even when the trial is over", async () => {
    st.access = { allowed: false, reason: "trial_ended", until: null };
    await onUgcPlan();
    expect((await left()).limit).toBe(UGC_PLAN.videos);
    await make("user:u1", UGC_PLAN.videos);
    expect((await left()).refusal).toMatch(/made this month's 18 videos\. You get 18 more on/);
  });
  it("a payment that failed makes no videos, though the rest of the plan has its few days", async () => {
    await onUgcPlan({ status: "past_due" });
    expect(await ugcPlanFor("u1")).toMatchObject({ allowed: true, videos: false });
    await make("user:u1", 1);
    expect((await left()).refusal).toMatch(/couldn't take your last payment/);
  });
  it("counts from the day they paid, not the first of the month", () => {
    expect(new Date(monthBefore(Date.UTC(2026, 11, 28))).toISOString()).toBe("2026-11-28T00:00:00.000Z");
    expect(new Date(monthBefore(Date.UTC(2027, 2, 31))).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(new Date(monthBefore(Date.UTC(2027, 0, 31))).toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });
  it("one that came to nothing isn't theirs to lose, but still counts toward the day's spending", async () => {
    await onUgcPlan();
    const [{ job }] = await make("user:u1", 1);
    await jobs().update(job.id, { status: "failed" });
    expect((await left()).left).toBe(UGC_PLAN.videos);
    vi.stubEnv("VIDEO_DAILY_LIMIT", "1");
    expect((await left()).refusal).toMatch(/all the videos it can today/);
  });
  it("everyone together stops at the day's limit, and a mistyped limit isn't no limit", async () => {
    await onUgcPlan();
    vi.stubEnv("VIDEO_DAILY_LIMIT", "lots");
    expect(videosPerDay()).toBe(100);
    vi.stubEnv("VIDEO_DAILY_LIMIT", "0");
    expect((await left()).refusal).toMatch(/today/);
  });
  it("catches the extra one when two land together", async () => {
    await onUgcPlan();
    await make("user:u1", UGC_PLAN.videos - 1);
    const a = await left();
    await make("user:u1", 2, "b");
    expect(await overLimit(jobs(), "user:u1", a)).toBe(true);
  });
});

describe("making one", () => {
  const press = (body: Record<string, unknown>) => POST(new NextRequest("https://x.test/api/ugc/video", { method: "POST", body: JSON.stringify(body) }));
  const saved = async (tenant = "user:u1") => {
    const pkg = generateUgc(tenant, brief, { versions: 1 });
    await (st.ugc as InMemoryUgcRepo).save(pkg);
    return pkg;
  };

  it("needs an account, whatever workspace id is sent", async () => {
    st.session = null;
    expect((await press({ id: "x", versionId: "y", wsid: "someone-elses" })).status).toBe(401);
  });
  it("says it's off when there's no key, and buys nothing", async () => {
    vi.stubEnv("ARK_API_KEY", "");
    expect((await press({ id: "x", versionId: "y" })).status).toBe(503);
    expect(await (await GET(new NextRequest("https://x.test/api/ugc/video"))).json()).toEqual({ ok: true, on: false });
  });
  it("makes it once for one press, and remembers it on the script", async () => {
    await onUgcPlan();
    const pkg = await saved();
    const body = { id: pkg.id, versionId: pkg.versions[0].id, nonce: "n1" };
    const a = await (await press(body)).json(), b = await (await press(body)).json();
    expect(a.id).toBe(b.id);
    expect(st.submitted).toHaveLength(1);
    expect(a.package.versions[0].videoJobId).toBe(a.id);
  });
  it("stops at the limit without paying for another", async () => {
    await onUgcPlan();
    await make("user:u1", UGC_PLAN.videos - 1);
    const pkg = await saved();
    const go = (nonce: string) => press({ id: pkg.id, versionId: pkg.versions[0].id, nonce });
    expect((await go("n1")).status).toBe(200);
    expect((await go("n2")).status).toBe(429);
    expect(st.submitted).toHaveLength(1);
  });
  it("won't touch another business's script", async () => {
    const pkg = await saved("user:someone-else");
    expect((await press({ id: pkg.id, versionId: pkg.versions[0].id })).status).toBe(404);
  });
});

describe("scripts belong to someone", () => {
  it("a request with no account and no workspace gets nothing, not a shared pile", async () => {
    st.session = null;
    expect((await ugcRoute.GET(new NextRequest("https://x.test/api/ugc"))).status).toBe(400);
    const r = await ugcRoute.POST(new NextRequest("https://x.test/api/ugc", { method: "POST", body: JSON.stringify({ op: "generate", ...brief }) }));
    expect(r.status).toBe(400);
  });
  it("a clip shot we can't use is refused, not quietly swapped", async () => {
    const pkg = generateUgc("user:u1", brief, { versions: 1 });
    await (st.ugc as InMemoryUgcRepo).save(pkg);
    const r = await ugcRoute.POST(new NextRequest("https://x.test/api/ugc", { method: "POST", body: JSON.stringify({ op: "edit", id: pkg.id, versionId: pkg.versions[0].id, clip: ["A happy customer smiles at the camera"] }) }));
    expect(r.status).toBe(422);
    expect((await r.json()).hint).toMatch(/can't show faces/);
  });
  it("an edit keeps the clip and its video", () => {
    const pkg = generateUgc("user:u1", brief, { versions: 1 }), id = pkg.versions[0].id;
    const next = editVersion(editVersion(pkg, id, { videoJobId: "j1" }), id, { caption: "New" });
    expect(next.versions[0]).toMatchObject({ caption: "New", videoJobId: "j1", clip: pkg.versions[0].clip });
  });
});


describe("experiences a script must not make up", () => {
  const staff = { product: "Asha's Bakery", creatorStyle: "newcomer" as const };
  const owner = { product: "Asha's Bakery", creatorStyle: "founder" as const };
  it.each([
    "I'd been posting daily, but traffic stayed the same.",
    "Then I tried Populr's free check.",
    "It told me Google wasn't seeing my page.",
    "I updated the file, and orders jumped by the next week.",
    "I used to waste hours guessing what to post.",
    "My bakery was getting customers, but no new ones.",
    "When I pasted my URL, it gave me a list.",
    "I run a salon in Pune.",
    "Why I keep ordering from Theobroma.",
    "Same-day brownies delivered to my Mumbai flat.",
    "Perfect for our Mumbai family night.",
    "The brownies were still warm, and the kids went straight to the plate.",
    "I just received a chocolate brownie.",
    "Eggless brownies. Mumbai families love it!",
    "Same-day delivery meant the birthday surprise happened right on time.",
  ])("catches: %s", (line) => expect(inventsExperience(line, staff)).toBe(true));
  it.each([
    "This is the sourdough. It rests overnight.",
    "Paste your site and you get a list of what to fix.",
    "[Say what it tastes like to you.]",
    "This is the plain loaf. [I tried it when...]",
    "We bake it every morning at five.",
    "Would you pay ₹280 for bread?",
  ])("leaves alone: %s", (line) => expect(inventsExperience(line, staff)).toBe(false));
  it("lets the owner say whose business it is, and nobody else's", () => {
    expect(inventsExperience("I run Asha's Bakery in Pune.", owner)).toBe(false);
    expect(inventsExperience("I run a different shop.", owner)).toBe(true);
    expect(inventsExperience("We started in 2004 and we've kept the same recipe.", owner)).toBe(false);
    expect(inventsExperience("We started ordering last year.", staff)).toBe(true);
  });
});
