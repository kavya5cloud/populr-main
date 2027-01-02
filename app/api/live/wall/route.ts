import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiGate, giveBack } from "@/lib/billing/meter";
import { siteFrom } from "@/lib/check/checks";
import { SOURCE_COOKIE } from "@/lib/growth/attribution";
import { recordGrowth } from "@/lib/growth/store";
import { APPS, type App, type WallEvent } from "@/lib/live/types";
import { runWall } from "@/lib/live/wall";
import { aiLimit, isSafePublicUrl } from "@/lib/throttle";
import { FROM_OWNER } from "@/lib/work/types";

export const runtime = "nodejs";
export const maxDuration = 120;

// POST /api/live/wall { url, apps?, brand?, about?, language?, avoid?, insist? } — the agents do a
// day's work for one website and say each thing as they do it, a line of JSON at a time
// (lib/live/types). With `apps`, only those.
//
// A business with no website sends `words: { name, about }` instead of a url. Plenty of the people
// who come from Instagram and Facebook have a page there and nothing else.
//
// /api/agents/work isn't streamed, because nobody should watch a false sentence appear. This is
// the other way to keep that promise: the draft is shown, and so is every line being crossed out.

const NO_STORE = { "Cache-Control": "no-store" };
/** Letters and digits in the description. Less than this is a slogan, and eight agents would have to make the rest up. */
const ENOUGH = 50;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = aiLimit(req.headers, session?.userId);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited", hint: "Populr is busy right now. Try again in a minute." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfter) } });

  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const w = b?.words as Record<string, unknown> | undefined, words = w && typeof w === "object" ? { name: text(w.name, 60), about: typeof w.about === "string" ? w.about.replace(/[ \t]+/g, " ").trim().slice(0, 1_500) : "" } : undefined;
  if (words && (words.name.length < 2 || words.about.replace(/\s/g, "").length < ENOUGH)) return NextResponse.json({ error: "too_short", hint: "Give your business's name and two or three sentences about it, so the agents have something real to work from." }, { status: 400, headers: NO_STORE });
  const typed = text(b?.url, 300), url = words ? FROM_OWNER : siteFrom(typed)?.url;
  if (!url || (!words && !isSafePublicUrl(url))) return NextResponse.json({ error: "unsafe_url", hint: "Enter a website address, like example.com." }, { status: 400, headers: NO_STORE });
  const asked = Array.isArray(b?.apps) ? APPS.filter((a) => (b.apps as unknown[]).includes(a)) : [], apps: readonly App[] = asked.length ? asked : APPS;

  // The whole wall is about four pieces of AI work, one window about two. A visitor's one free
  // piece is still one.
  const denied = await aiGate(req, { siteUrl: words ? undefined : url, sample: true, cost: !session ? 1 : apps.length > 2 ? 4 : 2 });
  if (denied) return denied;

  // The home page sends people straight here, so this is where "gave us their site" is counted.
  if (!session && apps.length === APPS.length) await recordGrowth("check", req.cookies.get(SOURCE_COOKIE)?.value);

  const stop = new AbortController(), signal = AbortSignal.any([stop.signal, req.signal, AbortSignal.timeout(110_000)]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const say = (e: WallEvent) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)); } catch { stop.abort(); } };
      try {
        const done = await runWall(url, say, {
          words, apps, brand: text(b?.brand, 80) || undefined, about: text(b?.about, 300) || undefined, lang: text(b?.language, 12) || undefined, insist: b?.insist === true,
          avoid: Array.isArray(b?.avoid) ? b.avoid.map((a) => text(a, 120)).filter(Boolean).slice(0, 16) : [], signal,
        });
        if (!done) await giveBack(req);
        else if (!session) await recordGrowth("draft", req.cookies.get(SOURCE_COOKIE)?.value);
      } catch (e) {
        console.warn(JSON.stringify({ event: "live_wall_failed", error: String(e).slice(0, 160) }));
        await giveBack(req);
        say({ t: "error", message: "That didn't work on our side. Try again in a moment." });
      } finally { try { controller.close(); } catch { /* they left */ } }
    },
    cancel() { stop.abort(); },
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}
