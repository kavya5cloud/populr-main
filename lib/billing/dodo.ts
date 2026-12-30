import type { SubscriptionStatus } from "./access";
import { dodoConfig, type BillingConfig } from "./config";
import type { Heard } from "./record";

// Talking to Dodo Payments: opening checkout, opening someone's billing page, and reading what
// their webhook sends. Three requests, so plain fetch rather than their whole SDK.
//
// Field names from docs.dodopayments.com, read 29 December 2026.

const HOST = { sandbox: "https://test.dodopayments.com", production: "https://live.dodopayments.com" } as const;

/** What Dodo refused, in its own short code. Never its message, which can repeat what we sent. */
export class DodoError extends Error {
  constructor(readonly status: number, readonly code: string) { super(`dodo ${status} ${code}`); this.name = "DodoError"; }
}

async function call(cfg: BillingConfig, path: string, body?: object): Promise<Record<string, unknown>> {
  const r = await fetch(`${HOST[cfg.server]}${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${cfg.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  const d = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!r.ok || !d) throw new DodoError(r.status, typeof d?.code === "string" ? d.code.slice(0, 60) : "no_code");
  return d;
}

/** A page of theirs we're about to send someone to with a payment to make. Nobody else's will do. */
function theirPage(url: unknown): string {
  try {
    const u = new URL(String(url));
    if (u.protocol === "https:" && (u.hostname === "dodopayments.com" || u.hostname.endsWith(".dodopayments.com"))) return u.toString();
  } catch { /* said below */ }
  throw new DodoError(200, "no_page");
}

/** Bought at Dodo, from the id alone: theirs say what they are, and Polar's don't. */
export const isDodoId = (externalId: string) => /^(sub|pay)_/.test(externalId);

/** The customer behind one of our rows. Not stored: it is one request away and only needed here. */
export async function dodoCustomer(externalId: string): Promise<string> {
  const d = await call(dodoConfig(), `/${externalId.startsWith("pay_") ? "payments" : "subscriptions"}/${encodeURIComponent(externalId)}`);
  const id = (d.customer as { customer_id?: unknown } | undefined)?.customer_id;
  if (typeof id !== "string" || !id) throw new DodoError(200, "no_customer");
  return id;
}

export type DodoOrder = {
  productId: string; userId: string; email?: string | null; plan?: string;
  /** Their customer at Dodo, when they have bought before. */
  customerId?: string | null;
  returnUrl: string; cancelUrl: string;
};

/** Opens a checkout and gives back its address. */
export async function dodoCheckout(o: DodoOrder): Promise<string> {
  const d = await call(dodoConfig(), "/checkouts", {
    product_cart: [{ product_id: o.productId, quantity: 1 }],
    ...(o.customerId ? { customer: { customer_id: o.customerId } } : o.email ? { customer: { email: o.email } } : {}),
    // The only thing that ties the payment to an account. Copied by Dodo onto the subscription.
    metadata: { user_id: o.userId, ...(o.plan ? { plan: o.plan } : {}) },
    return_url: o.returnUrl,
    cancel_url: o.cancelUrl,
    feature_flags: {
      // Dodo otherwise files a purchase under whichever customer has the email typed at checkout.
      // Typing someone else's would then open their invoices from our "Manage billing".
      always_create_new_customer: !o.customerId,
      redirect_immediately: true,
    },
  });
  return theirPage(d.checkout_url);
}

/** Opens the billing page of whoever bought this. */
export async function dodoPortal(externalId: string, returnUrl: string): Promise<string> {
  const customer = await dodoCustomer(externalId);
  const d = await call(dodoConfig(), `/customers/${encodeURIComponent(customer)}/customer-portal/session?return_url=${encodeURIComponent(returnUrl)}`, {});
  return theirPage(d.link);
}

// ---- What the webhook sends ----

type Json = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const time = (v: unknown) => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };

/**
 * Dodo's word for where a subscription is, in ours. Null: it never started, so there is nothing
 * to write down.
 */
export function dodoStatus(s: Json): SubscriptionStatus | null {
  switch (s.status) {
    // Set to stop at the end of what they paid for. Dodo still calls that active.
    case "active": return s.cancel_at_next_billing_date === true ? "canceled" : "active";
    // The card failed. "On hold" is the same news when Dodo's own grace period is off.
    case "past_due": case "on_hold": return "past_due";
    case "pending": case "failed": return null;
    // Cancelled there means over: "cancel now" says so to the customer, and cancelling at the end
    // of the month only gets here once the month is up. Expired, paused and anything new too.
    default: return "revoked";
  }
}

/** A subscription event in the shape record.ts takes, or null when there is nothing to record. */
export function readDodoSubscription(type: string, s: Json): Heard | null {
  const externalId = text(s.subscription_id), status = dodoStatus(s);
  if (!externalId || !status) return null;
  const metadata = (s.metadata ?? {}) as Json;
  return { type, externalId, userId: text(metadata.user_id), status, currentPeriodEnd: time(s.next_billing_date), productId: text(s.product_id), plan: metadata.plan };
}

/** A payment for the video pack, or null for any other payment. */
export function readDodoPack(p: Json, packProductId: string): { id: string; userId: string | null; paidAt: number | null } | null {
  const id = text(p.payment_id), cart = Array.isArray(p.product_cart) ? (p.product_cart as Json[]) : [];
  if (!id || !packProductId || p.status !== "succeeded" || !cart.some((c) => c?.product_id === packProductId)) return null;
  return { id, userId: text(((p.metadata ?? {}) as Json).user_id), paidAt: time(p.created_at) };
}
