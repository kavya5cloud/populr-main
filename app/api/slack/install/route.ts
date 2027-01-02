import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { safeZone } from "@/lib/chat/when";
import { SCOPES, slackApp } from "@/lib/slack/app";
import { rateLimit } from "@/lib/throttle";

export const runtime = "nodejs";

// GET /api/slack/install?tz= — off to Slack, which asks them whether Populr may be added.

export async function GET(req: NextRequest) {
  const session = await getSession(), home = (path: string) => NextResponse.redirect(new URL(path, req.nextUrl.origin), 303);
  if (!session) return home("/app?signin=1&next=%2Fstudio%2Fintegrations");
  const app = slackApp(), fail = (reason: string) => home(`/studio/integrations?connect=error&reason=${encodeURIComponent(reason)}`);
  if (!app) return fail("Slack isn't switched on here yet.");
  if (!rateLimit(`slack-install:${session.userId}`, 10, 60_000).allowed) return fail("That was a few tries in a row. Wait a minute.");

  const state = randomBytes(24).toString("base64url"), redirect = `${req.nextUrl.origin}/api/slack/callback`, tz = req.nextUrl.searchParams.get("tz") ?? "";
  const res = NextResponse.redirect(`https://slack.com/oauth/v2/authorize?${new URLSearchParams({ client_id: app.id, scope: SCOPES.join(","), redirect_uri: redirect, state })}`, 302);
  res.cookies.set("populr_slack", JSON.stringify({ state, redirect, tz: tz ? safeZone(tz) : "" }), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/slack", maxAge: 600 });
  return res;
}
