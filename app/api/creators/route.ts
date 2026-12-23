import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { creatorRepo } from "@/lib/creators/store";
import { isStage, profileLink } from "@/lib/creators/types";
import { youtubeConfigured } from "@/lib/creators/youtube";
import { workspaceKey } from "@/lib/intel";
import { rateLimit, requestKey } from "@/lib/throttle";

export const runtime = "nodejs";

// A business's own list of creators, and the ones who joined Populr to be found.

const limited = async (req: NextRequest) => {
  const session = await getSession();
  const l = rateLimit(`creators:${requestKey(req.headers, session?.userId)}`, 60, 60_000);
  return l.allowed ? null : NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(l.retryAfter) } });
};

export async function GET(req: NextRequest) {
  const stop = await limited(req);
  if (stop) return stop;
  const ws = await workspaceKey(req.nextUrl.searchParams.get("wsid"));
  if (!ws) return NextResponse.json({ error: "no_key" }, { status: 400 });
  try {
    const [saved, joined] = await Promise.all([creatorRepo().saved(ws), creatorRepo().approved()]);
    return NextResponse.json({ ok: true, saved, joined, youtube: youtubeConfigured() });
  } catch {
    return NextResponse.json({ error: "state_unavailable" }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const stop = await limited(req);
  if (stop) return stop;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const ws = await workspaceKey(typeof body.wsid === "string" ? body.wsid : null);
  if (!ws) return NextResponse.json({ error: "no_key" }, { status: 400 });
  const repo = creatorRepo();
  try {
    if (body.op === "save") {
      const link = profileLink(body.url);
      if (!link) return NextResponse.json({ error: "bad_link", hint: "Paste the link to an Instagram or YouTube profile, not a single post or video." }, { status: 422 });
      const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
      await repo.save(ws, { name: name || link.handle, link });
    } else if (body.op === "stage" && isStage(body.stage)) {
      if (!await repo.setStage(ws, String(body.id ?? ""), body.stage)) return NextResponse.json({ error: "not_found" }, { status: 404 });
    } else if (body.op === "remove") {
      await repo.remove(ws, String(body.id ?? ""));
    } else return NextResponse.json({ error: "bad_request" }, { status: 400 });
    return NextResponse.json({ ok: true, saved: await repo.saved(ws) });
  } catch {
    return NextResponse.json({ error: "save_failed" }, { status: 503 });
  }
}
