import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { SOURCE_COOKIE } from "@/lib/growth/attribution";
import { recordGrowth } from "@/lib/growth/store";
import { aiLimit, isSafePublicUrl } from "@/lib/throttle";
import { aiGate, giveBack } from "@/lib/billing/meter";
import { writeDoc } from "@/lib/work/docs";
import { DOC_KINDS } from "@/lib/work/docs-kinds";
import { fixJob } from "@/lib/work/fix";
import { isFix } from "@/lib/work/pick";
import { pageSaying, readSite, SiteUnreadable } from "@/lib/work/site";
import { WORK_AGENTS, type Job } from "@/lib/work/types";
import { writeJob } from "@/lib/work/write";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/agents/work { url, brand, job | doc, language? } — do one job from the board, or write
// one of the company documents.
//
// Someone with no account gets one piece written, so they can judge the writing before they sign
// up, and every fix for their own site.
//
// Not streamed, on purpose. The draft is read back against the site before anyone sees it, and
// a sentence can't be taken back once it has been watched appearing.

const NO_STORE = { "Cache-Control": "no-store" };
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

const busy = async (req: NextRequest) => {
  await giveBack(req);
  return NextResponse.json({ error: "ai_temporarily_unavailable", hint: "The writer is busy right now. Try again in a minute." }, { status: 503, headers: { ...NO_STORE, "Retry-After": "30" } });
};

export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = aiLimit(req.headers, session?.userId);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limited", hint: "Populr is busy right now. Try again in a minute." }, { status: 429, headers: { ...NO_STORE, "Retry-After": String(limit.retryAfter) } });

  const body = (await req.json().catch(() => null)) as { url?: unknown; brand?: unknown; language?: unknown; doc?: unknown; competitors?: unknown; job?: Record<string, unknown> } | null;
  const url = text(body?.url, 500), brand = text(body?.brand, 80), raw = body?.job ?? {};
  const agent = WORK_AGENTS.find((a) => a === raw.agent), title = text(raw.title, 140), doc = DOC_KINDS.find((d) => d === body?.doc);
  if (!url || !isSafePublicUrl(url)) return NextResponse.json({ error: "unsafe_url", hint: "Enter a public website address, like example.com." }, { status: 400, headers: NO_STORE });
  if (!doc && (!agent || agent === "ugc" || !title)) return NextResponse.json({ error: "bad_request", hint: "Reload the page and try again." }, { status: 400, headers: NO_STORE });

  const denied = await aiGate(req, { siteUrl: url, sample: !doc && agent && isFix({ agent }) ? "fix" : true });
  if (denied) return denied;

  try {
    const site = await readSite(url);
    const opts = { brand: brand || site.domain, signal: AbortSignal.any([req.signal, AbortSignal.timeout(50_000)]) };
    if (doc) {
      const competitors = Array.isArray(body?.competitors) ? body.competitors.map((c) => text(c, 40)).filter(Boolean).slice(0, 4) : [];
      const work = await writeDoc(site, doc, { ...opts, competitors });
      return work ? NextResponse.json({ ok: true, work }, { headers: NO_STORE }) : busy(req);
    }
    if (!agent) return busy(req);
    const quote = text((raw.quote as { text?: unknown } | undefined)?.text, 260), page = quote ? pageSaying(site, quote) : null;
    // The quote came back from a browser, so it is looked up again before a prompt leans on it.
    const job: Job = { id: text(raw.id, 60), agent, title, why: "", ...(page ? { quote: { text: quote, url: page.url } } : {}), ...(raw.check ? { check: text(raw.check, 30) } : {}), ...(raw.search ? { search: text(raw.search, 50) } : {}) };
    const work = isFix({ agent }) ? await fixJob(site, job, opts) : await writeJob(site, job, { ...opts, lang: text(body?.language, 12) || undefined, salt: String(Date.now()) });
    if (!work) return busy(req);
    if (!session) await recordGrowth("draft", req.cookies.get(SOURCE_COOKIE)?.value);
    return NextResponse.json({ ok: true, work }, { headers: NO_STORE });
  } catch (e) {
    await giveBack(req);
    if (e instanceof SiteUnreadable) return NextResponse.json({ error: "page_unreadable", hint: "Your site didn't open just now, so there was nothing to check the draft against. Try again in a minute." }, { status: 422, headers: NO_STORE });
    return NextResponse.json({ error: "failed", hint: "That didn't work on our side. Try again in a moment." }, { status: 502, headers: NO_STORE });
  }
}
