import { seedanceConfigured } from "@/lib/creative/providers/seedance";
import { accessFor, type Subscription } from "./access";
import { VIDEO_PACK } from "./plans";
import { billingConfig } from "./config";
import { subscriptionRepo } from "./store";

// The UGC plan: scripts, creators and AI videos, without the rest of Populr.
//
// Its own subscription, not a tier of the main one, because a video costs us real money each
// time and nothing else here does. One person can hold either or both, so it gets its own row
// in the same table, under "ugc:<user>". Every rule about what a status means stays in
// access.ts.

const PREFIX = "ugc:";
export const ugcPlanKey = (userId: string) => `${PREFIX}${userId}`;
export const isUgcPlanKey = (key: string) => key.startsWith(PREFIX);

export type UgcPlan = {
  /** May use UGC. Includes the few days' grace after a payment fails. */
  allowed: boolean;
  /** May start videos: this month is paid for. Not in grace, where it may never be. */
  videos: boolean;
  /** The paid month the videos are counted in. */
  since: number;
  until: number | null;
  subscription: Subscription | null;
};

/** The same moment one month earlier: 31 March gives 28 February, never 3 March. */
export function monthBefore(at: number): number {
  const d = new Date(at);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.getTime();
}

export async function ugcPlanFor(userId: string, now: number = Date.now()): Promise<UgcPlan> {
  const subscription = await subscriptionRepo().get(ugcPlanKey(userId));
  const access = accessFor({ trialEndsAt: null, subscription }, now);
  const end = subscription?.currentPeriodEnd ?? null;
  return {
    allowed: access.allowed,
    videos: access.reason === "subscription" || access.reason === "period_remaining",
    // Counted from the day they paid, not the 1st: someone who joins on the 28th would
    // otherwise get two months of videos in a week.
    since: monthBefore(end ?? now),
    until: end,
    subscription,
  };
}

/** Whether it can be bought. Needs somewhere to pay and something that makes the videos. */
export function ugcPlanOffered(): boolean {
  const c = billingConfig();
  return c.configured && Boolean(c.ugcProductId) && seedanceConfigured();
}

/** Pro is sold on the same terms: its videos have to be possible before anyone pays for them. */
export function proPlanOffered(): boolean {
  const c = billingConfig();
  return c.configured && Boolean(c.proProductId) && seedanceConfigured();
}

// The video pack: five videos to try, paid once. It is kept in the same table as a subscription
// that has been cancelled and is paid up to a date, because that is exactly what it is to the
// rules in access.ts: good until then, and never renewing.

export const packKey = (userId: string) => `pack:${userId}`;

export type Pack = { active: boolean; since: number; until: number; orderId: string };

/** Someone's pack, or null when they have never had one. */
export async function packFor(userId: string, now: number = Date.now()): Promise<Pack | null> {
  const row = await subscriptionRepo().get(packKey(userId));
  if (!row) return null;
  const until = row.currentPeriodEnd ?? 0;
  return { active: accessFor({ trialEndsAt: null, subscription: row }, now).allowed, since: until - PACK_MS, until, orderId: row.externalId };
}

const PACK_MS = VIDEO_PACK.days * 86_400_000;

export type PackOrder = { id: string; userId: string; productId: string | null; paidAt: number; refunded: boolean };

/** Writes down a paid or refunded pack. Safe to be told the same thing twice. */
export async function recordPack(o: PackOrder): Promise<boolean> {
  const repo = subscriptionRepo(), key = packKey(o.userId);
  const known = await repo.get(key);
  if (o.refunded) {
    if (known?.externalId !== o.id) return false;
  } else {
    // Late or repeated news must not bring back a refunded pack, or cut a newer one short.
    if (known?.externalId === o.id && known.status === "revoked") return false;
    if (known?.currentPeriodEnd && known.externalId !== o.id && known.currentPeriodEnd > o.paidAt + PACK_MS) return false;
  }
  // From when they paid, not from when we heard, so hearing twice doesn't stretch it.
  await repo.upsert({ userId: key, externalId: o.id, status: o.refunded ? "revoked" : "canceled", currentPeriodEnd: o.refunded ? known!.currentPeriodEnd : o.paidAt + PACK_MS, productId: o.productId, updatedAt: Date.now() });
  return true;
}

/** Whether it can be bought, on the same terms as the plans with videos in them. */
export function packOffered(): boolean {
  const c = billingConfig();
  return c.configured && Boolean(c.packProductId) && seedanceConfigured();
}
