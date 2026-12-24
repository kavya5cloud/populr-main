import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { InMemorySubscriptionRepo } from "@/lib/billing/store";
import { isOver, type Subscription } from "@/lib/billing/access";

// A subscription that is over must leave a way to buy a new one. The founder's own had failed on
// Oct 16 and been cancelled on Nov 6, and the account page offered only "Manage billing".

const DAY = 86_400_000;
const st = vi.hoisted(() => ({ subs: null as unknown, hook: null as null | ((p: unknown) => Promise<void>) }));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ userId: "u1", email: "a@b.c" }) }));
vi.mock("@/lib/throttle", () => ({ rateLimit: () => ({ allowed: true }), requestKey: () => "k" }));
vi.mock("@/lib/billing/gate", async () => {
  const { accessFor, ACCESS_MESSAGE } = await import("@/lib/billing/access");
  return {
    accessForUser: async (id: string) => accessFor({ trialEndsAt: 1, subscription: await (st.subs as InMemorySubscriptionRepo).get(id) }),
    accessMessage: (a: { reason: keyof typeof ACCESS_MESSAGE }) => ACCESS_MESSAGE[a.reason],
  };
});
vi.mock("@/lib/billing/store", async (load) => ({ ...(await load<typeof import("@/lib/billing/store")>()), subscriptionRepo: () => st.subs }));
vi.mock("@polar-sh/nextjs", () => ({ Webhooks: (o: { onPayload: (p: unknown) => Promise<void> }) => { st.hook = o.onPayload; return async () => new Response("ok"); } }));

const { GET } = await import("@/app/api/billing/route");
await import("@/app/api/webhooks/polar/route");

const row = (over: Partial<Subscription> = {}): Subscription => ({ userId: "u1", externalId: "sub_old", status: "canceled", currentPeriodEnd: Date.now() - 5 * DAY, productId: "main", updatedAt: Date.now() - 40 * DAY, ...over });
const panel = async (sub?: Subscription) => { if (sub) await (st.subs as InMemorySubscriptionRepo).upsert(sub); return (await GET(new NextRequest("https://x.test/api/billing"))).json(); };
const polar = (data: Record<string, unknown>) => st.hook!({ type: "subscription.updated", data: { id: "sub_old", status: "active", currentPeriodEnd: new Date(Date.now() + 20 * DAY).toISOString(), productId: "main", customer: { externalId: "u1" }, metadata: {}, ...data } });

beforeEach(() => {
  st.subs = new InMemorySubscriptionRepo();
  for (const [k, v] of Object.entries({ POLAR_ACCESS_TOKEN: "t", POLAR_PRODUCT_ID: "main", POLAR_PRODUCT_ID_UGC: "ugc" })) vi.stubEnv(k, v);
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("what the account page offers", () => {
  it.each([["cancelled and past its date", {}], ["failed, and Polar stopped retrying", { status: "past_due" }], ["revoked", { status: "revoked" }]] as const)(
    "%s: Subscribe, plus the old receipts", async (_, over) => {
      const d = await panel(row(over));
      expect(d).toMatchObject({ allowed: false, manageable: false, subscribed: false, canSubscribe: true, pastPayments: true, reason: "trial_ended" });
      expect(d.message).toMatch(/subscription has ended/i); expect(d.message).not.toMatch(/update your card/i);
    });

  it.each([
    ["paying", { status: "active", currentPeriodEnd: Date.now() + 9 * DAY }],
    ["cancelled but paid up", { currentPeriodEnd: Date.now() + 9 * DAY }],
    ["failed last week, still being retried", { status: "past_due", updatedAt: Date.now() - 7 * DAY }],
  ] as const)("%s: their billing page, not a second subscription", async (_, over) => {
    expect(await panel(row(over))).toMatchObject({ manageable: true, subscribed: true, pastPayments: false });
  });

  it("a gifted month that ran out has no receipts to show", async () => {
    expect(await panel(row({ externalId: "comp_1", status: "revoked" }))).toMatchObject({ manageable: false, pastPayments: false, canSubscribe: true });
  });

  it("an ended UGC plan can be bought again too", async () => {
    expect((await panel(row({ userId: "ugc:u1", productId: "ugc" }))).ugc).toMatchObject({ status: null, manageable: false });
  });
});

describe("what Polar tells us", () => {
  it("gives no free month when a card finally fails", async () => {
    await polar({ status: "canceled", endedAt: new Date().toISOString() });
    const sub = (await (st.subs as InMemorySubscriptionRepo).get("u1"))!;
    expect(isOver(sub)).toBe(true); expect((await panel()).allowed).toBe(false);
  });

  it("late news about the old subscription leaves the new one on", async () => {
    await panel(row()); await polar({ id: "sub_new" });
    await polar({ status: "canceled", endedAt: new Date().toISOString() });
    expect(await panel()).toMatchObject({ allowed: true, subscribed: true, manageable: true });
    await polar({ id: "sub_new", status: "canceled", endedAt: new Date().toISOString() });
    expect((await panel()).allowed).toBe(false);
  });
});
