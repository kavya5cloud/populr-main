import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { workspaceKey } from "@/lib/intel";
import { url as siteUrl } from "@/lib/seo";
import { snippetTag, type AutopilotConfig } from "./autopilot";

// What the dashboard's autopilot routes share: whose workspace a request is for, and the
// shape every answer takes, so /api/seo/autopilot and /turn-on can't drift apart.

export const SNIPPET_ORIGIN = siteUrl("/").replace(/\/$/, "");

/**
 * The workspace a request acts for, or the response that refuses it. Reads get their own,
 * looser limit: the dashboard re-reads settings while it waits for the snippet, and that
 * mustn't use up the budget for saving, drafting (a model call) or approving.
 */
export async function autopilotWorkspace(req: NextRequest, wsid: string | null, write = true): Promise<{ error: NextResponse } | { w: string }> {
  const session = await getSession();
  const who = requestKey(req.headers, session?.userId);
  const limit = write
    ? rateLimit(`autopilot:${who}`, session ? 40 : 15, 60_000)
    : rateLimit(`autopilot:r:${who}`, session ? 120 : 60, 60_000);
  if (!limit.allowed) return { error: NextResponse.json({ error: "rate_limited" }, { status: 429 }) };
  const w = await workspaceKey(wsid);
  return w ? { w } : { error: NextResponse.json({ error: "no_key" }, { status: 400 }) };
}

/** The config as the dashboard reads it, with the tag to paste. */
export function autopilotView(c: AutopilotConfig | null) {
  if (!c) return { ok: true as const, configured: false as const };
  return { ok: true as const, configured: true as const, ...c, tag: snippetTag(c.siteKey, SNIPPET_ORIGIN) };
}
