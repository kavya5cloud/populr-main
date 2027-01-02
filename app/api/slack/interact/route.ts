import { after, NextRequest, NextResponse } from "next/server";
import { logId } from "@/lib/log-id";
import { fromSlack, slackApp } from "@/lib/slack/app";
import { press } from "@/lib/slack/work";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST /api/slack/interact — somebody pressed a button under a post in Slack. The button carries
// only the post's id. Whose it is and whether they may send it is decided in lib/slack/work.

export async function POST(req: NextRequest) {
  const app = slackApp();
  if (!app) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const raw = await req.text();
  if (!fromSlack(raw, req.headers, app.signing)) return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  let d: { type?: string; user?: { id?: string }; team?: { id?: string } | null; response_url?: string; actions?: { action_id?: string; value?: string }[] } | null = null;
  try { d = JSON.parse(new URLSearchParams(raw).get("payload") ?? "null"); } catch { /* not ours */ }
  const a = d?.actions?.[0], team = d?.team?.id, who = d?.user?.id;
  if (d?.type === "block_actions" && a?.action_id && team && who) {
    after(() => press({ team, who, action: a.action_id!, id: a.value ?? "", respond: d!.response_url ?? "" }, AbortSignal.timeout(100_000)).catch((err) => console.warn(JSON.stringify({ event: "slack_press_failed", team: logId(`slack:${team}`), error: String(err).slice(0, 160) }))));
  }
  return new Response(null, { status: 200 });
}
