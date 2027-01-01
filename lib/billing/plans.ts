// What Populr sells, in one place.
//
// Every price, limit and trial length on the site reads from here, so the pricing section,
// the structured data, the billing panel and the gate cannot quietly disagree. Pure, and safe
// to import from a client component.

export const PRICE = { monthly: 15, yearly: 150, currency: "USD" } as const;

/** Two months free, stated as a sum rather than typed in. */
export const YEARLY_MONTHS_FREE = Math.round((PRICE.monthly * 12 - PRICE.yearly) / PRICE.monthly);

/** Everything in the main plan, more of it, and the videos. */
export const PRO_PLAN = { monthly: 49, videos: 20, currency: "USD" } as const;

/** UGC on its own: scripts, creators and AI videos, without the rest of Populr. */
export const UGC_PLAN = { monthly: 20, videos: 18, currency: "USD" } as const;

/**
 * A first look at the videos: paid once, over in two weeks, never renews. One per account, and
 * each video costs more than on the UGC plan, so that stays the better deal for anyone who stays.
 */
export const VIDEO_PACK = { price: 8, videos: 5, days: 14, currency: "USD" } as const;

/**
 * AI actions a month. One is one request to the AI: a post, an article, an answer, a day's ideas.
 *
 * Every plan has a number, the paid ones included. Without one, a single account left running
 * could spend more than it pays, and the more people subscribed the likelier that became.
 */
export const AI_ACTIONS = {
  /** What an account keeps once its trial is over and nobody is paying. */
  free: 25,
  /** The whole trial, however many days are left of it. */
  trial: 150,
  populr: 500,
  /** Writing scripts on the UGC plan. */
  ugc: 300,
  pro: 2_000,
  /** The whole two weeks of a video pack, on anything. */
  pack: 150,
} as const;
export const FREE_AI_ACTIONS = AI_ACTIONS.free;

/** Pictures an account may have drawn by AI in a month. About $1 of them at 3.4 cents each. */
export const PICTURES_A_MONTH = 30;

/** AI videos with the main plan, or before paying. None: see COSTS. */
export const PLAN_VIDEOS = 0;
export const TRIAL_VIDEOS = 0;

/**
 * What each thing costs us, in dollars. tests/profit.test.ts fails if a plan used to its very
 * last video and action wouldn't leave enough over, so change a price or a limit and run that.
 *
 *   aiAction  Measured on real jobs, 24 Dec 2026: $0.0005 to $0.0025 on the model we ask first.
 *             Doubled, because the one behind it costs ten times as much and catches the overflow.
 *   video     $0.076 a second at 720p on BytePlus, for the eight seconds of a clip.
 *   payment   Polar's free plan: 5% and 50 cents, and 1.5% more for a card from outside the US,
 *             which most of ours are.
 *
 * Why nobody gets a free AI video: at one each, a thousand sign-ups cost $600 before anyone has
 * paid. The videos made from someone's own photos cost nothing and stay free.
 */
export const COSTS = { aiAction: 0.005, video: 0.61, paymentShare: 0.065, paymentFixed: 0.5 } as const;

/** What's left of a month's payment when every action and video in it is used. */
export function leftOver(plan: { monthly: number; videos?: number; actions: number }): number {
  return plan.monthly - (plan.monthly * COSTS.paymentShare + COSTS.paymentFixed) - (plan.videos ?? 0) * COSTS.video - plan.actions * COSTS.aiAction;
}

/**
 * Percent off Populr and Pro for an account whose own OpenAI or Claude key does the writing.
 * The same number has to be on the discount in Polar (see lib/billing/own-key.ts).
 */
export const OWN_KEY_OFF = 20;
/** 12 as "12", 39.2 as "39.20". */
export const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
export const withOwnKey = (price: number) => Math.round(price * (100 - OWN_KEY_OFF)) / 100;

export const TRIAL_DAYS = 14;

/**
 * Accounts that signed up on the promise of a free month keep it, and so does anyone who
 * arrives through a referral link, which says "your first month is free" in as many words.
 */
export const LONG_TRIAL_DAYS = 30;
export const TRIAL_CUTOVER = Date.UTC(2026, 10, 4);

export function trialDaysFor(createdAt: number, referred: boolean): number {
  return referred || createdAt < TRIAL_CUTOVER ? LONG_TRIAL_DAYS : TRIAL_DAYS;
}

/**
 * The report at /ai-report. Not a plan and not sold through checkout: we agree it by email, make
 * it with scripts/ai-report.ts and send an invoice.
 */
export const AI_REPORT = { price: 500 } as const;

/**
 * What a visitor gets with no account at all: enough for one site analysis, which is three to
 * five model calls and one retry. The sign-in screen appears after that anyway; this is what
 * stops someone skipping it by calling the API.
 */
export const ANON_AI_ACTIONS = 8;

/**
 * The same limit by network, per day, for someone who clears their cookies. Set well above
 * the per-browser limit because Indian mobile networks put many people behind one address.
 */
export const ANON_IP_PER_DAY = 40;

/**
 * What a visitor may have written before making an account. One: enough to see that the writing
 * is good, and the moment there is something worth keeping.
 */
export const VISITOR_SAMPLES = 1;
/** The same, per network per day. Roomy, for the reason above. */
export const VISITOR_SAMPLES_PER_NETWORK = 30;
/** Fixes for a visitor's own site, for everyone behind one address, a day. */
export const VISITOR_FIXES_PER_NETWORK = 60;
