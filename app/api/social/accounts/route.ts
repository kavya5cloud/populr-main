import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { workspaceToRead } from "@/lib/workspace-access";
import { socialEngine } from "@/lib/social/shared";
import { openTo } from "@/lib/social/app-credentials";
import { createAdapterRegistry } from "@/lib/social/registry";

export const runtime = "nodejs";

// Connected accounts for a tenant, plus the platforms available to connect.
export async function GET(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), session ? 60 : 20, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

  const tenant = await workspaceToRead(req.nextUrl.searchParams.get("wsid"));
  const accounts = await socialEngine().listAccounts(tenant);

  // `live` is the difference between a post that reaches LinkedIn and one that is recorded
  // as published and goes nowhere. The UI has to be able to say which it is, so it ships
  // with the constraints rather than being inferred somewhere else.
  const platforms = createAdapterRegistry().list().map((a) => ({
    ...a.constraints(),
    live: openTo(a.platform, session?.email),
  }));

  return NextResponse.json({ ok: true, accounts, platforms, liveMode: platforms.some((p) => p.live) });
}
