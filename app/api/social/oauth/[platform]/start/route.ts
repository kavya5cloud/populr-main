import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requirePlan } from "@/lib/billing/gate";
import { rateLimit, requestKey } from "@/lib/throttle";
import { readPlatform } from "@/lib/social/api-helpers";
import { appCredential, credentialNames, openTo } from "@/lib/social/app-credentials";
import { buildAuthUrl, createPkce, createState, supportsLiveOAuth } from "@/lib/social/oauth-live";

export const runtime = "nodejs";

// Step 1 of connecting a real account: send the user to the provider's consent screen.
//
// The CSRF state and the PKCE verifier are stashed in a short-lived httpOnly cookie. They
// must survive a round trip through a site we do not control and come back matching, and
// the verifier is a secret — it cannot go in the URL, and it must not be readable by page
// scripts.

/** The page that asked, so they land back on it. Ours only: an address in a link must not send anyone elsewhere. */
const PAGE = /^\/(?:app|studio)(?:\/[\w-]+)*$/;

/** Ten minutes is longer than any consent screen takes and short enough to be disposable. */
const FLOW_TTL_S = 600;

export async function GET(req: NextRequest, ctx: { params: Promise<{ platform: string }> }) {
  const session = await getSession();
  // Connecting an account is an authenticated action: it attaches a real identity to a
  // workspace. An anonymous visitor has no workspace to attach it to.
  if (!session) return NextResponse.json({ error: "sign_in_required" }, { status: 401 });

  const limit = rateLimit(requestKey(req.headers, session.userId), 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
  }

  // Refused here rather than at the first post. Sending someone to LinkedIn's consent
  // screen, taking the grant, storing the token, and only then telling them their plan
  // ended would be a worse experience and a pointless credential to hold.
  const denied = await requirePlan(session.userId);
  if (denied) return denied;

  const platform = readPlatform((await ctx.params).platform);
  if (!platform) return NextResponse.json({ error: "invalid_platform" }, { status: 422 });
  if (!supportsLiveOAuth(platform)) {
    return NextResponse.json({ error: "no_live_oauth", hint: `${platform} has no live connection yet.` }, { status: 501 });
  }
  if (!appCredential(platform)) {
    return NextResponse.json(
      { error: "not_configured", hint: `Set ${credentialNames(platform)}.` },
      { status: 503 },
    );
  }
  if (!openTo(platform, session.email)) return NextResponse.json({ error: "in_review", hint: "This opens as soon as Meta has approved Populr's app." }, { status: 403 });

  const state = createState(), next = req.nextUrl.searchParams.get("next") ?? "";
  const pkce = platform === "x" ? createPkce() : undefined;
  const built = buildAuthUrl(platform, state, pkce, req.nextUrl.origin);
  if ("error" in built) return NextResponse.json({ error: "oauth_unavailable", hint: built.error }, { status: 503 });

  const res = NextResponse.redirect(built.authUrl, 302);
  // The redirect_uri travels with the state: the provider re-validates it at exchange time
  // and it must match byte for byte. Rebuilding it in the callback would silently break the
  // flow the moment the host differs between the two requests.
  res.cookies.set(
    `populr_oauth_${platform}`,
    JSON.stringify({ state, verifier: pkce?.verifier ?? null, redirectUri: built.redirectUri, next: PAGE.test(next) ? next : undefined }),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",   // must survive the provider's redirect back to us
      path: "/",
      maxAge: FLOW_TTL_S,
    },
  );
  return res;
}
