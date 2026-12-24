import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { InMemorySubscriptionRepo } from "@/lib/billing/store";

// The UGC plan as a second subscription: bought, kept apart from the main one, and never
// mistaken for it.

const st = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  subs: null as unknown,
  access: { allowed: false, reason: "trial_ended", until: null },
  checkouts: [] as { products: string; metadata: string; success: string }[],
  hook: null as null | ((p: unknown) => Promise<void>),
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/db", async (load) => ({ ...(await load<typeof import("@/lib/db")>()), db: () => (async () => []) as never }));
vi.mock("@/lib/billing/gate", () => ({ accessForUser: async () => st.access }));
vi.mock("@/lib/billing/store", async (load) => ({ ...(await load<typeof import("@/lib/billing/store")>()), subscriptionRepo: () => st.subs }));
vi.mock("@polar-sh/nextjs", () => ({
  Checkout: (o: { successUrl: string }) => async (req: Request) => {
    const q = new URL(req.url).searchParams;
    st.checkouts.push({ products: q.get("products") ?? "", metadata: q.get("metadata") ?? "", success: o.successUrl });
    return new Response(null, { status: 302, headers: { location: "https://polar.test/checkout" } });
  },
  Webhooks: (o: { onPayload: (p: unknown) => Promise<void> }) => { st.hook = o.onPayload; return async () => new Response("ok"); },
}));

const { GET: checkout } = await import("@/app/api/billing/checkout/route");
await import("@/app/api/webhooks/polar/route");
const { checkAccount } = await import("@/lib/billing/meter");
const { packFor, ugcPlanFor, ugcPlanOffered } = await import("@/lib/billing/ugc");

const subs = () => st.subs as InMemorySubscriptionRepo;
const month = new Date(Date.now() + 20 * 86_400_000).toISOString();
const paid = (over: Record<string, unknown> = {}) => st.hook!({ type: "subscription.updated", data: { id: "sub_1", status: "active", currentPeriodEnd: month, productId: "ugc-id", customer: { externalId: "u1" }, metadata: {}, ...over } });

const order = (type: string, over: Record<string, unknown> = {}) => st.hook!({ type, data: { id: "ord_1", status: "paid", createdAt: new Date().toISOString(), productId: "pack-id", customer: { externalId: "u1" }, metadata: {}, ...over } });
const DAY = 86_400_000;

beforeEach(() => {
  st.session = { userId: "u1", email: "a@b.c" };
  st.subs = new InMemorySubscriptionRepo();
  st.checkouts = [];
  for (const [k, v] of Object.entries({ POLAR_ACCESS_TOKEN: "t", POLAR_PRODUCT_ID: "main-id", POLAR_PRODUCT_ID_YEARLY: "year-id", POLAR_PRODUCT_ID_UGC: "ugc-id", ARK_API_KEY: "k", BILLING_ENFORCE: "on" })) vi.stubEnv(k, v);
});
afterEach(() => vi.unstubAllEnvs());

describe("buying it", () => {
  const go = (q: string) => checkout(new NextRequest(`https://x.test/api/billing/checkout${q}`));
  it("charges for the UGC plan and comes back to the UGC page", async () => {
    await go("?plan=ugc");
    expect(st.checkouts[0].products).toBe("ugc-id");
    expect(JSON.parse(st.checkouts[0].metadata)).toEqual({ user_id: "u1", plan: "ugc" });
    expect(st.checkouts[0].success).toMatch(/\/studio\/ugc\?subscribed=1$/);
  });
  it("sells Pro as the main plan, once it's on sale", async () => {
    expect((await go("?plan=pro")).headers.get("location")).toContain("billing=pro_unavailable");
    vi.stubEnv("POLAR_PRODUCT_ID_PRO", "pro-id");
    await go("?plan=pro");
    expect(st.checkouts[0].products).toBe("pro-id");
    await paid({ productId: "pro-id" });
    expect(await subs().get("u1")).toMatchObject({ status: "active", productId: "pro-id" });
    expect(await subs().get("ugc:u1")).toBeNull();
  });
  it("sends someone who already pays to change their plan, instead of charging twice", async () => {
    vi.stubEnv("POLAR_PRODUCT_ID_PRO", "pro-id");
    await paid({ productId: "main-id" });
    for (const q of ["", "?plan=pro", "?plan=yearly"]) expect((await go(q)).headers.get("location")).toMatch(/\/api\/billing\/portal$/);
    expect(st.checkouts).toEqual([]);
    await go("?plan=ugc");   // a separate plan, so it can still be bought
    expect(st.checkouts).toHaveLength(1);
  });
  it("isn't sold until there's a product to charge for and something that makes videos", async () => {
    vi.stubEnv("ARK_API_KEY", "");
    expect(ugcPlanOffered()).toBe(false);
    expect((await go("?plan=ugc")).headers.get("location")).toContain("billing=ugc_unavailable");
    vi.stubEnv("ARK_API_KEY", "k"); vi.stubEnv("POLAR_PRODUCT_ID_UGC", "");
    expect((await go("?plan=ugc")).headers.get("location")).toContain("billing=ugc_unavailable");
    expect(st.checkouts).toEqual([]);
  });
});

describe("what a payment gives", () => {
  it("the UGC plan opens UGC and nothing else", async () => {
    await paid();
    expect(await subs().get("u1")).toBeNull();
    expect(await ugcPlanFor("u1")).toMatchObject({ allowed: true, videos: true });
    expect(await checkAccount("u1", { paidOnly: true, ugc: true })).toBeNull();
    expect(await checkAccount("u1", { paidOnly: true })).toMatchObject({ error: "plan_required" });
  });
  it("the main plan stays the main plan", async () => {
    await paid({ id: "sub_main", productId: "main-id" });
    expect((await subs().get("u1"))?.status).toBe("active");
    expect((await ugcPlanFor("u1")).allowed).toBe(false);
  });
  it("one person can hold both, and ending one leaves the other", async () => {
    await paid({ id: "sub_main", productId: "main-id" });
    await paid();
    await paid({ status: "revoked" });
    expect((await subs().get("u1"))?.status).toBe("active");
    expect((await ugcPlanFor("u1")).allowed).toBe(false);
  });
  it("switching product inside one subscription moves it, instead of giving both", async () => {
    await paid({ productId: "main-id" });
    await paid({ productId: "ugc-id" });
    expect((await subs().get("u1"))?.status).toBe("revoked");
    expect((await ugcPlanFor("u1")).allowed).toBe(true);
    await paid({ productId: "main-id" });
    expect((await subs().get("u1"))?.status).toBe("active");
    expect((await ugcPlanFor("u1")).allowed).toBe(false);
  });
  it("a renewal that names nobody still finds its owner and its plan", async () => {
    await paid();
    await paid({ customer: null, status: "past_due" });
    expect(await ugcPlanFor("u1")).toMatchObject({ allowed: true, videos: false });
    expect(await subs().get("u1")).toBeNull();
  });
  it("a product we don't know yet goes by what checkout wrote, never up to the bigger plan", async () => {
    vi.stubEnv("POLAR_PRODUCT_ID_UGC", "");
    await paid({ metadata: { plan: "ugc" } });
    expect(await subs().get("u1")).toBeNull();
    expect((await ugcPlanFor("u1")).allowed).toBe(true);
  });
});

describe("the video pack", () => {
  const go = (q = "?plan=pack") => checkout(new NextRequest(`https://x.test/api/billing/checkout${q}`)).then((r) => r.headers.get("location") ?? "");
  beforeEach(() => vi.stubEnv("POLAR_PRODUCT_ID_PACK", "pack-id"));

  it("is sold once each, when it's on sale, and not to someone whose plan has more", async () => {
    st.session = { userId: "p1", email: "a@b.c" };   // checkout allows ten tries a minute each, and u1 has had theirs
    vi.stubEnv("POLAR_PRODUCT_ID_PACK", "");
    expect(await go()).toContain("billing=pack_unavailable");
    vi.stubEnv("POLAR_PRODUCT_ID_PACK", "pack-id");
    await go();
    expect(st.checkouts).toMatchObject([{ products: "pack-id", success: expect.stringMatching(/\/studio\/ugc\?subscribed=1$/) }]);
    await order("order.paid", { customer: { externalId: "p1" } });
    expect(await go()).toContain("billing=pack_used");
    st.session = { userId: "u2", email: "b@b.c" };
    await paid({ customer: { externalId: "u2" } });
    expect(await go()).toContain("billing=pack_not_needed");
    expect(st.checkouts).toHaveLength(1);
  });
  it("lasts two weeks from when they paid, however often we're told", async () => {
    const at = Date.now() - 3 * DAY, createdAt = new Date(at).toISOString();
    await order("order.paid", { createdAt }); await order("order.paid", { createdAt });
    expect(await packFor("u1")).toMatchObject({ active: true, since: at, until: at + 14 * DAY });
    expect((await packFor("u1", at + 14 * DAY + 1))!.active).toBe(false);
  });
  it("ends when the money goes back, and an old message can't bring it to life", async () => {
    await order("order.paid");
    await order("order.refunded", { status: "partially_refunded" });
    expect((await packFor("u1"))!.active).toBe(true);
    await order("order.refunded", { status: "refunded" });
    await order("order.paid");
    expect((await packFor("u1"))!.active).toBe(false);
  });
  it("a subscription's monthly order is not a pack, and a pack is not a subscription", async () => {
    await order("order.paid", { productId: "main-id" });
    expect(await packFor("u1")).toBeNull();
    await order("order.paid");
    expect(await subs().get("u1")).toBeNull();
    expect(await subs().get("ugc:u1")).toBeNull();
  });
});
