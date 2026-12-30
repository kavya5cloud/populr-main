import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GRACE_DAYS, isOver, type Subscription } from "@/lib/billing/access";
import { InMemorySubscriptionRepo } from "@/lib/billing/store";
import { verifyWebhook } from "@/lib/billing/webhook";

// Dodo Payments takes over from Polar in January 2027. Nothing here talks to them: what they
// send and answer is written as their docs describe it.

const DAY = 86_400_000;
const SECRET = `whsec_${Buffer.from("a test signing key, not a real one").toString("base64")}`;
const st = vi.hoisted(() => ({ subs: null as unknown, session: null as { userId: string; email: string } | null }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/billing/store", async (load) => ({ ...(await load<typeof import("@/lib/billing/store")>()), subscriptionRepo: () => st.subs }));
vi.mock("@polar-sh/nextjs", () => {
  const polar = () => async () => new Response(null, { status: 302, headers: { location: "https://polar.test/page" } });
  return { Checkout: polar, CustomerPortal: polar, Webhooks: () => async () => new Response("ok") };
});

const { POST: hook } = await import("@/app/api/webhooks/dodo/route");
const { GET: checkout } = await import("@/app/api/billing/checkout/route");
const { GET: portal } = await import("@/app/api/billing/portal/route");
const { GET: comeBack } = await import("@/app/api/billing/return/[to]/route");
const { billingConfig, tierOf } = await import("@/lib/billing/config");
const { packFor, ugcPlanFor } = await import("@/lib/billing/ugc");

let n = 0;
const repo = () => st.subs as InMemorySubscriptionRepo;
const row = (over: Partial<Subscription> = {}): Subscription => ({ userId: "u1", externalId: "sub_1", status: "active", currentPeriodEnd: Date.now() + 9 * DAY, productId: "main", updatedAt: Date.now(), ...over });
const sign = (raw: string, id: string, ts: number, secret = SECRET) => `v1,${createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${ts}.${raw}`).digest("base64")}`;
function send(type: string, data: object, o: { secret?: string; ts?: number; alter?: (raw: string) => string } = {}) {
  const raw = JSON.stringify({ business_id: "bus_1", type, timestamp: new Date().toISOString(), data }), id = `msg_${n++}`, ts = o.ts ?? Math.floor(Date.now() / 1000);
  return hook(new NextRequest("https://x.test/api/webhooks/dodo", { method: "POST", body: o.alter ? o.alter(raw) : raw, headers: { "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": sign(raw, id, ts, o.secret) } }));
}
const sub = (over: object = {}) => ({ payload_type: "Subscription", subscription_id: "sub_1", status: "active", product_id: "main", next_billing_date: new Date(Date.now() + 30 * DAY).toISOString(), cancel_at_next_billing_date: false, customer: { customer_id: "cus_1", email: "a@b.c" }, metadata: { user_id: "u1" }, ...over });
const payment = (over: object = {}) => ({ payload_type: "Payment", payment_id: "pay_1", status: "succeeded", created_at: new Date().toISOString(), product_cart: [{ product_id: "pack", quantity: 1 }], metadata: { user_id: "u1", plan: "pack" }, ...over });

/** Dodo's API, as far as we use it. */
const asked: { url: string; auth: string; body: Record<string, unknown> | null }[] = [];
const dodo = { answer: null as null | ((url: string) => Response) };
const land = async (go: typeof checkout, path: string) => new URL((await go(new NextRequest(`https://x.test${path}`))).headers.get("location")!);

beforeEach(() => {
  st.subs = new InMemorySubscriptionRepo(); st.session = { userId: `u${n++}`, email: "a@b.c" };
  asked.length = 0; dodo.answer = null;
  for (const [k, v] of Object.entries({
    BILLING_PROVIDER: "dodo", DODO_PAYMENTS_API_KEY: "key", DODO_PAYMENTS_WEBHOOK_KEY: SECRET, ARK_API_KEY: "k",
    DODO_PRODUCT_ID: "main", DODO_PRODUCT_ID_YEARLY: "year", DODO_PRODUCT_ID_PRO: "pro", DODO_PRODUCT_ID_UGC: "ugc", DODO_PRODUCT_ID_PACK: "pack",
    POLAR_ACCESS_TOKEN: "t", POLAR_PRODUCT_ID: "polar-main", POLAR_PRODUCT_ID_PRO: "polar-pro",
  })) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", async (u: string, o: RequestInit) => {
    const url = String(u);
    asked.push({ url, auth: (o.headers as Record<string, string>).Authorization, body: o.body ? JSON.parse(String(o.body)) : null });
    if (dodo.answer) return dodo.answer(url);
    if (url.endsWith("/checkouts")) return Response.json({ session_id: "cks_1", checkout_url: "https://test.checkout.dodopayments.com/session/cks_1" });
    if (url.includes("/customer-portal/session")) return Response.json({ link: "https://customer.dodopayments.com/session/x" });
    return Response.json({ customer: { customer_id: "cus_1" } });
  });
  vi.spyOn(console, "info").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("which shop is open", () => {
  it("stays Polar until told otherwise", () => {
    vi.stubEnv("BILLING_PROVIDER", ""); expect(billingConfig()).toMatchObject({ provider: "polar", productId: "polar-main" });
    vi.stubEnv("BILLING_PROVIDER", "dodo"); expect(billingConfig()).toMatchObject({ provider: "dodo", productId: "main" });
  });

  it("doesn't open half set up: without the webhook people would pay and get nothing", () => {
    for (const k of ["DODO_PAYMENTS_API_KEY", "DODO_PRODUCT_ID", "DODO_PAYMENTS_WEBHOOK_KEY"]) {
      const was = process.env[k]!; vi.stubEnv(k, "");
      expect(billingConfig().configured, k).toBe(false); vi.stubEnv(k, was);
    }
    expect(billingConfig().configured).toBe(true);
  });

  it("takes real money only when told to", () => {
    expect(billingConfig().server).toBe("sandbox");
    vi.stubEnv("DODO_PAYMENTS_ENVIRONMENT", "live_mode"); expect(billingConfig().server).toBe("production");
  });

  it("knows a Pro plan from either", () => {
    for (const productId of ["pro", "polar-pro"]) expect(tierOf({ productId, externalId: "sub_1" })).toBe("pro");
    for (const productId of ["main", "polar-main", null, ""]) expect(tierOf({ productId, externalId: "sub_1" })).toBe("populr");
  });
});

describe("the signature", () => {
  it("matches the published example for the standard Dodo uses", () => {
    // The sample key from the public docs, not ours. In two pieces so secret scanners don't report it.
    const at = 1614265330;
    expect(verifyWebhook({
      rawBody: '{"test": 2432232314}', secret: ["whsec", "MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"].join("_"),
      headers: { id: "msg_p5jXN8AQM9LWM0D4loKWxJek", timestamp: String(at), signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=" },
    }, at * 1000)).toEqual({ ok: true });
  });

  it("anything unsigned, altered, old or signed by someone else gives nothing", async () => {
    const other = `whsec_${Buffer.from("somebody else's key").toString("base64")}`;
    const tries = [
      hook(new NextRequest("https://x.test/", { method: "POST", body: JSON.stringify({ type: "subscription.active", data: sub() }) })),
      send("subscription.active", sub(), { secret: other }),
      send("subscription.active", sub(), { ts: Math.floor(Date.now() / 1000) - 3600 }),
      send("subscription.active", sub(), { alter: (r) => r.replace('"u1"', '"u2"') }),
    ];
    for (const t of tries) expect((await t).status).toBe(401);
    vi.stubEnv("DODO_PAYMENTS_WEBHOOK_KEY", ""); expect((await send("subscription.active", sub())).status).toBe(401);
    expect(await repo().get("u1")).toBeNull(); expect(await repo().get("u2")).toBeNull();
  });
});

describe("what a subscription event does", () => {
  it("paying gives access until the next payment", async () => {
    expect((await send("subscription.active", sub())).status).toBe(200);
    expect(await repo().get("u1")).toMatchObject({ status: "active", externalId: "sub_1", productId: "main" });
    expect((await repo().get("u1"))!.currentPeriodEnd).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it("cancelling at the end of the month keeps the month, and changing your mind keeps the plan", async () => {
    await send("subscription.updated", sub({ cancel_at_next_billing_date: true }));
    expect(await repo().get("u1")).toMatchObject({ status: "canceled" }); expect(isOver((await repo().get("u1"))!)).toBe(false);
    await send("subscription.reactivated", sub()); expect((await repo().get("u1"))!.status).toBe("active");
    await send("subscription.cancelled", sub({ status: "cancelled" })); expect(isOver((await repo().get("u1"))!)).toBe(true);
  });

  it("a failed card gets a few days, counted from the first failure", async () => {
    await send("subscription.on_hold", sub({ status: "on_hold" }));
    const first = (await repo().get("u1"))!; expect(first.status).toBe("past_due");
    await repo().upsert({ ...first, updatedAt: Date.now() - (GRACE_DAYS + 1) * DAY });
    await send("subscription.payment_method_inactive", sub({ status: "on_hold" }));
    expect((await repo().get("u1"))!.updatedAt).toBeLessThan(Date.now() - GRACE_DAYS * DAY);
    await send("subscription.active", sub()); expect((await repo().get("u1"))!.status).toBe("active");
  });

  it.each(["paused", "expired", "cancelled", "something new"])("%s is no access", async (status) => {
    await send("subscription.updated", sub({ status })); expect((await repo().get("u1"))!.status).toBe("revoked");
  });

  it("one that never started leaves nothing behind", async () => {
    for (const status of ["pending", "failed"]) expect((await send("subscription.updated", sub({ status }))).status).toBe(200);
    expect(await repo().get("u1")).toBeNull();
  });

  it("the UGC plan is its own, and switching product moves the person across", async () => {
    await send("subscription.active", sub({ product_id: "ugc" }));
    expect((await ugcPlanFor("u1")).videos).toBe(true); expect(await repo().get("u1")).toBeNull();
    await send("subscription.plan_changed", sub({ product_id: "pro" }));
    expect((await ugcPlanFor("u1")).allowed).toBe(false); expect(tierOf((await repo().get("u1"))!)).toBe("pro");
  });

  it("late news about an old one leaves the new one on, Polar's included", async () => {
    await repo().upsert(row({ externalId: "0b7c-polar", productId: "polar-main", status: "revoked" }));
    await send("subscription.active", sub({ subscription_id: "sub_2" }));
    await send("subscription.cancelled", sub({ status: "cancelled" }));
    expect(await repo().get("u1")).toMatchObject({ externalId: "sub_2", status: "active" });
  });

  it("knows whose it is later on without being told again, and never goes by email", async () => {
    await send("subscription.active", sub({ metadata: {} })); expect(await repo().get("u1")).toBeNull();
    await send("subscription.active", sub()); await send("subscription.on_hold", sub({ status: "on_hold", metadata: {} }));
    expect((await repo().get("u1"))!.status).toBe("past_due");
  });

  it("asks to be told again when we couldn't write it down", async () => {
    vi.spyOn(repo(), "upsert").mockRejectedValueOnce(new Error("database down"));
    expect((await send("subscription.active", sub())).status).toBe(500);
    expect((await send("subscription.active", sub())).status).toBe(200);
  });
});

describe("the video pack", () => {
  it("is given once it's paid for, and only for the pack", async () => {
    await send("payment.succeeded", payment({ payment_id: "pay_9", product_cart: null }));
    await send("payment.succeeded", payment({ payment_id: "pay_8", product_cart: [{ product_id: "main" }] }));
    await send("payment.succeeded", payment({ payment_id: "pay_7", status: "processing" }));
    expect(await packFor("u1")).toBeNull();
    await send("payment.succeeded", payment()); expect(await packFor("u1")).toMatchObject({ active: true, orderId: "pay_1" });
  });

  it("ends with a full refund, not a partial one, and not somebody else's", async () => {
    await send("payment.succeeded", payment());
    await send("refund.succeeded", { payment_id: "pay_1", is_partial: true });
    await send("refund.succeeded", { payment_id: "pay_2", is_partial: false });
    expect((await packFor("u1"))!.active).toBe(true);
    await send("refund.succeeded", { payment_id: "pay_1", is_partial: false }); expect((await packFor("u1"))!.active).toBe(false);
    await send("payment.succeeded", payment()); expect((await packFor("u1"))!.active).toBe(false);   // heard again, late
  });
});

describe("Subscribe", () => {
  it("opens Dodo's page for the person signed in, whatever the address asks for", async () => {
    const to = await land(checkout, "/api/billing/checkout?plan=yearly&metadata_user_id=victim&customer_id=cus_victim&products=x");
    expect(to.href).toBe("https://test.checkout.dodopayments.com/session/cks_1");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ url: "https://test.dodopayments.com/checkouts", auth: "Bearer key" });
    expect(asked[0].body).toMatchObject({
      product_cart: [{ product_id: "year", quantity: 1 }], metadata: { user_id: st.session!.userId }, customer: { email: "a@b.c" },
      feature_flags: { always_create_new_customer: true },
    });
    expect(JSON.stringify(asked[0].body)).not.toContain("victim");
  });

  it.each([["", "main", "app"], ["?plan=pro", "pro", "app"], ["?plan=ugc", "ugc", "ugc"], ["?plan=pack", "pack", "ugc"]])("%s sells the right thing and comes back to the right page", async (q, product, to) => {
    await land(checkout, `/api/billing/checkout${q}`);
    expect(asked[0].body).toMatchObject({ product_cart: [{ product_id: product }] });
    expect(asked[0].body!.return_url).toMatch(new RegExp(`/api/billing/return/${to}$`));
  });

  it("uses live mode's address once live", async () => {
    vi.stubEnv("DODO_PAYMENTS_ENVIRONMENT", "live_mode"); await land(checkout, "/api/billing/checkout");
    expect(asked[0].url).toBe("https://live.dodopayments.com/checkouts");
  });

  it("puts a second purchase with the first", async () => {
    await repo().upsert(row({ userId: st.session!.userId }));
    await land(checkout, "/api/billing/checkout?plan=ugc");
    expect(asked[1].body).toMatchObject({ customer: { customer_id: "cus_1" }, feature_flags: { always_create_new_customer: false } });
  });

  it("someone already paying gets their billing page, not a second bill", async () => {
    await repo().upsert(row({ userId: st.session!.userId }));
    expect((await land(checkout, "/api/billing/checkout")).pathname).toBe("/api/billing/portal"); expect(asked).toHaveLength(0);
  });

  it.each([
    ["refused", () => Response.json({ code: "UNAUTHORIZED", message: "secret detail a@b.c" }, { status: 401 })],
    ["down", () => { throw new Error("network"); }],
    ["a page that isn't theirs", () => Response.json({ checkout_url: "https://dodopayments.com.evil.example/pay" })],
    ["no page", () => Response.json({ session_id: "x" })],
  ])("(%s) says so on the account page, and logs nothing private", async (_, answer) => {
    dodo.answer = answer as () => Response;
    const to = await land(checkout, "/api/billing/checkout");
    expect(to.pathname).toBe("/account"); expect(to.searchParams.get("billing")).toBe("checkout_failed");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/a@b\.c|Bearer|"key"/);
  });
});

describe("Manage billing", () => {
  it("opens the shop they bought from, whichever is open now", async () => {
    const userId = st.session!.userId;
    await repo().upsert(row({ userId, externalId: "0b7c-polar" })); expect((await land(portal, "/api/billing/portal")).host).toBe("polar.test");
    await repo().upsert(row({ userId, externalId: "sub_1" })); expect((await land(portal, "/api/billing/portal")).host).toBe("customer.dodopayments.com");
    vi.stubEnv("BILLING_PROVIDER", ""); expect((await land(portal, "/api/billing/portal")).host).toBe("customer.dodopayments.com");
  });

  it("is only ever their own", async () => {
    await repo().upsert(row({ userId: "someone-else" })); await land(portal, "/api/billing/portal?customer_id=cus_1");
    expect(asked).toHaveLength(0);
  });

  it("says so when it won't open", async () => {
    await repo().upsert(row({ userId: st.session!.userId })); dodo.answer = () => Response.json({}, { status: 404 });
    expect((await land(portal, "/api/billing/portal")).searchParams.get("billing")).toBe("portal_unavailable");
  });
});

describe("coming back", () => {
  const back = async (to: string, q: string) => (await comeBack(new NextRequest(`https://x.test/api/billing/return/${to}?${q}`), { params: Promise.resolve({ to }) })).headers.get("location")!;
  it("waits for the webhook, and drops their email from the address", async () => {
    expect(await back("app", "subscription_id=sub_1&status=active&email=a%40b.c")).toMatch(/\/app\?subscribed=1$/);
    expect(await back("ugc", "payment_id=pay_1&status=succeeded&email=a%40b.c")).toMatch(/\/studio\/ugc\?subscribed=1$/);
    expect(await back("//evil.example", "status=processing")).toMatch(/\/app\?subscribed=1$/);
  });
  it("says so when the payment failed", async () => { expect(await back("app", "status=failed&email=a%40b.c")).toMatch(/\/account\?billing=payment_failed$/); });
});
