import { NextRequest, NextResponse } from "next/server";
import { Checkout } from "@polar-sh/nextjs";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { hasWorkingKey, ownKeyDiscountId } from "@/lib/billing/own-key";
import { billingConfig, tierOf } from "@/lib/billing/config";
import { isOver } from "@/lib/billing/access";
import { dodoCheckout, dodoCustomer, isDodoId } from "@/lib/billing/dodo";
import { subscriptionRepo } from "@/lib/billing/store";
import { packFor, packKey, packOffered, proPlanOffered, ugcPlanFor, ugcPlanKey, ugcPlanOffered } from "@/lib/billing/ugc";
import { SITE_URL } from "@/lib/seo";

export const runtime = "nodejs";

// Starting a subscription.
//
// Two things this route has to get right, and the second one was got wrong first.
//
// 1. The customer is decided here, not by the caller.
//
// Polar's `Checkout()` reads `products` and `customerExternalId` from the query string.
// Mounted the way the quickstart shows — `export const GET = Checkout({...})` — anyone can
// call ?customerExternalId=<someone else's id> and attach a subscription to another
// person's account. So the query string is rebuilt from the session and everything the
// client sent is discarded.
//
// 2. A browser is navigating here, so every outcome must be a redirect.
//
// This used to answer failures with JSON. A navigation that receives application/json does
// not show an error — depending on the browser it renders raw JSON or, as happened here,
// silently downloads a file named "checkout" and leaves the page exactly where it was. The
// person clicked Subscribe and nothing happened.
//
// Every path now ends in a redirect carrying a reason the account page can explain. Nothing
// returns a body.

/**
 * Back to the plan panel with something it can say out loud.
 *
 * To /account, where the panel is always on screen. It used to be Settings, which opens on
 * "Accounts" with the panel unmounted, so the reason was in the address and never said.
 */
function back(reason: string) {
  const url = new URL("/account", SITE_URL);
  url.searchParams.set("billing", reason);
  return NextResponse.redirect(url);
}

/** Their customer at Dodo, so a second purchase joins the first on one billing page. */
async function knownCustomer(userId: string): Promise<string | null> {
  try {
    const rows = await Promise.all([userId, ugcPlanKey(userId), packKey(userId)].map((k) => subscriptionRepo().get(k)));
    const bought = rows.find((r) => r && isDodoId(r.externalId));
    return bought ? await dodoCustomer(bought.externalId) : null;
  } catch { return null; }   // a second customer record is untidy; a refused sale is worse
}

export async function GET(req: NextRequest) {
  // The one thing the caller may choose, and only between these five.
  const plan = req.nextUrl.searchParams.get("plan");
  const yearly = plan === "yearly", ugc = plan === "ugc", pro = plan === "pro", pack = plan === "pack";

  const session = await getSession();
  if (!session) {
    // Logging in carries on to checkout with the plan they picked. They already clicked Subscribe
    // once and shouldn't have to find the button again.
    const next = `/api/billing/checkout${ugc || yearly || pro || pack ? `?plan=${plan}` : ""}`;
    return NextResponse.redirect(new URL(`/app?signin=1&next=${encodeURIComponent(next)}`, SITE_URL));
  }

  const limit = rateLimit(`checkout:${requestKey(req.headers, session.userId)}`, 10, 60_000);
  if (!limit.allowed) return back("rate_limited");

  const cfg = billingConfig();
  if (!cfg.configured) return back("not_configured");

  if (yearly && !cfg.yearlyProductId) return back("yearly_unavailable");
  if (ugc && !ugcPlanOffered()) return back("ugc_unavailable");
  if (pro && !proPlanOffered()) return back("pro_unavailable");
  if (pack && !packOffered()) return back("pack_unavailable");
  const productId = pack ? cfg.packProductId : ugc ? cfg.ugcProductId : pro ? cfg.proProductId : yearly ? cfg.yearlyProductId : cfg.productId;

  if (pack) {
    // A first look, so one each, and not for someone whose plan already has more videos in it.
    const [had, plan, main] = await Promise.all([packFor(session.userId), ugcPlanFor(session.userId), subscriptionRepo().get(session.userId)]).catch(() => [null, null, null]);
    if (had) return back("pack_used");
    if (plan?.videos || (main && !isOver(main) && tierOf(main) === "pro")) return back("pack_not_needed");
  }

  // Already paying for this, or for the plan it would replace: a second checkout would charge
  // them twice a month. The shop's own page is where a plan is changed and a failed card fixed.
  const has = pack ? null : await subscriptionRepo().get(ugc ? ugcPlanKey(session.userId) : session.userId).catch(() => null);
  if (has && !isOver(has) && !has.externalId.startsWith("comp_")) return NextResponse.redirect(new URL("/api/billing/portal", SITE_URL));

  if (cfg.provider === "dodo") {
    try {
      const url = await dodoCheckout({
        productId, userId: session.userId, email: session.email, plan: ugc || pro || pack ? plan! : undefined,
        customerId: await knownCustomer(session.userId),
        returnUrl: `${SITE_URL}/api/billing/return/${ugc || pack ? "ugc" : "app"}`,
        cancelUrl: `${SITE_URL}/account`,
      });
      console.info(JSON.stringify({ event: "checkout_started", provider: "dodo", userId: session.userId }));
      return NextResponse.redirect(url);
    } catch (e) {
      console.error(JSON.stringify({ event: "checkout_threw", provider: "dodo", server: cfg.server, productId, detail: String(e).slice(0, 120) }));
      return back("checkout_failed");
    }
  }

  // Rebuilt from scratch. Whatever else arrived in the query string is dropped.
  const url = new URL(req.url);
  url.search = "";
  url.searchParams.set("products", productId);
  // externalCustomerId is Polar's own field for "your id for this person". Using it rather
  // than metadata alone means Polar links its customer to our user natively, which is what
  // makes the billing portal resolvable later without storing a second id.
  url.searchParams.set("customerExternalId", session.userId);
  if (session.email) url.searchParams.set("customerEmail", session.email);
  url.searchParams.set("metadata", JSON.stringify({ user_id: session.userId, ...(ugc || pro || pack ? { plan } : {}) }));

  // Their own AI key is already connected, so the lower price is there from the first payment.
  if (!ugc && !pack && ownKeyDiscountId() && await hasWorkingKey(session.userId)) url.searchParams.set("discountId", ownKeyDiscountId());

  const handler = Checkout({
    accessToken: cfg.token,
    server: cfg.server,
    theme: "dark",
    // Access is not live the moment they land — the webhook arrives on its own schedule —
    // so the panel polls rather than assuming. See app/components/Billing.tsx.
    successUrl: `${SITE_URL}${ugc || pack ? "/studio/ugc" : "/app"}?subscribed=1`,
  });

  try {
    const res = await handler(new NextRequest(url, req));

    // The adapter answers with JSON when Polar refuses — a bad token, a product that does
    // not exist, the wrong environment. Turn that into a redirect too, or the browser gets
    // a file instead of a page.
    if (!res.headers.get("location")) {
      const detail = await res.clone().text().catch(() => "");
      // Logged with the environment and product alongside the error, because the two most
      // common causes are invisible in Polar's message: a production token pointed at the
      // sandbox API (or the reverse), and a product id from the other environment. Polar
      // answers both with a flat "not found", which is true and unhelpful on its own.
      console.error(JSON.stringify({
        event: "checkout_no_redirect",
        status: res.status,
        server: cfg.server,
        productId,
        tokenPrefix: cfg.token.slice(0, 12),
        detail: detail.slice(0, 400),
      }));
      return back("checkout_failed");
    }

    console.info(JSON.stringify({ event: "checkout_started", userId: session.userId }));
    return res;
  } catch (e) {
    // The SDK throws on network trouble and on some API rejections. An uncaught throw here
    // is a 500, which the browser also declines to render.
    console.error(JSON.stringify({
      event: "checkout_threw", server: cfg.server, productId, detail: String(e).slice(0, 400),
    }));
    return back("checkout_failed");
  }
}
