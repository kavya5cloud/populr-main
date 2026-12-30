import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { rateLimit, requestKey } from "@/lib/throttle";
import { ENDED_MESSAGE, isOver } from "@/lib/billing/access";
import { accessForUser, accessMessage } from "@/lib/billing/gate";
import { planFor } from "@/lib/billing/meter";
import { hasWorkingKey, ownKeyDiscountOffered } from "@/lib/billing/own-key";
import { billingConfig } from "@/lib/billing/config";
import { subscriptionRepo } from "@/lib/billing/store";
import { packFor, packOffered, ugcPlanFor, ugcPlanOffered } from "@/lib/billing/ugc";
import { SITE_URL } from "@/lib/seo";

export const runtime = "nodejs";

// What this account's access looks like, for rendering.
//
// Read-only, and that is the whole design. Starting a subscription is a navigation to
// /api/billing/checkout and managing one is a navigation to /api/billing/portal — both
// server-side redirects into Polar's hosted pages.
//
// Nothing here grants access. Only the webhook does, because only the webhook has proof a
// payment happened; a checkout URL means somebody clicked a button.

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "sign_in_required" }, { status: 401 });

  const limit = rateLimit(requestKey(req.headers, session.userId), 60, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  const [access, sub, ugc, pack] = await Promise.all([
    accessForUser(session.userId),
    subscriptionRepo().get(session.userId).catch(() => null),
    ugcPlanFor(session.userId).catch(() => null),
    packFor(session.userId).catch(() => null),
  ]);
  // A finished subscription is history, not a plan. It used to count as one, so someone whose
  // card had failed months ago was offered "Manage billing" and no way to subscribe again.
  const live = sub && !isOver(sub) ? sub : null;
  const ended = Boolean(sub && !live);
  const ugcSub = ugc?.subscription && !isOver(ugc.subscription) ? ugc.subscription : null;
  const bought = (s: { externalId: string } | null) => Boolean(s && !s.externalId.startsWith("comp_"));

  return NextResponse.json({
    ok: true,
    allowed: access.allowed,
    // "Payment failed, update your card" is no help once Polar has stopped retrying it.
    reason: ended && access.reason === "payment_failed" ? "trial_ended" : access.reason,
    until: access.until,
    message: ended && !access.allowed ? ENDED_MESSAGE : accessMessage(access),
    // The UI needs to know whether to offer subscribing at all. With no billing configured
    // there is nothing behind the button, and a button that cannot work should not exist.
    canSubscribe: billingConfig().configured,
    // Enough to spot a misconfiguration without exposing anything. The environment and the
    // product id are not secrets; the token is never included, only whether one exists.
    config: (() => {
      const c = billingConfig();
      return {
        provider: c.provider,
        server: c.server,
        productId: c.productId ? `${c.productId.slice(0, 8)}…` : null,
        proProductId: c.proProductId ? `${c.proProductId.slice(0, 8)}…` : null,
        yearlyProductId: c.yearlyProductId ? `${c.yearlyProductId.slice(0, 8)}…` : null,
        hasToken: Boolean(c.token),
        hasWebhookSecret: Boolean(c.webhookSecret),
      };
    })(),
    plan: await planFor(session.userId, access),
    // The UGC plan is separate, so it has its own line and can be held with or without the other.
    ugc: {
      offered: ugcPlanOffered(),
      active: Boolean(ugc?.allowed),
      status: ugcSub?.status ?? null,
      until: ugc?.until ?? null,
      manageable: bought(ugcSub),
    },
    pack: { offered: packOffered() && !pack && !ugc?.videos, active: Boolean(pack?.active), until: pack?.until ?? null },
    /** Their own AI key works, so checkout charges the lower price. */
    ownKey: ownKeyDiscountOffered() && await hasWorkingKey(session.userId),
    subscribed: Boolean(live),
    // A comped subscription has no Polar customer behind it, so the portal would open on
    // nothing. Offering "Manage billing" for a row we wrote by hand is a button that cannot
    // work — the panel offers Subscribe instead.
    manageable: bought(live),
    /** Paid here before, so Polar still has their receipts even though the plan is over. */
    pastPayments: ended && bought(sub),
    status: sub?.status ?? null,
    daysLeft: access.until ? Math.max(0, Math.ceil((access.until - Date.now()) / 86_400_000)) : null,
  });
}
