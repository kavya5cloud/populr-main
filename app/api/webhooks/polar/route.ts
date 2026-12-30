import { Webhooks } from "@polar-sh/nextjs";
import { normalizeStatus } from "@/lib/billing/access";
import { polarConfig } from "@/lib/billing/config";
import { recordSubscription } from "@/lib/billing/record";
import { recordPack } from "@/lib/billing/ugc";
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
 * Pass on whatever Polar just told us.
 *
 * One handler for every subscription event. They differ in name and in the status they
 * carry, not in what we do with them, and what they mean is in lib/billing/record.ts.
 */
async function record(type: string, data: SubscriptionLike): Promise<void> {
  const externalId = typeof data.id === "string" ? data.id : "";
  if (!externalId) return;
  await recordSubscription({
    type, externalId,
    userId: userIdOf(data),
    // Ended is ended. When Polar gives up on a card it says "canceled" with the unpaid month's end
    // date still ahead, which read as "paid through then" and gave that month away.
    status: data.endedAt ? "revoked" : normalizeStatus(String(data.status ?? "")),
    currentPeriodEnd: periodEnd(data.currentPeriodEnd),
    productId: typeof data.productId === "string" ? data.productId : null,
    plan: data.metadata?.plan,
  }, polarConfig());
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
  const pack = polarConfig().packProductId;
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
  webhookSecret: polarConfig().webhookSecret,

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
