import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiGate } from "@/lib/billing/meter";
import { UGC_PLAN, VIDEO_PACK } from "@/lib/billing/plans";
import { packFor, ugcPlanFor } from "@/lib/billing/ugc";
import { overLimit, videoAllowance } from "@/lib/creative/allowance";
import { idempotencyKeyFor } from "@/lib/creative/jobs";
import { submit } from "@/lib/creative/lifecycle";
import { seedanceConfigured } from "@/lib/creative/providers/seedance";
import { creativeContext, creativeJobs } from "@/lib/creative/shared";
import { storageConfigured } from "@/lib/creative/storage";
import { workspaceKey } from "@/lib/intel";
import { rateLimit, requestKey } from "@/lib/throttle";
import { editVersion } from "@/lib/ugc/engine";
import { ugcRepo } from "@/lib/ugc/shared";
import { planClip } from "@/lib/ugc/video";

export const runtime = "nodejs";

// An AI-made clip of one UGC script.
//
// GET  says whether that's possible here and how many are left, so the screen never offers a
//      button that can only refuse.
// POST starts one. The rest of its life (poll, download, check, store) is the Creative
//      Engine's, and its status is read from /api/creative/<id>.

const switchedOn = () => seedanceConfigured() && (storageConfigured() || process.env.NODE_ENV !== "production");

export async function GET(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), 60, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

  if (!switchedOn()) return NextResponse.json({ ok: true, on: false });
  if (!session) return NextResponse.json({ ok: true, on: true, signedIn: false });
  const [a, plan, pack] = await Promise.all([
    videoAllowance(creativeJobs(), `user:${session.userId}`, session.userId).catch(() => null),
    ugcPlanFor(session.userId).catch(() => null),
    packFor(session.userId).catch(() => null),
  ]);
  return NextResponse.json({
    ok: true, on: true, signedIn: true, subscribed: Boolean(plan?.videos || pack?.active),
    left: a?.left ?? 0, limit: a?.limit ?? 0,
    refusal: a ? a.refusal : "We couldn't check how many videos you have left. Try again in a moment.",
    offer: a?.offerPlan ? { price: UGC_PLAN.monthly, videos: UGC_PLAN.videos } : null,
    pack: a?.offerPack ? { price: VIDEO_PACK.price, videos: VIDEO_PACK.videos } : null,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  // An account, always. This is the one button here that spends money on every press.
  if (!session) return NextResponse.json({ error: "sign_in_required", hint: "Create a free account to make a video." }, { status: 401 });
  const limit = rateLimit(`video:${session.userId}`, 6, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

  const denied = await aiGate(req, { paidOnly: true, ugc: true });
  if (denied) return denied;
  if (!switchedOn()) return NextResponse.json({ error: "generation_unavailable", hint: "AI video isn't switched on yet." }, { status: 503 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const tenant = await workspaceKey(null);
  if (!tenant) return NextResponse.json({ error: "no_key" }, { status: 400 });
  const pkg = await ugcRepo().get(tenant, String(body.id ?? ""));
  const version = pkg?.versions.find((v) => v.id === body.versionId);
  if (!pkg || !version) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const plan = planClip(pkg.brief, version);
  const jobs = creativeJobs();
  // The same press sent twice carries the same nonce and finds the first video. "Make another"
  // sends a new one.
  const nonce = typeof body.nonce === "string" && body.nonce ? body.nonce.slice(0, 64) : "default";
  const idempotencyKey = idempotencyKeyFor(tenant, plan.specHash, nonce);

  // Fails closed, unlike the text limits: when we can't count what's been spent, we don't spend.
  let allowance;
  try { allowance = await videoAllowance(jobs, tenant, session.userId); }
  catch { return NextResponse.json({ error: "video_limit", hint: "We couldn't check how many videos you have left. Try again in a moment." }, { status: 503 }); }
  if (allowance.refusal) return NextResponse.json({ error: "video_limit", hint: allowance.refusal }, { status: 429 });

  const { job, created } = await jobs.create({
    workspaceKey: tenant, idempotencyKey, provider: "seedance-video",
    brief: { assetKind: "ugc_video", ugcId: pkg.id, versionId: version.id, durationSec: plan.spec.durationSec, aspectRatio: plan.spec.aspectRatio },
    storyboard: { shots: plan.shots },
    costEstimate: plan.costEstimate,
  });
  if (created && await overLimit(jobs, tenant, allowance).catch(() => true)) {
    await jobs.update(job.id, { status: "cancelled", error: "over_limit" });
    return NextResponse.json({ error: "video_limit", hint: "That's one more video than you have left." }, { status: 429 });
  }
  const current = created ? await submit(creativeContext(), job, plan.spec) : job;

  // The version remembers its clip, so it's still there after a reload.
  const updated = editVersion(pkg, version.id, { videoJobId: current.id });
  await ugcRepo().save(updated).catch(() => undefined);
  console.info(JSON.stringify({ event: "ugc_video", jobId: current.id, status: current.status, created }));
  return NextResponse.json({ ok: true, id: current.id, status: current.status, package: updated, left: Math.max(0, allowance.left - (created ? 1 : 0)) });
}
