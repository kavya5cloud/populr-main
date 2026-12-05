import { NextRequest, NextResponse } from "next/server";
import { aiGate } from "@/lib/billing/meter";
import { business, originOf, str } from "@/lib/seo/autopilot-input";
import { turnOn } from "@/lib/seo/autopilot-auto";
import { autopilotStore } from "@/lib/seo/autopilot-store";
import { autopilotView, autopilotWorkspace } from "@/lib/seo/autopilot-http";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/seo/autopilot/turn-on { wsid, site?, business? } — "Fix my site", in one step.
//
// The dashboard's version of turning Populr on from a code editor: the site set up if it
// isn't, the business details saved as the owner confirmed them, automatic mode and the
// snippet switched on, and the main pages checked and fixed where they need it. Clicking it
// is the owner's approval, the same as in the editor. Every fix shows in the dashboard with
// an undo, and drafts follow the same rules as everywhere else (lib/seo/autopilot-auto.ts).
//
// Part of the paid plan, as the editor's turn_on is; the trial counts.

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await autopilotWorkspace(req, str(b.wsid, 100) ?? null);
  if ("error" in r) return r.error;

  const store = autopilotStore();
  const prev = await store.get(r.w);
  const asked = b.site !== undefined ? originOf(String(b.site)) : null;
  const site = asked ?? prev?.site ?? null;
  if (!site) return NextResponse.json({ error: "bad_site", detail: "Use your website's public address, like yourshop.in." }, { status: 400 });
  if (prev && prev.site !== site) {
    return NextResponse.json({ error: "different_site", detail: `Populr is set up for ${prev.site}. Change the site in your settings first.` }, { status: 409 });
  }

  const denied = await aiGate(req, { paidOnly: true, siteUrl: site });
  if (denied) return denied;

  const result = await turnOn(store, r.w, { site, business: b.business !== undefined ? business(b.business) : null });
  if (result.status !== "on") {
    return NextResponse.json({ error: "different_site", detail: `Populr is set up for ${result.site}. Change the site in your settings first.` }, { status: 409 });
  }
  const checked = result.results.map((x) => ({
    path: x.path,
    outcome: x.outcome,
    ...(x.outcome === "fixed" ? { reasons: x.reasons } : x.outcome === "fine" ? {} : { reason: x.reason }),
  }));
  return NextResponse.json({ ...autopilotView(result.config), checked, approvedDrafts: result.approvedDrafts });
}
