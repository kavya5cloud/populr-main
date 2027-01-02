import { NextRequest, NextResponse } from "next/server";
import { standAside } from "@/lib/assistant/start";
import { getSession } from "@/lib/auth";
import { automationRepo } from "@/lib/automation/shared";
import { requirePlan } from "@/lib/billing/gate";
import { workspaceKey } from "@/lib/intel";
import { logId } from "@/lib/log-id";
import { appOf } from "@/lib/live/types";
import { keepPicture, readPicture } from "@/lib/social/pictures";
import { socialEngine } from "@/lib/social/shared";
import type { Asset, PublishRequest } from "@/lib/social/types";
import { rateLimit, requestKey } from "@/lib/throttle";
import { noWorkspace } from "@/lib/workspace-access";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/live/post { accountId, text, picture?, alt?, ai?, at?, idempotencyKey, wsid } — what
// Approve does: the words on the screen and the picture on the screen, to the account they
// connected. With `at`, at that time. Nothing else on the wall or in the chat can post.

/** How far ahead a post can be set. */
const FURTHEST_MS = 92 * 86_400_000;
const no = (status: number, error: string, hint: string) => NextResponse.json({ ok: false, error, hint }, { status });

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return no(401, "sign_in_required", "Sign in first, then press Approve again.");
  const limit = rateLimit(requestKey(req.headers, session.userId), 30, 60_000);
  if (!limit.allowed) return no(429, "rate_limited", "That was a lot of posts in a minute. Wait a little and try again.");
  const denied = await requirePlan(session.userId);
  if (denied) return denied;

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const accountId = typeof b?.accountId === "string" ? b.accountId : "", text = typeof b?.text === "string" ? b.text.trim() : "";
  if (!accountId) return no(422, "missing_fields", "Connect an account first.");
  if (!text) return no(422, "empty_post", "Write something first. An empty post can't be sent.");
  const tenant = await workspaceKey(typeof b?.wsid === "string" ? b.wsid : null);
  if (!tenant) return noWorkspace();

  // Where it goes is the account's own platform, never what the page says it is.
  const account = (await socialEngine().listAccounts(tenant)).find((a) => a.id === accountId), platform = account?.platform;
  if (!account || !platform || !appOf(platform)) return no(404, "no_account", "That account isn't connected any more. Connect it again, then press Approve.");
  if (!b?.picture && platform === "instagram_business") return no(422, "needs_picture", "Instagram needs a picture with every post. Choose one, then press Approve.");

  // Later, if they said when. Checked here so a slip of a year doesn't sit in the queue.
  const at = typeof b?.at === "number" && Number.isFinite(b.at) ? Math.round(b.at) : null, now = Date.now();
  if (at !== null && (at < now + 60_000 || at > now + FURTHEST_MS)) return no(422, "bad_time", "Choose a time between a few minutes from now and three months ahead.");

  let assets: Asset[] = [];
  if (b?.picture) {
    const picture = readPicture(b.picture);
    // Never posted without it. They approved a post with a picture.
    if (!picture) return no(422, "bad_picture", "That picture can't be used. Choose another one, or post without a picture.");
    try { assets = [await keepPicture(tenant, picture, typeof b.alt === "string" ? b.alt.trim().slice(0, 300) : "", b.ai === true)]; }
    catch (e) {
      console.warn(JSON.stringify({ event: "live_picture_not_kept", workspace: logId(tenant), error: String(e).slice(0, 120) }));
      return no(503, "picture_not_saved", "The picture didn't save, so nothing was posted. Try again in a minute.");
    }
  }
  const post: PublishRequest = {
    tenant, accountId, platform, assets, content: { text, assetIds: assets.map((a) => a.id) },
    idempotencyKey: typeof b?.idempotencyKey === "string" ? b.idempotencyKey.slice(0, 100) : undefined,
  };
  if (at !== null) {
    const job = await socialEngine().schedule(post, at, typeof b?.timezone === "string" ? b.timezone.slice(0, 60) : "UTC");
    return NextResponse.json({ ok: true, state: job.state, at, permalink: null, hint: null });
  }
  const job = await socialEngine().publishNow(post);
  // The post is out (or on its way) whatever happens here, so a miss is logged, never shown as a failed post.
  if (["published", "queued", "scheduled", "publishing"].includes(job.state)) await standAside(automationRepo(), tenant, platform, Date.now()).catch((e) => console.warn(JSON.stringify({ event: "live_post_slot_kept", workspace: logId(tenant), error: String(e).slice(0, 120) })));
  return NextResponse.json({ ok: job.state === "published", state: job.state, permalink: job.result?.permalink ?? null, hint: job.error ?? null });
}
