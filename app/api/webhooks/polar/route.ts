import { Webhooks } from "@polar-sh/nextjs";
import { normalizeStatus } from "@/lib/billing/access";
import { syncOwnKeyDiscount } from "@/lib/billing/own-key";
import { billingConfig, tierOf } from "@/lib/billing/polar";
import { subscriptionRepo } from "@/lib/billing/store";
import { isUgcPlanKey, recordPack, ugcPlanKey } from "@/lib/billing/ugc";
import { isHandled, ORDER_EVENTS } from "@/lib/billing/webhook";

export const runtime = "nodejs";

// Polar tells us who is paying.
//
// Signature verification is the adapter's now. That is a real improvement rather than a
// convenience: the hand-rolled version implemented Standard Webhooks from the spec and
// carried a warning that it had never been checked against a live event. A signature check
// that is subtly wrong fails in the worst direction — it either rejects every real payment,
// or accepts forged ones. This one is maintained by the people who sign the events.
//
// What remains ours is what the events mean. Two rules that have not changed:
//
//   Only this route grants access. The checkout route returning a URL means somebody clicked
//   a button, which is not the same as somebody paying.
//
//   The user comes from the id we attached at checkout, never from the customer email. Two
//   accounts can share an address, and an email in a payload proves nothing.

type SubscriptionLike = {
  id?: string;
  status?: string;
  currentPeriodEnd?: Date | string | null;
  /** Set once it is truly over, unlike currentPeriodEnd, which can be weeks away. */
  endedAt?: Date | string | null;
  productId?: string | null;
  metadata?: Record<string, unknown>;
  customer?: { externalId?: string | null } | null;
};

/** Our user id, from the two places checkout put it. */
function userIdOf(sub: SubscriptionLike): string | null {
  const external = sub.customer?.externalId;
  if (typeof external === "string" && external) return external;
  const meta = sub.metadata?.user_id;
  return typeof meta === "string" && meta ? meta : null;
}

function periodEnd(raw: SubscriptionLike["currentPeriodEnd"]): number | null {
  if (!raw) return null;
  const t = raw instanceof Date ? raw.getTime() : new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * Which of the two subscriptions this is.
 *
 * The product decides, because a customer can switch products inside one subscription from
 * Polar's own portal. Only for a product we don't recognise (an env var not set yet) do we go
 * by what we knew before, then by what checkout wrote down. Getting this wrong would hand the
 * whole product to someone who bought videos.
 */
function isUgcPlan(data: SubscriptionLike, knownKey: string | null): boolean {
  const c = billingConfig();
  const product = data.productId || "";
  if (product && product === c.ugcProductId) return true;
  if (product && (product === c.productId || product === c.yearlyProductId || product === c.proProductId)) return false;
  return knownKey ? isUgcPlanKey(knownKey) : data.metadata?.plan === "ugc";
}

/**
 * Record whatever Polar just told us.
 *
 * One handler for every subscription event. They differ in name and in the status they
 * carry, not in what we do with them — write down the current state and let
 * lib/billing/access.ts decide what it means. Branching per event type here would put the
 * access rules in two places.
 */
async function record(type: string, data: SubscriptionLike): Promise<void> {
  const externalId = typeof data.id === "string" ? data.id : "";
  if (!externalId) return;

  const repo = subscriptionRepo();
  // Renewals and cancellations may not resend the checkout metadata, so fall back to the
  // subscription we already know.
  const known = await repo.byExternalId(externalId).catch(() => null);
  const userId = userIdOf(data) ?? known?.userId.replace(/^ugc:/, "") ?? null;

  if (!userId) {
    // Loud: it means checkout stopped attaching the customer id, and every payment from now
    // on is unattributable. Not an error response — retrying will not add the field.
    console.error(JSON.stringify({
      event: "polar_webhook_no_user", type, externalId,
      hint: "checkout must set customerExternalId — see app/api/billing/checkout/route.ts",
    }));
    return;
  }

  // Ended is ended. When Polar gives up on a card it says "canceled" with the unpaid month's end
  // date still ahead, which read as "paid through then" and gave that month away.
  const status = data.endedAt ? "revoked" : normalizeStatus(String(data.status ?? ""));
  const key = isUgcPlan(data, known?.userId ?? null) ? ugcPlanKey(userId) : userId;

  // Switched from one plan to the other: the old one is over, or they'd have both for the
  // price of one.
  if (known && known.userId !== key) {
    await repo.upsert({ ...known, status: "revoked", externalId: `${externalId}:moved`, updatedAt: Date.now() });
  }

  // Someone who came back has an old subscription and a new one. Late news about the old one
  // must not switch off the one they are paying for.
  const current = await repo.get(key);
  if (status !== "active" && current?.status === "active" && current.externalId !== externalId && !current.externalId.startsWith("comp_")) {
    console.info(JSON.stringify({ event: "polar_webhook_old_subscription", type, userId, status }));
    return;
  }

  await repo.upsert({
    userId: key,
    externalId,
    status,
    currentPeriodEnd: periodEnd(data.currentPeriodEnd),
    productId: typeof data.productId === "string" ? data.productId : null,
    // Our clock, not theirs. The grace period after a failed payment is measured from when
    // we learned, and a provider timestamp we cannot verify should not extend it.
    updatedAt: Date.now(),
  });

  console.info(JSON.stringify({ event: "polar_webhook", type, userId, plan: isUgcPlanKey(key) ? "ugc" : tierOf({ productId: data.productId ?? null, externalId }), status }));

  // Every event is a chance to put right a discount that no longer matches their AI key.
  if (!isUgcPlanKey(key)) await syncOwnKeyDiscount(userId);
}

type OrderLike = {
  id?: string;
  status?: string;
  createdAt?: Date | string | null;
  productId?: string | null;
  metadata?: Record<string, unknown>;
  customer?: { externalId?: string | null } | null;
};

/** A video pack was paid for, or its money given back. Every other order is a subscription's. */
async function recordOrder(type: string, order: OrderLike): Promise<void> {
  const pack = billingConfig().packProductId;
  if (!order.id || !pack || order.productId !== pack) return;
  // Part of the money back is a kindness, not the end of the pack.
  const refunded = type === "order.refunded";
  if (refunded && order.status !== "refunded") return;
  const userId = userIdOf(order);
  if (!userId) {
    console.error(JSON.stringify({ event: "polar_order_no_user", type, externalId: order.id, hint: "checkout must set customerExternalId" }));
    return;
  }
  const saved = await recordPack({ id: order.id, userId, productId: pack, paidAt: periodEnd(order.createdAt) ?? Date.now(), refunded });
  console.info(JSON.stringify({ event: "polar_order", type, userId, plan: "pack", saved }));
}

export const POST = Webhooks({
  // Empty in the adapter means every event is rejected, which is the correct posture for an
  // endpoint that grants paid access when it is not yet configured.
  webhookSecret: billingConfig().webhookSecret,

  // One catch-all instead of six named handlers.
  //
  // The named handlers covered six of the ten types HANDLED_EVENTS then listed, and the
  // adapter exposes no hook for the rest — there is no onSubscriptionPastDue. So a list
  // called HANDLED_EVENTS named four events that nothing handled, and the mismatch was
  // invisible: both files read correctly on their own.
  //
  // (Three of those four turned out to be unparseable by the SDK entirely and have since
  // been dropped from the list. See the note on HANDLED_EVENTS.)
  //
  // The expensive one was past_due. A failed renewal left the stored status on "active"
  // forever, and accessFor() grants access on "active" without consulting the period end —
  // so a customer whose card stopped working kept everything, indefinitely, and the grace
  // period in accessFor() was unreachable code.
  //
  // onPayload receives every event, so the routing decision moves to isHandled() and
  // HANDLED_EVENTS becomes what its name claims: the one place that says which events
  // matter. Adding a type there now actually handles it.
  onPayload: async (payload) => {
    if ((ORDER_EVENTS as readonly string[]).includes(payload.type)) return recordOrder(payload.type, (payload as { data: unknown }).data as OrderLike);
    if (!isHandled(payload.type)) return;
    await record(payload.type, (payload as { data: unknown }).data as SubscriptionLike);
  },
});
