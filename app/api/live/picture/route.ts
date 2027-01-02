import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiGate, giveBack } from "@/lib/billing/meter";
import { drawnBack, drawOne } from "@/lib/billing/pictures";
import { PICTURES_A_MONTH } from "@/lib/billing/plans";
import { canDraw, drawPicture } from "@/lib/live/ai-picture";
import { wordsCard } from "@/lib/live/card";
import { aiLimit, rateLimit, requestKey } from "@/lib/throttle";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/live/picture { title, text, brand, show?, square? } — one picture drawn by AI for a
// post, or from what the owner asked to see in it.
// POST /api/live/picture { line, brand, domain?, square? }       — those words, set on a picture.
//
// Drawing is the only part of this that costs real money each time, so it takes an account, and
// each account has a number a month. Setting words on a picture costs nothing and anyone may.

const no = (status: number, error: string, hint: string) => NextResponse.json({ error, hint }, { status, headers: { "Cache-Control": "no-store" } });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  const session = await getSession(), b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const brand = str(b?.brand, 80), line = str(b?.line, 140).replace(/\s+/g, " "), square = b?.square === true;
  if (line) {
    if (!rateLimit(`card:${requestKey(req.headers, session?.userId)}`, 12, 60_000).allowed) return no(429, "rate_limited", "Wait a minute and try again.");
    const image = await wordsCard(line, { brand: brand || "Your business", domain: str(b?.domain, 80), look: null, square }).catch(() => null);
    return image ? NextResponse.json({ ok: true, picture: { kind: "words", image, alt: `${line} ${brand}`.trim().slice(0, 120) } }, { headers: { "Cache-Control": "no-store" } }) : no(502, "failed", "The picture didn't come out. Try again in a minute.");
  }

  if (!canDraw()) return no(503, "not_configured", "Drawing pictures isn't switched on yet.");
  if (!session) return no(401, "sign_in_required", "Create a free account to have a picture drawn.");
  if (!aiLimit(req.headers, session.userId).allowed) return no(429, "rate_limited", "Populr is busy right now. Try again in a minute.");
  const title = str(b?.title, 140), post = str(b?.text, 3_000), show = str(b?.show, 300);
  if (!post && !show) return no(422, "bad_request", "There's no post to draw for yet.");

  const denied = await aiGate(req, { paidOnly: true });
  if (denied) return denied;
  const may = await drawOne(session.userId);
  if (may !== "ok") { await giveBack(req); return may === "busy" ? no(503, "busy", "That didn't work on our side. Try again in a moment.") : no(402, "plan_limit", `You've had this month's ${PICTURES_A_MONTH} drawn pictures. They start again next month.`); }

  const picture = await drawPicture({ title: title || show, post, brand, show, square }, req.signal);
  if (!picture) { await Promise.all([giveBack(req), drawnBack(session.userId)]); return no(502, "failed", "The picture didn't come out. Try again in a minute."); }
  return NextResponse.json({ ok: true, picture }, { headers: { "Cache-Control": "no-store" } });
}
