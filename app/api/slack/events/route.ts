import { after, NextRequest, NextResponse } from "next/server";
import { logId } from "@/lib/log-id";
import { fromSlack, slackApp } from "@/lib/slack/app";
import { slackRepo } from "@/lib/slack/store";
import { hear } from "@/lib/slack/work";

export const runtime = "nodejs";
export const maxDuration = 180;

// POST /api/slack/events — Slack says somebody wrote to Populr. Answered at once and worked on
// afterwards: Slack sends it again if it hears nothing for three seconds, and a post takes longer
// than that to write. What was written is never logged.

type Event = { type?: string; subtype?: string; bot_id?: string; user?: string; text?: string; ts?: string; thread_ts?: string; channel?: string; channel_type?: string; tokens?: { bot?: string[] } };

export async function POST(req: NextRequest) {
  const app = slackApp();
  const raw = await req.text();
  if (!app) {
    // Slack calls here while the app is still being made, before there are keys to check it with.
    // It wants its own word back, and that is all it gets.
    const word = /"type"\s*:\s*"url_verification"/.test(raw) ? /"challenge"\s*:\s*"([\w-]{1,200})"/.exec(raw)?.[1] : null;
    return word ? NextResponse.json({ challenge: word }) : NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  if (!fromSlack(raw, req.headers, app.signing)) return NextResponse.json({ error: "bad_signature" }, { status: 401 });
  let d: { type?: string; challenge?: string; team_id?: string; event_id?: string; event?: Event };
  try { d = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }); }
  if (d.type === "url_verification") return NextResponse.json({ challenge: String(d.challenge ?? "") });

  const e = d.event, team = d.team_id;
  if (d.type !== "event_callback" || !e || !team || !d.event_id) return NextResponse.json({ ok: true });
  const gone = e.type === "app_uninstalled" || (e.type === "tokens_revoked" && !!e.tokens?.bot?.length);
  // Only what a person typed: not its own messages, edits, or somebody joining.
  const said = (e.type === "app_mention" || (e.type === "message" && e.channel_type === "im")) && !e.subtype && !e.bot_id && e.user && e.channel && e.ts;
  if (!gone && !said) return NextResponse.json({ ok: true });

  const id = d.event_id, work = async () => {
    try {
      if (!(await slackRepo().firstSeen(id, Date.now()))) return;
      if (gone) { await slackRepo().dropTeam(team); return; }
      await hear({ team, who: e.user!, channel: e.channel!, text: e.text ?? "", ts: e.ts!, thread: e.thread_ts ?? "", alone: e.type === "message" }, AbortSignal.timeout(165_000));
    } catch (err) { console.warn(JSON.stringify({ event: "slack_event_failed", team: logId(`slack:${team}`), error: String(err).slice(0, 160) })); }
  };
  after(work);
  return NextResponse.json({ ok: true });
}
