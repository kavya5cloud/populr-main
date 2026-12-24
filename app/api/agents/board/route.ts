import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiLimit, isSafePublicUrl } from "@/lib/throttle";
import { aiGate, giveBack } from "@/lib/billing/meter";
import { makeBoard } from "@/lib/work/board";
import { SiteUnreadable } from "@/lib/work/site";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/agents/board { url, avoid?, about?, profile? } — what's worth doing today for this site.
//
// The measured half always comes back. The written half can be missing when the AI is busy, and
// the answer says so: an empty space is honest, a stock suggestion isn't.

const NO_STORE = { "Cache-Control": "no-store" };
/** Someone is looking at a loading screen. Past this they get what was measured. */
const IDEAS_WITHIN_MS = 28_000;

export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = aiLimit(req.headers, session?.userId);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited", hint: "Populr is busy right now. Try again in a minute." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfter) } });

  const body = (await req.json().catch(() => null)) as { url?: unknown; avoid?: unknown; about?: unknown; profile?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.slice(0, 500) : "";
  if (!url || !isSafePublicUrl(url)) return NextResponse.json({ error: "unsafe_url", hint: "Enter a public website address, like example.com." }, { status: 400, headers: NO_STORE });

  const denied = await aiGate(req, { siteUrl: url });
  if (denied) return denied;

  try {
    const avoid = Array.isArray(body?.avoid) ? body.avoid.filter((a): a is string => typeof a === "string").map((a) => a.slice(0, 120)).slice(0, 20) : [];
    const made = await makeBoard(url, {
      avoid, profile: body?.profile === true, about: typeof body?.about === "string" ? body.about.slice(0, 300) : undefined,
      // The same site on the same day gives the same ideas; tomorrow it gives new ones.
      salt: new Date().toISOString().slice(0, 10), signal: AbortSignal.any([req.signal, AbortSignal.timeout(IDEAS_WITHIN_MS)]),
    });
    if (made.board.ideasMissing) await giveBack(req);
    return NextResponse.json({ ok: true, ...made }, { headers: NO_STORE });
  } catch (e) {
    await giveBack(req);
    if (e instanceof SiteUnreadable) return NextResponse.json({ error: "page_unreadable", hint: "We couldn't open that page. Check the address, or tell us in a line what you do and we'll start from that." }, { status: 422, headers: NO_STORE });
    return NextResponse.json({ error: "failed", hint: "That didn't work on our side. Try again in a moment." }, { status: 502, headers: NO_STORE });
  }
}
