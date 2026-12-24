import { seedanceConfigured } from "@/lib/creative/providers/seedance";
import { accessFor, type Subscription } from "./access";
import { billingConfig } from "./polar";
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
