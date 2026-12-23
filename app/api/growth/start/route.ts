import { NextRequest, NextResponse } from "next/server";
import { rateLimit, requestKey } from "@/lib/throttle";
import { SOURCE_COOKIE } from "@/lib/growth/attribution";
import { recordGrowth } from "@/lib/growth/store";

export const runtime = "nodejs";

// POST /api/growth/start — someone typed their site on the home page.
//
// Counted as the same step as a free check: "gave us their site, hasn't signed up yet". The
// home page ran the check before it opened the dashboard, so counting it separately would
// show every channel's numbers falling on the day the button changed.
export async function POST(req: NextRequest) {
  const limit = rateLimit(`start:${requestKey(req.headers)}`, 10, 10 * 60_000);
  if (limit.allowed) await recordGrowth("check", req.cookies.get(SOURCE_COOKIE)?.value);
  return new NextResponse(null, { status: 204 });
}
