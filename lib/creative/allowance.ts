import { accessForUser } from "@/lib/billing/gate";
import { tierFor } from "@/lib/billing/meter";
import { PLAN_VIDEOS, PRO_PLAN, TRIAL_VIDEOS, UGC_PLAN } from "@/lib/billing/plans";
import { subscriptionRepo } from "@/lib/billing/store";
import { monthBefore, proPlanOffered, ugcPlanFor, ugcPlanOffered } from "@/lib/billing/ugc";
import type { CreativeJobRepo } from "./jobs";

// How many videos may be made, which is to say how much of our money may be spent.
//
// Text costs a fraction of a cent, so a loose limit on it is only untidy. A video costs real
// money each time (about $0.61 for eight seconds at the rate published in December 2026), and
// there is no refund for one nobody watched. So they come with the plans that pay for them.
//
// So these hold whatever BILLING_ENFORCE says. That switch is about when to start charging
// customers; this is about what we can be charged. And unlike the text limits they fail
// closed: when we can't count what has been spent, the caller doesn't spend.

/** Every workspace together, in a day. The most a bad day can cost. Change it with the env var. */
export const videosPerDay = () => {
  const raw = process.env.VIDEO_DAILY_LIMIT;
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : 100;
};

export type VideoAllowance = {
  limit: number;
  used: number;
  left: number;
  /** Counted from here. */
  since: number;
  /** Said to the person, or null when they may go ahead. */
  refusal: string | null;
  /** Buying the UGC plan would help, and it's on sale. */
  offerPlan: boolean;
};

const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export async function videoAllowance(jobs: CreativeJobRepo, workspaceKey: string, userId: string | null, now: number = Date.now()): Promise<VideoAllowance> {
  const [access, plan, main] = userId
    ? await Promise.all([accessForUser(userId, now), ugcPlanFor(userId, now), subscriptionRepo().get(userId).catch(() => null)])
    : [null, null, null];
  const ugc = !!plan?.videos;
  // Not in the few days after a failed payment: that month may never be paid for.
  const paid = !!access?.allowed && (access.reason === "subscription" || access.reason === "period_remaining");
  const pro = paid && await tierFor(userId!, access!) === "pro";

  const limit = ugc || pro ? (ugc ? UGC_PLAN.videos : 0) + (pro ? PRO_PLAN.videos : 0) : paid ? PLAN_VIDEOS : TRIAL_VIDEOS;
  // The month they paid for, not the calendar's. With both plans, from the earlier start: counting
  // from the later one would hand back videos already made.
  const ends = [ugc ? plan!.until : null, pro ? main?.currentPeriodEnd ?? null : null].filter((t): t is number => t !== null);
  const since = ends.length ? Math.min(...ends.map(monthBefore)) : ugc || pro ? monthBefore(now) : 0;
  const renews = ends.length ? Math.min(...ends) : null;
  const more = renews && renews > now ? ` ${ends.length > 1 ? "Your next ones start" : `You get ${limit} more`} on ${day(renews)}.` : "";

  const [used, today] = await Promise.all([
    jobs.countSince(since, workspaceKey),
    jobs.countSince(now - 86_400_000, null),
  ]);
  const left = Math.max(0, limit - used);
  const offerPlan = !ugc && !plan?.subscription?.status.startsWith("past") && ugcPlanOffered();
  const offers = [ugcPlanOffered() ? "the UGC plan" : "", proPlanOffered() ? "Pro" : ""].filter(Boolean).join(" and ");
  const refusal =
    limit === 0
      ? plan?.subscription?.status === "past_due"
        ? "We couldn't take your last payment for the UGC plan. Update your card to make more videos."
        : `AI videos come with ${offers || "a plan that isn't open yet"}. Videos made from your own photos are free.`
      : left === 0
        ? `You've made this month's ${limit} videos.${more}`
        : today >= videosPerDay()
          ? "Populr has made all the videos it can today. Try again tomorrow."
          : null;
  return { limit, used, left, since, refusal, offerPlan };
}

/**
 * Whether this video, now recorded, is one too many.
 *
 * Two presses landing together can both read "one left" before either is written down. Each is
 * counted again once it has been, so the extra one is dropped before it's paid for.
 */
export async function overLimit(jobs: CreativeJobRepo, workspaceKey: string, a: VideoAllowance): Promise<boolean> {
  return (await jobs.countSince(a.since, workspaceKey)) > a.limit;
}
