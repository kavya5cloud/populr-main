import { NextRequest, NextResponse } from "next/server";
import { SITE_URL } from "@/lib/seo";

export const runtime = "nodejs";

// Where Dodo sends people after checkout, whether or not the payment went through.
//
// It adds the outcome to the address, along with their email and the payment's id. This reads the
// outcome and drops the rest, so neither ends up in browser history or visitor counts.
//
// It only chooses a page. Anyone can type "status=active"; access comes from the webhook.

const HOME: Record<string, string> = { app: "/app", ugc: "/studio/ugc" };

export async function GET(req: NextRequest, { params }: { params: Promise<{ to: string }> }) {
  const status = req.nextUrl.searchParams.get("status") ?? "";
  // Listed by what failed, so a word we don't know waits for the webhook instead of telling
  // someone who has paid that they haven't.
  if (/^(failed|cancelled|expired|requires_payment_method)$/.test(status)) return NextResponse.redirect(new URL("/account?billing=payment_failed", SITE_URL));
  return NextResponse.redirect(new URL(`${HOME[(await params).to] ?? HOME.app}?subscribed=1`, SITE_URL));
}
