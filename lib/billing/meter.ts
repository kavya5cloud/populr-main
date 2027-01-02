import { createHash, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { requestKey } from "@/lib/throttle";
import type { Access } from "./access";
import { accessForUser } from "./gate";
import { billingConfig, tierOf, yearlyOffered } from "./config";
import { AI_ACTIONS, ANON_AI_ACTIONS, ANON_IP_PER_DAY, FREE_AI_ACTIONS, PRICE, PRO_PLAN, VISITOR_FIXES_PER_NETWORK, VISITOR_SAMPLES, VISITOR_SAMPLES_PER_NETWORK } from "./plans";
import { subscriptionRepo } from "./store";
import { packFor, proPlanOffered, ugcPlanFor } from "./ugc";
import { usageRepo } from "./usage-store";

// What each kind of person may spend on AI, asked by every route that spends it.
//
// lib/billing/access.ts says whether an account has full access. This says how much of it: every
// plan has a number of AI actions a month, the free one a small number, and a visitor gets one
// look. Paid plans used to have no number at all, so one account could spend more than it paid.
//
// Three things it never does:
//
//   Refuse someone who hasn't paid while BILLING_ENFORCE is off. It stays off until a real
//   payment has gone through production, because a limit whose Subscribe button is broken is a
//   locked door. Someone on a paid plan got through that door, so their limit always holds. So
//   does the one sample a visitor gets: the door it leads to is a free account, and that opens.
//
//   Fail closed. Same rule as lib/billing/gate.ts: if the database is unreachable we cannot
//   prove anyone is over a limit, and our outage should not be the customer's.
//
//   Touch what is already live. Fixes on a customer's site keep being served when they stop
//   paying: this only decides whether new AI work starts.

const COOKIE = "populr_free";
const MONTH_S = 30 * 86_400;

export const enforcing = () => process.env.BILLING_ENFORCE === "on";

export const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

/** The first moment of next month, when a free allowance starts again. */
export function nextReset(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

const hashed = (value: string) => createHash("sha256").update(`${process.env.AUTH_SECRET ?? ""}:${value}`).digest("hex").slice(0, 32);
const hostOf = (raw: string) => { try { return new URL(raw).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

export type GateOpts = {
  /** Model calls this action makes, when one request makes several. */
  cost?: number;
  /** Not on the free plan at all: images, video, automatic mode. */
  paidOnly?: boolean;
  /** Part of the UGC plan as well as the main one. */
  ugc?: boolean;
  /** The site this action reads, on routes that name one. The free plan covers one site. */
  siteUrl?: string | null;
  /** Something a visitor may have once, to see what an account would give them. */
  sample?: boolean | "fix";
  /** Filled in with what was counted, so it can be given back. */
  counted?: Counted[];
};
export type Counted = { subject: string; period: string; n: number };

export type Refusal = { status: 401 | 402; error: "sign_in_required" | "plan_required" | "free_limit" | "free_one_site" | "plan_limit"; hint: string };

/** What an account is on. The UGC plan is separate, and has its own count. */
export type Tier = "free" | "trial" | "populr" | "pro";

export async function tierFor(userId: string, access: Access): Promise<Tier> {
  if (!access.allowed) return "free";
  if (access.reason === "trial") return "trial";
  const sub = await subscriptionRepo().get(userId).catch(() => null);
  return sub ? tierOf(sub) : "populr";
}

/** A trial is counted as one stretch, or someone starting on the 28th would get two of them. */
const periodOf = (tier: Tier, now: number) => (tier === "trial" ? "trial" : monthOf(now));
/** Limits on people who haven't paid wait for BILLING_ENFORCE. Limits on people who have don't. */
const holds = (tier: Tier) => tier === "populr" || tier === "pro" || enforcing();

const many = (n: number) => n.toLocaleString("en-US");
const dayName = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
/** Yearly is named only while it can be bought. */
const subscribe = () => `Subscribe for $${PRICE.monthly} a month${yearlyOffered() ? ` or $${PRICE.yearly} a year` : ""}.`;

const REFUSE = {
  signIn: (): Refusal => ({ status: 401, error: "sign_in_required", hint: "Create a free account to keep going. Your analysis carries over." }),
  sample: (): Refusal => ({ status: 401, error: "sign_in_required", hint: "That was your free one. Create a free account and Populr writes the rest." }),
  paid: (): Refusal => ({ status: 402, error: "plan_required", hint: `This isn't part of the free plan. ${subscribe()}` }),
  limit: (): Refusal => ({ status: 402, error: "free_limit", hint: `You've used this month's ${FREE_AI_ACTIONS} free AI actions. ${subscribe()}` }),
  trial: (): Refusal => ({ status: 402, error: "free_limit", hint: `You've used the ${AI_ACTIONS.trial} AI actions in your free trial. ${subscribe()}` }),
  plan: (tier: "populr" | "pro" | "ugc", now: number): Refusal => ({
    status: 402, error: "plan_limit",
    hint: `You've used this month's ${many(AI_ACTIONS[tier])} AI actions. They start again on ${dayName(nextReset(now))}.${tier === "populr" && proPlanOffered() ? ` Pro gives you ${many(AI_ACTIONS.pro)}, for $${PRO_PLAN.monthly} a month.` : ""}`,
  }),
  oneSite: (site: string): Refusal => ({ status: 402, error: "free_one_site", hint: `The free plan covers one site, and yours is ${site}. ${subscribe()}` }),
};

/** The site a free account has been working on, or null if it hasn't analyzed one yet. */
async function siteOf(userId: string): Promise<string | null> {
  const sql = db();
  if (!sql) return null;
  const rows = (await sql`
    SELECT host FROM websites WHERE workspace_key = ${`user:${userId}`}
    ORDER BY last_analyzed_at DESC LIMIT 1`) as { host: string }[];
  return rows[0]?.host ? rows[0].host.replace(/^www\./, "").toLowerCase() : null;
}

/** Counts it. False when that was one too many. */
async function counts(subject: string, period: string, limit: number, opts: GateOpts): Promise<boolean> {
  const n = opts.cost ?? 1;
  const used = await usageRepo().add(subject, period, n).catch(() => null);
  if (used === null) return true;   // our database being down is not their problem
  opts.counted?.push({ subject, period, n });
  return used <= limit;
}

/** Counts it against a plan, and says no when that was one too many. */
async function spend(userId: string, tier: Tier | "ugc", opts: GateOpts, now: number): Promise<Refusal | null> {
  const ok = await counts(tier === "ugc" ? `ugc:${userId}` : `user:${userId}`, tier === "ugc" ? monthOf(now) : periodOf(tier, now), AI_ACTIONS[tier], opts);
  if (ok || (tier !== "ugc" && !holds(tier))) return null;
  return tier === "free" ? REFUSE.limit() : tier === "trial" ? REFUSE.trial() : REFUSE.plan(tier, now);
}

/** An account's answer. Counted even where the limit doesn't hold yet, so the numbers are real on the day it does. */
export async function checkAccount(userId: string, opts: GateOpts = {}, now: number = Date.now()): Promise<Refusal | null> {
  const tier = await tierFor(userId, await accessForUser(userId, now));

  let refused = tier === "free" ? null : await spend(userId, tier, opts, now);
  if (tier !== "free" && !refused) return null;

  // They may hold something besides, with actions left on it.
  if (opts.ugc && await ugcPlanFor(userId, now).then((p) => p.allowed, () => true)) {
    refused = await spend(userId, "ugc", opts, now);
    if (!refused) return null;
  }
  const pack = await packFor(userId, now).catch(() => null);
  if (pack?.active && await counts(`pack:${userId}`, pack.orderId, AI_ACTIONS.pack, opts)) return null;
  if (refused) return refused;

  const on = enforcing();

  if (opts.paidOnly) return on ? REFUSE.paid() : null;

  if (on && opts.siteUrl) {
    const site = await siteOf(userId).catch(() => null);
    const asked = hostOf(opts.siteUrl);
    if (site && asked && asked !== site) return REFUSE.oneSite(site);
  }

  return spend(userId, "free", opts, now);
}

/** Who this browser is, for the no-account limit. A random id, tied to nothing else. */
async function browserId(): Promise<string> {
  const jar = await cookies();
  const known = jar.get(COOKIE)?.value;
  if (known && /^[a-f0-9-]{36}$/.test(known)) return known;
  const id = randomUUID();
  jar.set(COOKIE, id, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: MONTH_S });
  return id;
}

/** A visitor's answer: one site analysis, counted per browser and, more loosely, per network. */
export async function checkVisitor(headers: Headers, opts: GateOpts = {}, now: number = Date.now()): Promise<Refusal | null> {
  if (!enforcing()) return null;
  if (opts.paidOnly) return REFUSE.signIn();
  try {
    const repo = usageRepo();
    const cost = opts.cost ?? 1;
    const [browser, network] = await Promise.all([
      browserId().then((id) => repo.add(`anon:${hashed(id)}`, monthOf(now), cost)),
      repo.add(`ip:${hashed(requestKey(headers))}`, dayOf(now), cost),
    ]);
    return browser > ANON_AI_ACTIONS || network > ANON_IP_PER_DAY ? REFUSE.signIn() : null;
  } catch {
    return null;
  }
}

/**
 * A visitor's one sample. A fix to their own site isn't it: most need no AI at all, the free
 * check gives the same ones away, and nobody should spend their only try on a title tag. Those
 * are held to a daily number for each network. For writing, the browser is asked first, so somebody pressing the button again and
 * again uses up their own turn and not the turns of everyone behind the same address.
 */
export async function checkSample(headers: Headers, opts: GateOpts = {}, now: number = Date.now()): Promise<Refusal | null> {
  try {
    if (opts.sample === "fix") return await counts(`fixip:${hashed(requestKey(headers))}`, dayOf(now), VISITOR_FIXES_PER_NETWORK, opts) ? null : REFUSE.sample();
    if (!await counts(`try:${hashed(await browserId())}`, monthOf(now), VISITOR_SAMPLES, opts)) return REFUSE.sample();
    return await counts(`tryip:${hashed(requestKey(headers))}`, dayOf(now), VISITOR_SAMPLES_PER_NETWORK, opts) ? null : REFUSE.sample();
  } catch {
    return null;
  }
}

/**
 * The gate, in the shape an API route needs. Null means carry on.
 *
 * With no database there are no accounts and nothing to count against: the local demo stands.
 */
export async function aiGate(req: { headers: Headers }, opts: GateOpts = {}): Promise<NextResponse | null> {
  if (!db()) return null;
  const session = await getSession();
  const counted: Counted[] = [];
  const refused = session ? await checkAccount(session.userId, { ...opts, counted })
    : opts.sample ? await checkSample(req.headers, { ...opts, counted }) : await checkVisitor(req.headers, opts);
  if (!refused) { charged.set(req, counted); return null; }
  // `hint` is what the dashboard reads and `message` what the studio reads.
  return NextResponse.json({ error: refused.error, hint: refused.hint, message: refused.hint }, { status: refused.status });
}

const charged = new WeakMap<object, Counted[]>();

/**
 * For when nothing came of it. An action that failed on our side isn't one of theirs. One they
 * walked away from still is: it had already been paid for by then.
 */
export async function giveBack(req: { headers: Headers; signal?: AbortSignal }): Promise<void> {
  if (req.signal?.aborted) return;
  const counted = charged.get(req) ?? [];
  charged.delete(req);   // once, however many places notice the failure
  await refund(counted);
}
/** The same for work that didn't start from one of our own pages. */
export async function refund(counted: Counted[]): Promise<void> {
  await Promise.all(counted.splice(0).map((c) => usageRepo().add(c.subject, c.period, -c.n).catch(() => 0)));
}

const accountOf = (workspace: string) => (workspace.startsWith("user:") ? workspace.slice("user:".length) : null);

/** Tools an editor can call that make Populr spend AI. The rest only read or save settings. */
const PAID_TOOLS = new Set(["turn_on"]);
const METERED_TOOLS = new Set(["draft_page_fix"]);

/** The editor connection's answer, as a sentence the assistant can pass on. Null means carry on. */
export async function checkTool(workspace: string, tool: unknown): Promise<string | null> {
  const name = String(tool ?? "");
  if (!PAID_TOOLS.has(name) && !METERED_TOOLS.has(name)) return null;
  const userId = accountOf(workspace);
  if (!userId || !db()) return null;
  const refused = await checkAccount(userId, { paidOnly: PAID_TOOLS.has(name) });
  return refused ? `${refused.hint} Manage your plan at https://www.trypopulr.in/account` : null;
}

/**
 * Whether work nobody just asked for may start for this workspace: automatic fixes, the daily
 * agent pass, scheduled posts. Part of the paid plan, and not for a workspace with no account.
 * Fixes already approved keep being served whatever this says.
 */
export async function backgroundAllowed(workspace: string): Promise<boolean> {
  if (!enforcing() || !db()) return true;
  const userId = accountOf(workspace);
  if (!userId) return false;
  return (await accessForUser(userId)).allowed;
}

export type PlanSnapshot = {
  /** How it's paid for. `plan` says which one. */
  tier: "paid" | "trial" | "free";
  plan: Tier | "pack";
  aiUsed: number;
  aiLimit: number;
  /** True only when refusals are real, so the screen never says no while the gate says yes. */
  exhausted: boolean;
  /** When the count starts again, or for a trial, when it ends. */
  resetsAt: number;
  canSubscribe: boolean;
  canSubscribeYearly: boolean;
  /** Pro is on sale and would be more than they have. */
  canGetPro: boolean;
};

/** Where an account stands, for the screens that show it. They render this and decide nothing. */
export async function planFor(userId: string, access: Access, now: number = Date.now()): Promise<PlanSnapshot> {
  const plan = await tierFor(userId, access);
  const offers = { canSubscribe: billingConfig().configured, canSubscribeYearly: yearlyOffered(), canGetPro: plan !== "pro" && proPlanOffered() };

  // A pack stands in for the free plan until its actions run out, as it does in checkAccount.
  const pack = plan === "free" ? await packFor(userId, now).catch(() => null) : null;
  if (pack?.active) {
    const spent = await usageRepo().get(`pack:${userId}`, pack.orderId).catch(() => 0);
    if (spent < AI_ACTIONS.pack) return { tier: "paid", plan: "pack", aiUsed: spent, aiLimit: AI_ACTIONS.pack, exhausted: false, resetsAt: pack.until, ...offers };
  }

  const limit = AI_ACTIONS[plan];
  const used = await usageRepo().get(`user:${userId}`, periodOf(plan, now)).catch(() => 0);
  return {
    tier: plan === "free" || plan === "trial" ? plan : "paid",
    plan,
    aiUsed: Math.min(used, limit),
    aiLimit: limit,
    exhausted: holds(plan) && used >= limit,
    resetsAt: plan === "trial" && access.until ? access.until : nextReset(now),
    ...offers,
  };
}
