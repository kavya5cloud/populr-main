import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { workspaceKey } from "@/lib/intel";
import { socialEngine } from "@/lib/social/shared";
import { readContent, readPlatform } from "@/lib/social/api-helpers";
import type { SocialPlatform } from "@/lib/social/types";

export const runtime = "nodejs";

// Draft read / update / delete, by the workspace that wrote it. To anyone else it isn't there.
const asking = (req: NextRequest, wsid?: unknown) => workspaceKey(typeof wsid === "string" ? wsid : req.nextUrl.searchParams.get("wsid"));

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const tenant = await asking(req);
  const draft = tenant ? await socialEngine().getDraft(tenant, id) : null;
  return draft ? NextResponse.json({ ok: true, draft }) : NextResponse.json({ error: "not_found" }, { status: 404 });
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), session ? 40 : 12, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  const { id } = await ctx.params;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  const patch: Record<string, unknown> = {};
  if (typeof body.title === "string") patch.title = body.title;
  if (Array.isArray(body.platforms)) patch.platforms = body.platforms.map(readPlatform).filter(Boolean) as SocialPlatform[];
  if (body.content) patch.content = readContent(body.content);
  const tenant = await asking(req, body.wsid);
  const draft = tenant ? await socialEngine().updateDraft(tenant, id, patch) : null;
  return draft ? NextResponse.json({ ok: true, draft }) : NextResponse.json({ error: "not_found" }, { status: 404 });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const tenant = await asking(req);
  const gone = !!tenant && await socialEngine().deleteDraft(tenant, id);
  return gone ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "not_found" }, { status: 404 });
}
