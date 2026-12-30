import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requirePlan } from "@/lib/billing/gate";
import { rateLimit, requestKey } from "@/lib/throttle";
import { pieceKey, splitTitle, toBlocks } from "@/lib/wordpress/blocks";
import { saveDraft, WordPressError, WP_MESSAGE } from "@/lib/wordpress/client";
import { login, wordpressRepo } from "@/lib/wordpress/store";
import { workspaceKey } from "@/lib/intel";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST { title, text } — put a finished article in the workspace's WordPress, as a draft.
//
// Never published: that is the owner's press of a button, on their own site. Sending the same
// piece again brings our draft up to date, unless they have worked on it since.

const no = (error: string, message: string, status: number) => NextResponse.json({ error, message, hint: message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  const session = await getSession();
  const ws = session && await workspaceKey(null);
  if (!session || !ws) return no("sign_in_required", "Log in first.", 401);
  if (!rateLimit(`wordpress-draft:${requestKey(req.headers, session.userId)}`, 10, 60_000).allowed) return no("rate_limited", "Too many in a row. Wait a minute.", 429);
  // The same rule as sending anything else somewhere for them: part of the plan and the trial.
  const denied = await requirePlan(session.userId);
  if (denied) return denied;

  const b = (await req.json().catch(() => null)) as { title?: unknown; text?: unknown } | null;
  const name = typeof b?.title === "string" ? b.title.trim().slice(0, 300) : "", text = typeof b?.text === "string" ? b.text : "";
  if (!text.trim() || text.length > 100_000) return no("bad_text", "There's no article to send.", 400);

  try {
    const mine = await login(ws);
    if (!mine) return no("not_connected", "Connect your WordPress site first.", 409);
    const { title, body } = splitTitle(text, name || "Untitled");
    const piece = pieceKey(name || title), repo = wordpressRepo();
    try {
      const saved = await saveDraft(mine.site, mine.login, { title, content: toBlocks(body) }, await repo.draft(ws, mine.site.home, piece));
      // Their version stays as they left it, and so does our note of what we last wrote.
      if (saved.outcome !== "theirs") await repo.keep(ws, mine.site.home, piece, { postId: saved.postId, modified: saved.modified });
      if (mine.site.problem) await mine.mark(null);
      console.info(JSON.stringify({ event: "wordpress_draft", outcome: saved.outcome }));
      return NextResponse.json({ ok: true, outcome: saved.outcome, edit: saved.edit }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (!(e instanceof WordPressError)) throw e;
      console.info(JSON.stringify({ event: "wordpress_draft_failed", problem: e.problem }));
      if (e.problem === "refused" || e.problem === "no_app_passwords" || e.problem === "no_rights") await mine.mark(e.problem);
      return no(e.problem, WP_MESSAGE[e.problem], e.problem === "refused" ? 409 : 502);
    }
  } catch {
    return no("failed", "Something went wrong on our side. Check your WordPress drafts before trying again.", 500);
  }
}
