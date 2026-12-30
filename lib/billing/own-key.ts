import { Polar } from "@polar-sh/sdk";
import { ownKey } from "@/lib/own-key/store";
import { isOver } from "./access";
import { billingConfig } from "./config";
import { subscriptionRepo } from "./store";

// Less to pay for accounts that bring their own OpenAI or Claude key.
//
// The discount itself is made in Polar, once, and named by POLAR_DISCOUNT_ID_OWN_KEY. Without
// that setting the key still works and no discount is mentioned anywhere. How much it is lives in
// lib/billing/plans.ts (OWN_KEY_OFF) and has to match what was made in Polar.

// Not offered at Dodo yet: changing the discount on a running subscription there has to be tried
// in their test mode first, and until then nothing on the site may promise it.
export function ownKeyDiscountId(): string {
  const c = billingConfig();
  return c.configured && c.provider === "polar" ? process.env.POLAR_DISCOUNT_ID_OWN_KEY || "" : "";
}
export const ownKeyDiscountOffered = () => Boolean(ownKeyDiscountId());

/** Whether this account has a key that works, which is what the discount is for. */
export async function hasWorkingKey(userId: string): Promise<boolean> {
  const key = await ownKey(userId).catch(() => null);
  return Boolean(key && !key.problem);
}

/**
 * Makes the subscription's discount agree with the key. Polar applies it from the next payment,
 * either way, so nobody is charged or refunded in the middle of a month.
 *
 * Safe to call any number of times, and never throws: the webhook calls it on every
 * subscription event, which is what repairs a change that was missed.
 */
export async function syncOwnKeyDiscount(userId: string): Promise<"on" | "off" | "unchanged" | "none" | "failed"> {
  const ours = ownKeyDiscountId();
  if (!ours) return "none";
  try {
    const sub = await subscriptionRepo().get(userId);
    // The main plan or Pro, paid for and running. Videos cost us the same whoever writes the scripts.
    if (!sub || isOver(sub) || sub.status !== "active" || sub.externalId.startsWith("comp_")) return "none";
    const cfg = billingConfig();
    const polar = new Polar({ accessToken: cfg.token, server: cfg.server });
    const [want, now] = await Promise.all([hasWorkingKey(userId), polar.subscriptions.get({ id: sub.externalId })]);
    // Someone who came with another offer keeps it.
    if (now.discountId && now.discountId !== ours) return "unchanged";
    if (want === (now.discountId === ours)) return "unchanged";
    await polar.subscriptions.update({ id: sub.externalId, subscriptionUpdate: { discountId: want ? ours : null } });
    console.info(JSON.stringify({ event: "own_key_discount", userId, on: want }));
    return want ? "on" : "off";
  } catch (e) {
    console.error(JSON.stringify({ event: "own_key_discount_failed", userId, name: (e as Error)?.name }));
    return "failed";
  }
}
