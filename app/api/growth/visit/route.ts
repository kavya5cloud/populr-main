import { NextRequest, NextResponse } from "next/server";
import { rateLimit, requestKey } from "@/lib/throttle";
import { SOURCE_COOKIE } from "@/lib/growth/attribution";
import { recordGrowth } from "@/lib/growth/store";

export const runtime = "nodejs";

// POST /api/growth/visit — a browser's first page here, sent once, when its channel is noted.
//
// Without it a post that brought two hundred people who all left looked the same as a post that
// brought nobody.

const ROBOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|facebookexternalhit/i;

export async function POST(req: NextRequest) {
  const cookie = req.cookies.get(SOURCE_COOKIE)?.value;
  const person = cookie && !ROBOT.test(req.headers.get("user-agent") ?? "bot");
  if (person && rateLimit(`visit:${requestKey(req.headers)}`, 40, 10 * 60_000).allowed) await recordGrowth("visit", cookie);
  return new NextResponse(null, { status: 204 });
}
