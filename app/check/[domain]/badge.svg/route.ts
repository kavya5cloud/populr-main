import { after, NextRequest } from "next/server";
import { BADGE_FRESH_MS, badgeStyle, badgeSvg } from "@/lib/check/badge";
import { DOMAIN_RE } from "@/lib/check/checks";
import { checkSite } from "@/lib/check/run";
import { checkStore } from "@/lib/check/store";
import { rateLimit } from "@/lib/throttle";

// /check/<domain>/badge.svg — a site's score, for it to show in its own footer.
//
// The score keeps itself honest: once it is a week old, the next person who sees the badge gets
// the old one straight away and the site is checked again behind them. Only sites somebody has
// already checked are ever fetched from here, so a made-up address can't make us call anyone.

export const runtime = "nodejs";
export const maxDuration = 30;

async function again(domain: string, url: string) {
  // A site that is down keeps the score it had, and is asked again tomorrow, not on every view.
  try { await checkStore().save(await checkSite({ domain, url })); } catch { /* next time */ }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ domain: string }> }) {
  const domain = decodeURIComponent((await params).domain).toLowerCase();
  const result = DOMAIN_RE.test(domain) ? await checkStore().get(domain).catch(() => null) : null;
  if (result && Date.now() - result.checkedAt > BADGE_FRESH_MS && rateLimit(`badge:${domain}`, 1, 86_400_000).allowed) {
    try { after(() => again(domain, result.url)); } catch { void again(domain, result.url); } // after() needs a request scope; tests have none
  }
  return new Response(badgeSvg(badgeStyle(req.nextUrl.searchParams.get("style")), result), {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600, s-maxage=3600", "X-Content-Type-Options": "nosniff" },
  });
}
