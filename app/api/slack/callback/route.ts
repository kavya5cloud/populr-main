import { after, NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { workspaceKey } from "@/lib/intel";
import { exchange, slackApp } from "@/lib/slack/app";
import { slackRepo, type Link } from "@/lib/slack/store";
import { hello } from "@/lib/slack/work";

export const runtime = "nodejs";
export const maxDuration = 60;

// GET /api/slack/callback — back from Slack. Ties this person in Slack to the Populr account that
// is signed in here, and to no other.

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const back = (params: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/studio/integrations?${new URLSearchParams(params)}`, req.nextUrl.origin), 303);
    res.cookies.set("populr_slack", "", { path: "/api/slack", maxAge: 0 });
    return res;
  };
  const fail = (reason: string) => back({ connect: "error", reason: reason.slice(0, 160) });
  const app = slackApp(), session = await getSession();
  if (!app) return fail("Slack isn't switched on here yet.");
  if (!session) return fail("Your session expired. Sign in and try again.");
  if (q.get("error")) return fail(q.get("error") === "access_denied" ? "Slack wasn't connected. You can try again any time." : "Slack couldn't add Populr. Try again.");

  // The same browser that left has to be the one that comes back.
  let saved: { state?: string; redirect?: string; tz?: string } = {};
  try { saved = JSON.parse(req.cookies.get("populr_slack")?.value ?? "{}"); } catch { /* told below */ }
  const code = q.get("code");
  if (!code || !saved.state || !saved.redirect || saved.state !== q.get("state")) return fail("That took too long, or it started in another browser. Try again.");

  const got = await exchange(code, saved.redirect, app);
  if ("error" in got) return fail(got.error);
  const ws = await workspaceKey(null);
  if (!ws) return fail("Your session expired. Sign in and try again.");
  const link: Link = { team: got.team.id, teamName: got.team.name.slice(0, 80), who: got.who, ws, userId: session.userId, token: got.token, bot: got.bot, tz: saved.tz ?? "", url: "", since: Date.now() };
  await slackRepo().save(link);
  after(() => hello(link).catch(() => undefined));
  return back({ connect: "ok", platform: "slack", handle: link.teamName });
}
