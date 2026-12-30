import { NextRequest, NextResponse } from "next/server";
import { dodoConfig } from "@/lib/billing/config";
import { readDodoPack, readDodoSubscription } from "@/lib/billing/dodo";
import { recordSubscription } from "@/lib/billing/record";
import { subscriptionRepo } from "@/lib/billing/store";
import { recordPack } from "@/lib/billing/ugc";
import { verifyWebhook } from "@/lib/billing/webhook";

export const runtime = "nodejs";

// Dodo Payments tells us who is paying.
//
// Tick these in Dodo, under Developer, Webhooks: every "subscription" event, payment.succeeded
// and refund.succeeded. The last two are only for the video pack.
//
// Anything but a 2xx is sent again for about a day, so a database that is down answers 500 and
// loses nothing. Hearing the same thing twice is harmless: each event carries the whole current
// state, and we write that state down.

export async function POST(req: NextRequest) {
  const cfg = dodoConfig();
  // The exact bytes that were signed. Parsing first and signing what comes out would not match.
  const raw = await req.text();
  const h = (n: string) => req.headers.get(`webhook-${n}`);
  const real = verifyWebhook({ rawBody: raw, headers: { id: h("id"), timestamp: h("timestamp"), signature: h("signature") }, secret: cfg.webhookSecret });
  if (!real.ok) {
    console.error(JSON.stringify({ event: "dodo_webhook_refused", reason: real.reason }));
    return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  }

  let type = "";
  try {
    const event = JSON.parse(raw) as { type?: unknown; data?: Record<string, unknown> };
    type = String(event.type ?? "");
    const data = event.data ?? {};

    if (type.startsWith("subscription.")) {
      const heard = readDodoSubscription(type, data);
      if (heard) await recordSubscription(heard, cfg);
    } else if (type === "payment.succeeded") {
      const pack = readDodoPack(data, cfg.packProductId);
      if (pack?.userId) {
        const saved = await recordPack({ id: pack.id, userId: pack.userId, productId: cfg.packProductId, paidAt: pack.paidAt ?? Date.now(), refunded: false });
        console.info(JSON.stringify({ event: "dodo_order", type, userId: pack.userId, plan: "pack", saved }));
      } else if (pack) console.error(JSON.stringify({ event: "dodo_order_no_user", type, externalId: pack.id, hint: "checkout must attach our user id" }));
    } else if (type === "refund.succeeded" && data.is_partial === false && typeof data.payment_id === "string") {
      // A refund names the payment, not the product. Only a pack is kept under its payment's id.
      const row = await subscriptionRepo().byExternalId(data.payment_id);
      if (row?.userId.startsWith("pack:")) {
        const userId = row.userId.slice("pack:".length);
        const saved = await recordPack({ id: data.payment_id, userId, productId: row.productId, paidAt: Date.now(), refunded: true });
        console.info(JSON.stringify({ event: "dodo_order", type, userId, plan: "pack", saved }));
      }
    }
  } catch (e) {
    console.error(JSON.stringify({ event: "dodo_webhook_failed", type, name: (e as Error)?.name }));
    return NextResponse.json({ error: "try_again" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
