import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { creatorRepo } from "@/lib/creators/store";
import { readJoin } from "@/lib/creators/types";
import { rateLimit, requestKey } from "@/lib/throttle";

export const runtime = "nodejs";

// POST /api/creator-join — someone who films asks to be listed. Nobody sees it until a person
// has looked at it (/admin/creators).
export async function POST(req: NextRequest) {
  const limit = rateLimit(`creator-join:${requestKey(req.headers)}`, 5, 10 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  // A field people can't see. Whatever fills it in gets a yes and nothing happens.
  if (typeof body.company_url === "string" && body.company_url) return NextResponse.json({ ok: true });
  const input = readJoin(body);
  if (!input.ok) return NextResponse.json({ error: "invalid", hint: input.hint }, { status: 422 });
  // Not into memory that disappears: a "you're in" we'd forget is worse than a "not now".
  if (!db() && process.env.NODE_ENV === "production") return NextResponse.json({ error: "no_database" }, { status: 503 });
  try {
    await creatorRepo().join(input.value);
    // The same answer whether or not we already knew the address.
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(JSON.stringify({ event: "creator_join_failed", detail: String(e).slice(0, 160) }));
    return NextResponse.json({ error: "save_failed" }, { status: 503 });
  }
}
