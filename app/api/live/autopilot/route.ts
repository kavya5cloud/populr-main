import { NextRequest, NextResponse } from "next/server";
import { pausePlan, startPlan } from "@/lib/assistant/start";
import { assistantStore } from "@/lib/assistant/shared";
import { getSession } from "@/lib/auth";
import { setState } from "@/lib/automation/engine";
import { automationRepo } from "@/lib/automation/shared";
import { requirePlan } from "@/lib/billing/gate";
import { siteFrom } from "@/lib/check/checks";
import { workspaceKey } from "@/lib/intel";
import { POSTS_ITSELF, postsItself, type App } from "@/lib/live/types";
import { loadPicture } from "@/lib/social/pictures";
import { liveAdapterPlatforms } from "@/lib/social/registry";
import { TOO_LATE_MS } from "@/lib/social/scheduler";
import { socialEngine } from "@/lib/social/shared";
import { isSafePublicUrl, rateLimit, requestKey } from "@/lib/throttle";
import { noWorkspace, workspaceToRead } from "@/lib/workspace-access";

export const runtime = "nodejs";

// The one button on the wall.
//
// GET  — whether posts go out by themselves, as whom, when the next one is, and which ones are
//        waiting because the website doesn't back up something in them.
// POST — { op: "on", url, brand?, posted? }   start posting every day from this website
//        { op: "off" }                        stop
//        { op: "approve", id, text? }         let a waiting one go, with the words as they are now
//        { op: "skip", id }                   drop a waiting one
//
// Posting today's pieces is /api/live/post, one call each, so a picture that fails for one app
// never stops another.

const no = (status: number, error: string, hint: string) => NextResponse.json({ ok: false, error, hint }, { status, headers: { "Cache-Control": "no-store" } });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Accounts a post can really go to: the app is switched on here, and the account is connected. */
async function canPost(tenant: string) {
  const live = new Set<string>(liveAdapterPlatforms());
  const all = await socialEngine().listAccounts(tenant).catch(() => []);
  return POSTS_ITSELF.flatMap((app) => { const a = live.has(app) ? all.find((x) => x.platform === app && x.status === "connected") : undefined; return a ? [{ id: a.id, platform: app, handle: a.handle }] : []; });
}

/** Written, and waiting for a yes, from the plan that is running now. */
async function waiting(tenant: string, now: number) {
  const repo = automationRepo(), [autos, queue] = await Promise.all([repo.listAutomations(tenant), repo.listQueue(tenant, 500, now - TOO_LATE_MS)]);
  const on = new Set(autos.filter((a) => a.active).map((a) => a.id)), mine = queue.filter((q) => on.has(q.automationId));
  return { repo, held: mine.filter((q) => q.state === "waiting_approval" && q.written), next: mine.find((q) => q.state === "upcoming" && q.at > now) ?? null };
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), session ? 60 : 20, 60_000);
  if (!limit.allowed) return no(429, "rate_limited", "Wait a minute and try again.");
  const live = liveAdapterPlatforms().filter((p) => postsItself(p as App));
  if (!session) return NextResponse.json({ ok: true, signedIn: false, live, accounts: [], plan: null, held: [] }, { headers: { "Cache-Control": "no-store" } });

  const tenant = await workspaceToRead(req.nextUrl.searchParams.get("wsid")), now = Date.now();
  try {
    const [saved, accounts, { held, next }] = await Promise.all([assistantStore().get(tenant), canPost(tenant), waiting(tenant, now)]);
    return NextResponse.json({
      ok: true, signedIn: true, live, accounts,
      plan: saved ? { on: !saved.paused, cadence: saved.cadence, platforms: saved.platforms, reviewsAll: saved.control === "review_all", website: saved.website ?? null, nextAt: next?.at ?? null } : null,
      held: await Promise.all(held.slice(0, 4).map(async (q) => {
        const asset = q.written!.assets[0], pic = asset ? await loadPicture(tenant, asset).catch(() => null) : null;
        return { id: q.id, platform: q.platform, at: q.at, why: q.note, text: q.written!.text, picture: pic ? `data:${pic.mime};base64,${Buffer.from(pic.bytes).toString("base64")}` : null };
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch { return no(503, "unavailable", "That didn't load. Try again in a moment."); }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return no(401, "sign_in_required", "Create a free account first, so Populr knows whose posts these are.");
  const limit = rateLimit(requestKey(req.headers, session.userId), 20, 60_000);
  if (!limit.allowed) return no(429, "rate_limited", "Wait a minute and try again.");
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null, op = str(b?.op, 12);
  const tenant = await workspaceKey(typeof b?.wsid === "string" ? b.wsid : null);
  if (!tenant) return noWorkspace();
  const now = Date.now(), stores = { store: assistantStore(), repo: automationRepo() };

  // Stopping is never refused, whatever has happened to the plan they pay for.
  if (op === "off") { await pausePlan(stores, tenant, true, now); return NextResponse.json({ ok: true }); }

  if (op === "skip" || op === "approve") {
    if (op === "approve") { const denied = await requirePlan(session.userId); if (denied) return denied; }
    const { repo, held } = await waiting(tenant, now), slot = held.find((q) => q.id === str(b?.id, 200));
    if (!slot) return no(404, "not_found", "That post isn't waiting any more.");
    const words = op === "approve" && typeof b?.text === "string" ? b.text.trim().slice(0, 3_000) : slot.written!.text;
    if (!words) return no(422, "empty_post", "Write something first. An empty post can't be sent.");
    const moved = setState([{ ...slot, written: { ...slot.written!, text: words } }], slot.id, op === "approve" ? "upcoming" : "skipped", op === "approve" ? "You said yes to this one." : "You skipped this one.");
    await repo.saveQueue(moved.queue);
    return NextResponse.json({ ok: true });
  }

  if (op !== "on") return no(422, "bad_request", "on | off | approve | skip");
  const denied = await requirePlan(session.userId);
  if (denied) return denied;
  const url = siteFrom(str(b?.url, 300))?.url;
  if (!url || !isSafePublicUrl(url)) return no(400, "unsafe_url", "Enter a website address, like example.com.");
  const accounts = await canPost(tenant);
  if (!accounts.length) return no(409, "no_account", "Connect LinkedIn first. Then Populr can post there every day.");

  const posted = Array.isArray(b?.posted) ? POSTS_ITSELF.filter((p) => (b.posted as unknown[]).includes(p)) : [], had = await stores.store.get(tenant);
  const { queue } = await startPlan(stores, tenant, { cadence: "daily", platforms: accounts.map((a) => a.platform), control: "handle_routine", goal: had?.goal ?? "customers" }, { now, website: url, brand: str(b?.brand, 80) || undefined, postedToday: posted });
  if (!queue) return no(422, "setup_failed", "That didn't start. Try again in a moment.");
  return NextResponse.json({ ok: true, nextAt: queue.find((q) => q.state === "upcoming" && q.at > now)?.at ?? null });
}
