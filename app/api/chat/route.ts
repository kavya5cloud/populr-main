import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiGate, giveBack } from "@/lib/billing/meter";
import { costOf, needsSite, runChat } from "@/lib/chat/run";
import type { Ask, ChatEvent, Focus, Turn } from "@/lib/chat/types";
import { wantOf } from "@/lib/chat/want";
import { safeZone } from "@/lib/chat/when";
import { siteFrom } from "@/lib/check/checks";
import { canPost, openApps } from "@/lib/live/accounts";
import { PLACES } from "@/lib/live/types";
import { logId } from "@/lib/log-id";
import { aiLimit, isSafePublicUrl } from "@/lib/throttle";
import { workspaceKey } from "@/lib/intel";
import { slackApp } from "@/lib/slack/app";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST /api/chat { message, url | words, turns?, focus?, board?, tz, … } — the owner types, and it gets
// done. Each thing is said as it happens, a line of JSON at a time (lib/chat/types).
//
// Nothing is posted from here, whatever is typed. Where something would go out, a card with a
// button is sent back, and the button is /api/live/post.

const NO_STORE = { "Cache-Control": "no-store" };
const no = (status: number, error: string, hint: string, more: Record<string, string> = {}) => NextResponse.json({ error, hint }, { status, headers: { ...NO_STORE, ...more } });
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const long = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const turnsOf = (v: unknown): Turn[] => (Array.isArray(v) ? v.slice(-8) : []).flatMap((t) => { const said = long((t as Turn)?.text, 1_200); return said ? [{ who: (t as Turn).who === "you" ? "you" as const : "populr" as const, text: said }] : []; });
function focusOf(v: unknown): Focus | undefined {
  const f = (v ?? {}) as Record<string, unknown>, app = PLACES.find((a) => a === f.app), said = long(f.text, 8_000), q = f.quote as Record<string, unknown> | undefined;
  if (!app || !said) return undefined;
  return { app, title: text(f.title, 140), text: said, ...(q && typeof q.text === "string" && typeof q.url === "string" ? { quote: { text: q.text.slice(0, 300), url: q.url.slice(0, 500) } } : {}) };
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = aiLimit(req.headers, session?.userId);
  if (!limit.allowed) return no(429, "rate_limited", "Populr is busy right now. Try again in a minute.", { "Retry-After": String(limit.retryAfter) });

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null, message = long(b?.message, 2_000);
  if (!message) return no(422, "empty", "Type what you'd like done.");
  const w = b?.words as Record<string, unknown> | undefined, words = w && typeof w === "object" && text(w.name, 60) && text(w.about, 1_500).length >= 40 ? { name: text(w.name, 60), about: long(w.about, 1_500) } : undefined;
  const typed = text(b?.url, 300), url = words || !typed ? undefined : siteFrom(typed)?.url;
  if (!words && typed && (!url || !isSafePublicUrl(url))) return no(400, "unsafe_url", "That website address doesn't look right. It should be like example.com.");
  // Only an account has places to post to. A visitor has nothing kept here, so there is nothing to look up.
  const tenant = session ? await workspaceKey(null) : null;

  const ask: Ask = {
    message, url, words, brand: text(b?.brand, 80) || undefined, lang: text(b?.language, 12) || undefined, turns: turnsOf(b?.turns), focus: focusOf(b?.focus), tz: safeZone(b?.tz), now: Date.now(),
    connected: tenant ? (await canPost(tenant)).map((a) => a.platform) : [], open: openApps(session?.email), slack: !!slackApp(),
    board: text(b?.board, 1_600) || undefined,
    avoid: Array.isArray(b?.avoid) ? b.avoid.map((a) => text(a, 120)).filter(Boolean).slice(0, 16) : [],
  };

  const stop = new AbortController(), signal = AbortSignal.any([stop.signal, req.signal, AbortSignal.timeout(110_000)]);
  const want = await wantOf(ask, signal);
  // What takes AI work is counted before it starts. Without a business there is no work to start.
  const cost = needsSite(want) && !url && !words ? 0 : costOf(want, ask);
  if (cost) {
    const denied = await aiGate(req, { siteUrl: url, cost: !session ? 1 : cost, ...(want.does === "answer" ? {} : { sample: want.does === "site" ? "fix" as const : true }) });
    if (denied) return denied;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const say = (e: ChatEvent) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)); } catch { stop.abort(); } };
      try { if (!await runChat(ask, want, say, { signal })) await giveBack(req); }
      catch (e) {
        console.warn(JSON.stringify({ event: "chat_failed", does: want.does, ...(tenant ? { workspace: logId(tenant) } : {}), error: String(e).slice(0, 160) }));
        await giveBack(req);
        say({ t: "error", message: "That didn't work on our side. Try again in a moment." });
      } finally { try { controller.close(); } catch { /* they left */ } }
    },
    cancel() { stop.abort(); },
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}
