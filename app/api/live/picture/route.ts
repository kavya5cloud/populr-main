import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiGate, giveBack, monthOf } from "@/lib/billing/meter";
import { PICTURES_A_MONTH } from "@/lib/billing/plans";
import { usageRepo } from "@/lib/billing/usage-store";
import { canDraw, drawPicture } from "@/lib/live/ai-picture";
import { aiLimit } from "@/lib/throttle";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/live/picture { title, text, brand } — one picture drawn by AI for a post.
//
// The only part of the live window that costs real money each time, so it takes an account, and
// each account has a number a month.

const no = (status: number, error: string, hint: string) => NextResponse.json({ error, hint }, { status, headers: { "Cache-Control": "no-store" } });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  if (!canDraw()) return no(503, "not_configured", "Drawing pictures isn't switched on yet.");
  const session = await getSession();
  if (!session) return no(401, "sign_in_required", "Create a free account to have a picture drawn.");
  if (!aiLimit(req.headers, session.userId).allowed) return no(429, "rate_limited", "Populr is busy right now. Try again in a minute.");
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const title = str(b?.title, 140), post = str(b?.text, 3_000), brand = str(b?.brand, 80);
  if (!post) return no(422, "bad_request", "There's no post to draw for yet.");

  const denied = await aiGate(req, { paidOnly: true });
  if (denied) return denied;
  const who = `picture:${session.userId}`, month = monthOf(Date.now());
  const back = () => Promise.all([giveBack(req), usageRepo().add(who, month, -1).catch(() => 0)]);
  // Fails closed, unlike the rest: with no count there is no limit on what this can cost.
  const used = await usageRepo().add(who, month, 1).catch(() => null);
  if (used === null) { await giveBack(req); return no(503, "busy", "That didn't work on our side. Try again in a moment."); }
  if (used > PICTURES_A_MONTH) { await back(); return no(402, "plan_limit", `You've had this month's ${PICTURES_A_MONTH} drawn pictures. They start again next month.`); }

  const picture = await drawPicture({ title, post, brand }, req.signal);
  if (!picture) { await back(); return no(502, "failed", "The picture didn't come out. Try again in a minute."); }
  return NextResponse.json({ ok: true, picture }, { headers: { "Cache-Control": "no-store" } });
}
