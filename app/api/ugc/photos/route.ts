import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { isSafePublicUrl, rateLimit, requestKey } from "@/lib/throttle";
import { sitePhotos } from "@/lib/ugc/site-photos";

export const runtime = "nodejs";

// The photos on one public page, for the person whose page it is. It takes a page and never an
// image address, so it can't be used to fetch whatever someone likes through our server.
export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(`photos:${requestKey(req.headers, session?.userId)}`, 8, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  const { site } = (await req.json().catch(() => ({}))) as { site?: unknown };
  if (typeof site !== "string" || site.length > 300 || !isSafePublicUrl(site)) return NextResponse.json({ error: "invalid_site" }, { status: 400 });
  // No photos is an answer, not a fault: the studio has its own to fall back on.
  const photos = await sitePhotos(site).catch(() => []);
  return NextResponse.json({ ok: true, photos }, { headers: { "Cache-Control": "private, max-age=3600" } });
}
