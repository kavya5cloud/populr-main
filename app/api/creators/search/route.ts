import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { searchYouTube } from "@/lib/creators/youtube";
import { rateLimit } from "@/lib/throttle";

export const runtime = "nodejs";

// GET /api/creators/search?q= — creators on YouTube who already film this.
//
// Signed in only. Google gives everyone on Populr 100 of these a day between them, and one
// script without an account could use them up before breakfast.
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "sign_in_required", hint: "Create a free account to search YouTube from here. The searches below work without one." }, { status: 401 });
  const limit = rateLimit(`creator-search:${session.userId}`, 10, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited", hint: "That's a lot of searches for one hour. The ones below still work." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  const r = await searchYouTube(req.nextUrl.searchParams.get("q") ?? "");
  if (r.ok) return NextResponse.json(r);
  const hint = r.reason === "busy" ? "Populr has used today's YouTube searches. The searches below still work." : "YouTube didn't answer. The searches below still work.";
  return NextResponse.json({ error: r.reason, hint }, { status: 503 });
}
