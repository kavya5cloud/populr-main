import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { workspaceToRead } from "@/lib/workspace-access";
import { socialEngine } from "@/lib/social/shared";

export const runtime = "nodejs";

// Publish history for a tenant.
export async function GET(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), session ? 60 : 20, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  const tenant = await workspaceToRead(req.nextUrl.searchParams.get("wsid"));
  return NextResponse.json({ ok: true, history: await socialEngine().listHistory(tenant) });
}
