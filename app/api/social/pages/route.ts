import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requirePlan } from "@/lib/billing/gate";
import { asPage, pagesFor } from "@/lib/social/meta";
import { dropLogin, heldLogin } from "@/lib/social/page-choice";
import { socialEngine } from "@/lib/social/shared";
import { rateLimit } from "@/lib/throttle";

export const runtime = "nodejs";

// Which Facebook Page to post as, for somebody who has more than one.
//   GET            the Pages they shared with Populr a moment ago
//   POST { id }    connects that one

const no = (status: number, error: string, hint: string) => NextResponse.json({ error, hint }, { status, headers: { "Cache-Control": "no-store" } });
const LATE = "That took too long, so Facebook has to ask you again. Press Connect once more.";

async function who(req: NextRequest): Promise<{ stop: NextResponse } | { session: { userId: string }; login: string }> {
  const session = await getSession();
  if (!session) return { stop: no(401, "sign_in_required", "Sign in first, then connect Facebook.") };
  if (!rateLimit(`pages:${session.userId}`, 20).allowed) return { stop: no(429, "rate_limited", "Try again in a minute.") };
  const login = heldLogin(req, session.userId);
  return login ? { session, login } : { stop: no(410, "too_late", LATE) };
}

export async function GET(req: NextRequest) {
  const w = await who(req);
  if ("stop" in w) return w.stop;
  const pages = await pagesFor(w.login);
  return "error" in pages ? no(502, "facebook", `Facebook didn't list your Pages: ${pages.error}`) : NextResponse.json({ ok: true, pages }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const w = await who(req);
  if ("stop" in w) return w.stop;
  const denied = await requirePlan(w.session.userId);
  if (denied) return denied;
  const id = ((await req.json().catch(() => null)) as { id?: unknown } | null)?.id;
  // Looked up again with their own login, so a Page that isn't theirs can't be named here.
  const token = typeof id === "string" ? await asPage(w.login, id) : null;
  if (!token) return no(404, "no_page", "That Page isn't one Facebook lets you post on. Choose another.");
  const account = await socialEngine().connectAccountWithToken(`user:${w.session.userId}`, "facebook_pages", token);
  return dropLogin(NextResponse.json({ ok: true, handle: account.handle }));
}
