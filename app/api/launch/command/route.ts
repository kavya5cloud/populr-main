import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { workspaceKey } from "@/lib/intel";
import { noWorkspace } from "@/lib/workspace-access";
import { socialEngine } from "@/lib/social/shared";
import { marketPlatform } from "@/lib/market/shared";
import { COMMAND_EXAMPLES, PLATFORM_NAMES, parseCommand, type ParsedCommand } from "@/lib/launch/command";
import { DEFAULT_LAUNCH, resolvePlan, workspaceStateRepo } from "@/lib/launch/shared";
import { applyItemAction, campaignProgress, statusOf, workspaceSummary, type ItemAction, type WorkspaceState } from "@/lib/launch/workspace";
import type { LaunchPlan } from "@/lib/launch/types";
import { ASSET_KIND_META } from "@/lib/creative/taxonomy";
import { SOURCE_SPECS } from "@/lib/market/sources";
import type { MarketSourceId } from "@/lib/market/types";
import { aiGate } from "@/lib/billing/meter";

export const runtime = "nodejs";

// Launch Workspace command bar, and the offers in chat. Parsing is deterministic
// (lib/launch/command).
//
// Except for research, all this can do is change the label on items in the launch plan. It
// writes, schedules and posts nothing. It used to answer "Queued 23 items for scheduling" and
// "Started generation for 5 assets" for that same change of label, so people waited for posts
// that were never coming. Each answer now says what changed, and what didn't happen.
//
// `preview: true` parses without executing, so the UI can show what a command will do.

type Outcome = { done: string; details: string[] };

const items = (n: number, kind = "") => `${n} ${kind ? `${kind} ` : ""}item${n === 1 ? "" : "s"}`;
const listed = (names: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(names);

/** Apply one label, and say which items it really changed. */
function relabel(state: WorkspaceState, keys: string[], action: ItemAction): { state: WorkspaceState; changed: string[] } {
  const changed: string[] = [];
  for (const k of keys) {
    const next = applyItemAction(state, k, action);
    if (statusOf(next, k) === statusOf(state, k)) continue;
    state = next; changed.push(k);
  }
  return { state, changed };
}

async function startAll(plan: LaunchPlan, state: WorkspaceState, tenant: string): Promise<{ state: WorkspaceState; changed: number; outcome: Outcome }> {
  const open = plan.publishingSchedule.filter((s) => statusOf(state, s.assetKey) !== "done").map((s) => s.assetKey);
  const r = relabel(state, open, "start"), n = r.changed.length;
  const accounts = (await socialEngine().listAccounts(tenant)).filter((a) => a.status === "connected");
  return {
    state: r.state, changed: n,
    outcome: {
      done: n
        ? `I marked ${items(n)} in the launch plan as in progress. Nothing was scheduled or posted.`
        : `Nothing changed, and nothing was scheduled or posted. ${open.length ? "Every unfinished item in the launch plan was already in progress." : "Every item in the launch plan is marked done."}`,
      details: [accounts.length
        ? `To post something, write it in Publishing and choose a time. Connected: ${listed([...new Set(accounts.map((a) => PLATFORM_NAMES[a.platform]))])}.`
        : "To post something, connect an account in Settings, then write the post in Publishing and choose a time."],
    },
  };
}

/** Pausing the plan doesn't stop the queue, and someone who says "stop" needs to hear that. */
async function stillGoingOut(tenant: string): Promise<string> {
  const jobs = await socialEngine().listJobs(tenant).catch(() => null);
  const n = jobs?.filter((j) => j.state === "scheduled" || j.state === "queued").length;
  return n
    ? `This only changes the plan. ${n} post${n === 1 ? " is" : "s are"} still waiting to go out. Cancel ${n === 1 ? "it" : "them"} in Publishing.`
    : "This only changes the plan. It doesn't cancel scheduled posts or turn off automatic posting.";
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), session ? 30 : 10, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }

  const text = String(body.text || "").trim();
  if (!text) return NextResponse.json({ error: "missing_text", examples: COMMAND_EXAMPLES }, { status: 422 });
  if (text.length > 400) return NextResponse.json({ error: "text_too_long" }, { status: 422 });

  const parsed: ParsedCommand = parseCommand(text);
  if (body.preview) return NextResponse.json({ ok: true, parsed, executed: false });

  const tenant = await workspaceKey((body.wsid as string) ?? null);
  if (!tenant) return noWorkspace();   // before aiGate, so a refusal isn't counted as an AI action

  const denied = await aiGate(req);
  if (denied) return denied;
  if (parsed.intent === "unknown") return NextResponse.json({ ok: true, parsed, executed: false, examples: COMMAND_EXAMPLES });

  const plan = await resolvePlan(tenant, (body.launchId as string) ?? null);
  const repo = workspaceStateRepo();
  let state = await repo.get(tenant, plan.launchId);
  let outcome: Outcome;
  let changed = 0, searched = false;

  switch (parsed.intent) {
    case "schedule_all":
    case "publish_now": {
      const r = await startAll(plan, state, tenant);
      state = r.state; outcome = r.outcome; changed = r.changed;
      break;
    }
    case "pause_all": {
      const r = relabel(state, Object.keys(state.items).filter((k) => statusOf(state, k) === "in_progress"), "pause");
      state = r.state; changed = r.changed.length;
      outcome = {
        done: changed ? `I marked ${items(changed)} in the launch plan as paused.` : "Nothing changed. No item in the launch plan was in progress.",
        details: [await stillGoingOut(tenant)],
      };
      break;
    }
    case "generate_assets": {
      const n = parsed.params.quantity ?? 5;
      const platform = parsed.params.platform, name = platform ? PLATFORM_NAMES[platform] : "";
      // Plan channels are generic ("linkedin", "instagram"); platform ids are provider-
      // specific ("instagram_business"). Match on the shared root, not the id.
      const root = platform?.split("_")[0];
      const slots = plan.publishingSchedule
        .filter((s) => (root ? s.channel.toLowerCase().includes(root) : true) && statusOf(state, s.assetKey) === "todo")
        .slice(0, n);
      const r = relabel(state, slots.map((s) => s.assetKey), "start");
      state = r.state; changed = r.changed.length;
      outcome = {
        done: changed
          ? `Nothing was written. I marked ${items(changed, name)} in the launch plan as in progress.`
          : `Nothing was written and nothing changed. The launch plan has no ${name ? `${name} ` : ""}items left to start.`,
        details: [
          ...slots.map((s) => `${ASSET_KIND_META[s.kind].label}, day ${s.dayOffset} of the plan`),
          "To get a finished draft, open Today and choose an idea.",
        ],
      };
      break;
    }
    case "research_market": {
      const brief = await marketPlatform().research.run({
        tenant, terms: [plan.mission], competitors: [], industry: "saas",
        audience: plan.campaigns[0]?.brief?.audience ?? "founders",
      });
      // No competitors are passed, so that source had nothing to open and isn't claimed.
      const named = (ids: MarketSourceId[]) => listed(ids.filter((id) => id !== "competitor_web").map((id) => SOURCE_SPECS[id].label));
      const answered = named(brief.sources.answered), failed = named(brief.sources.failed);
      searched = Boolean(answered);
      outcome = answered ? {
        done: brief.headline,
        details: [
          `I searched ${answered} for "${plan.mission}".${failed ? ` ${failed} didn't answer.` : ""}`,
          ...brief.opportunities.slice(0, 3).map((o) => `${o.title}. ${o.recommendedAction}`),
        ],
      } : { done: `The search didn't work just now, so there is nothing to report.${failed ? ` ${failed} didn't answer.` : ""}`, details: ["Try again in a few minutes."] };
      break;
    }
    case "launch_product":
      outcome = {
        done: `Nothing was launched and nothing changed. The launch plan runs ${plan.timelineDays} days, over ${plan.summary.weekCount} week${plan.summary.weekCount === 1 ? "" : "s"}.`,
        details: ["I can't change its length from here."],
      };
      break;
    case "create_campaign":
      outcome = {
        done: "Nothing was saved. I can't add a campaign to the launch plan from here.",
        details: parsed.params.subject ? [`Your idea was "${parsed.params.subject}". Keep a note of it.`] : [],
      };
      break;
    default:
      outcome = { done: "Nothing changed.", details: [] };
  }

  // Said every time it's true: someone reading "the launch plan" takes it for their own.
  if (plan.mission === DEFAULT_LAUNCH.mission) outcome.details.push(`This is our example plan, "${plan.mission}", not one made for your business.`);

  if (changed) await repo.save(state);
  return NextResponse.json({
    ok: true, executed: changed > 0 || searched, parsed, outcome,
    items: state.items,
    progress: campaignProgress(plan, state),
    summary: workspaceSummary(plan, state),
  });
}
