import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { NOBODY, workspaceToRead } from "@/lib/workspace-access";
import { assembleBrief } from "@/lib/brief/assemble";
import { deterministicSummary, writeSummary } from "@/lib/brief/summary";
import { backgroundAllowed } from "@/lib/billing/meter";
import { isFresh, readCache, writeCache, invalidate } from "@/lib/brief/cache";

export const runtime = "nodejs";

// The Daily Brief.
//
// Assembly is cheap enough to always run — it is reads against engines that are already
// warm — and it produces the fingerprint the cache is keyed on. The expensive part is the
// model call for the summary, so that is what the cache actually saves: if the world has
// not changed, yesterday's sentence is still true and is reused.
export async function GET(req: NextRequest) {
  const session = await getSession();
  const limit = rateLimit(requestKey(req.headers, session?.userId), session ? 60 : 20, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

  const tenant = await workspaceToRead(req.nextUrl.searchParams.get("wsid"));
  const now = Date.now();
  const force = req.nextUrl.searchParams.get("refresh") === "1";
  if (force) invalidate(tenant);

  try {
    const brief = await assembleBrief({
      tenant, now,
      company: req.nextUrl.searchParams.get("company") ?? undefined,
    });

    // Not cached, and no model call: the cache is one entry per workspace, and a summary
    // carries the company name that visitor asked with.
    if (tenant === NOBODY) {
      return NextResponse.json({ ok: true, cached: false, brief: { ...brief, summary: deterministicSummary(brief), summarySource: "deterministic" } });
    }

    const hit = readCache(tenant, now);
    if (!force && isFresh(hit, brief.signature, now)) {
      // Same world, same words — but the sections are the ones just assembled, so nothing
      // shown is older than this request.
      return NextResponse.json({
        ok: true, cached: true,
        brief: { ...brief, summary: hit!.brief.summary, summarySource: hit!.brief.summarySource },
      });
    }

    // The summary is a model call nobody pressed a button for, so it's part of the paid plan.
    // Everyone else gets the same facts in the plain version.
    const { summary, source } = (await backgroundAllowed(tenant).catch(() => true))
      ? await writeSummary(brief)
      : { summary: deterministicSummary(brief), source: "deterministic" as const };
    const full = { ...brief, summary, summarySource: source };
    writeCache(tenant, full, now);
    return NextResponse.json({ ok: true, cached: false, brief: full });
  } catch (e) {
    return NextResponse.json({ error: "brief_failed", detail: String(e).slice(0, 150) }, { status: 503 });
  }
}
