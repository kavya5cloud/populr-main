import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canKeepKeys } from "@/lib/own-key/store";
import { rateLimit, requestKey } from "@/lib/throttle";
import { findWordPress, whoIs, WordPressError, WP_MESSAGE, type WpProblem } from "@/lib/wordpress/client";
import { connect, connection, wordpressRepo } from "@/lib/wordpress/store";
import { workspaceKey } from "@/lib/intel";

export const runtime = "nodejs";
export const maxDuration = 60;

// A workspace's WordPress site.
//
//   GET                             what is connected, without the password
//   POST { url }                    find WordPress there, and its page for approving Populr
//   POST { url, user, password }    try the password, and keep it if it works
//   DELETE                          forget it
//
// Signed in only. A browser id is enough to keep a draft of your own, but not to hold somebody's
// password.

const no = (error: string, message: string, status: number) => NextResponse.json({ error, message }, { status, headers: { "Cache-Control": "no-store" } });
const STATUS: Partial<Record<WpProblem, number>> = { failed: 502, unreachable: 502, blocked: 502 };
const refused = (e: unknown) => e instanceof WordPressError ? no(e.problem, WP_MESSAGE[e.problem], STATUS[e.problem] ?? 400) : no("failed", "Something went wrong on our side and nothing was saved. Try again in a minute.", 500);

async function who(req: NextRequest, perMinute: number): Promise<string | NextResponse> {
  const session = await getSession();
  if (!session) return no("sign_in_required", "Log in first.", 401);
  if (!rateLimit(`wordpress:${req.method}:${requestKey(req.headers, session.userId)}`, perMinute, 60_000).allowed) return no("rate_limited", "Too many tries in a row. Wait a minute.", 429);
  const ws = await workspaceKey(null);
  return ws ? ws : no("sign_in_required", "Log in first.", 401);
}

const PROBLEM: Record<string, string> = { unreadable: "We can't open the saved password any more. Connect again.", refused: "WordPress stopped accepting the password. Connect again.", no_app_passwords: WP_MESSAGE.no_app_passwords, no_rights: WP_MESSAGE.no_rights };

async function state(ws: string) {
  const c = await connection(ws);
  return NextResponse.json({ ok: true, available: canKeepKeys(), site: c && { home: c.home, name: c.name, user: c.user, problem: c.problem && (PROBLEM[c.problem] ?? "Connect again.") } }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: NextRequest) {
  const ws = await who(req, 60);
  if (typeof ws !== "string") return ws;
  try { return await state(ws); } catch (e) { return refused(e); }
}

export async function POST(req: NextRequest) {
  const ws = await who(req, 12);
  if (typeof ws !== "string") return ws;
  if (!canKeepKeys()) return no("storage_off", "Connecting WordPress isn't switched on yet.", 503);

  const b = (await req.json().catch(() => null)) as { url?: unknown; user?: unknown; password?: unknown } | null;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const user = text(b?.user, 100), password = text(b?.password, 200);
  try {
    // Found again when connecting, so the password only ever goes where WordPress really is.
    const site = await findWordPress(text(b?.url, 300));
    if (!user && !password) return NextResponse.json({ ok: true, found: { name: site.name, home: site.home, approve: site.approve } }, { headers: { "Cache-Control": "no-store" } });
    if (!user || !password || user.includes(":")) throw new WordPressError("refused");
    await whoIs(site, { user, password });
    await connect(ws, site, { user, password });
    return await state(ws);
  } catch (e) { return refused(e); }
}

export async function DELETE(req: NextRequest) {
  const ws = await who(req, 20);
  if (typeof ws !== "string") return ws;
  try { await wordpressRepo().remove(ws); return await state(ws); } catch (e) { return refused(e); }
}
