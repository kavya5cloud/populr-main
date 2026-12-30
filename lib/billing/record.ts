import type { SubscriptionStatus } from "./access";
import { tierOf, type BillingConfig } from "./config";
import { syncOwnKeyDiscount } from "./own-key";
import { subscriptionRepo } from "./store";
import { isUgcPlanKey, ugcPlanKey } from "./ugc";

// Writing down what a payment provider just told us about a subscription.
//
// Only a webhook route may call this, after checking the signature: it is what grants paid
// access. Each route translates its provider's words into these few, and every rule about what
// they mean is here once, so the two shops can't come to treat the same customer differently.

export type Heard = {
  type: string;
  externalId: string;
  /** Our user id, attached at checkout. Never worked out from an email: two accounts can share one. */
  userId: string | null;
  status: SubscriptionStatus;
  currentPeriodEnd: number | null;
  productId: string | null;
  /** What checkout wrote down, for a product we don't recognise. */
  plan: unknown;
};

/**
 * Which of the two subscriptions this is.
 *
 * The product decides, because a customer can switch products inside one subscription from the
 * provider's own portal. Only for a product we don't recognise (an env var not set yet) do we go
 * by what we knew before, then by what checkout wrote down. Getting this wrong would hand the
 * whole product to someone who bought videos.
 */
function isUgcPlan(h: Heard, shop: BillingConfig, knownKey: string | null): boolean {
  const product = h.productId || "";
  if (product && product === shop.ugcProductId) return true;
  if (product && [shop.productId, shop.yearlyProductId, shop.proProductId].includes(product)) return false;
  return knownKey ? isUgcPlanKey(knownKey) : h.plan === "ugc";
}

export async function recordSubscription(h: Heard, shop: BillingConfig): Promise<void> {
  const { type, externalId, status } = h;
  const repo = subscriptionRepo();
  // Renewals and cancellations may not resend the checkout metadata, so fall back to the
  // subscription we already know.
  const known = await repo.byExternalId(externalId).catch(() => null);
  const userId = h.userId ?? known?.userId.replace(/^ugc:/, "") ?? null;

  if (!userId) {
    // Loud: it means checkout stopped attaching the customer id, and every payment from now
    // on is unattributable. Not an error response — retrying will not add the field.
    console.error(JSON.stringify({ event: `${shop.provider}_webhook_no_user`, type, externalId, hint: "checkout must attach our user id — see app/api/billing/checkout/route.ts" }));
    return;
  }

  const key = isUgcPlan(h, shop, known?.userId ?? null) ? ugcPlanKey(userId) : userId;

  // Switched from one plan to the other: the old one is over, or they'd have both for the
  // price of one.
  if (known && known.userId !== key) {
    await repo.upsert({ ...known, status: "revoked", externalId: `${externalId}:moved`, updatedAt: Date.now() });
  }

  // Someone who came back has an old subscription and a new one. Late news about the old one
  // must not switch off the one they are paying for.
  const current = await repo.get(key);
  if (status !== "active" && current?.status === "active" && current.externalId !== externalId && !current.externalId.startsWith("comp_")) {
    console.info(JSON.stringify({ event: `${shop.provider}_webhook_old_subscription`, type, userId, status }));
    return;
  }

  // The days of grace after a failed payment run from the first we heard of it, by our clock.
  // A provider says it again on every retry, and each one must not start the days over.
  const stillFailing = status === "past_due" && current?.status === "past_due" && current.externalId === externalId;
  await repo.upsert({
    userId: key, externalId, status,
    currentPeriodEnd: h.currentPeriodEnd,
    productId: h.productId,
    updatedAt: stillFailing ? current.updatedAt : Date.now(),
  });

  console.info(JSON.stringify({ event: `${shop.provider}_webhook`, type, userId, plan: isUgcPlanKey(key) ? "ugc" : tierOf({ productId: h.productId, externalId }), status }));

  // Every event is a chance to put right a discount that no longer matches their AI key.
  if (!isUgcPlanKey(key)) await syncOwnKeyDiscount(userId);
}
