import { NextRequest, NextResponse } from "next/server";
import { usageRepo } from "@/lib/billing/usage-store";
import { siteFrom } from "@/lib/check/checks";
import { BUYERS, marketPrompt, readMarket, sendBuyer, typedPage, type Market, type Receipt, type Sale } from "@/lib/lost-sales/shop";
import { receiptStore } from "@/lib/lost-sales/store";
import { extractJson } from "@/lib/llm-json";
import { generateText, siteText } from "@/lib/services/llm";
import { giveBack, rateLimit, requestKey } from "@/lib/throttle";

export const runtime = "nodejs";
export const maxDuration = 60;

// POST /api/lost-sales { url } — sends ten AI buyers shopping for what a website sells, and
// answers a line at a time as each one pays: { market }, then { sale } for each, then { receipt }.
//
// Public, and every run costs about eleven AI calls, so: a website shopped for today reuses its
// receipt, each visitor gets a few a day, and there is a number for everybody together. A link
// that takes off should stop politely, not spend the month's money in an afternoon.

const FRESH_MS = 24 * 60 * 60_000;
// Roomy, because Indian mobile networks put many phones behind one address.
const PER_VISITOR = 12;
const EVERYBODY_A_DAY = 500;
const AT_ONCE = 5;
const DAY_MS = 24 * 60 * 60_000;
// Sarvam's first plan takes 60 questions a minute and a run asks eleven, so four runs leave room
// for a second try and for the rest of Populr. Past that people wait their turn. Without this the
// buyers of everyone who arrived in a busy minute would fail together.
const aMinute = () => Math.max(1, Number(process.env.LOST_SALES_A_MINUTE) || 4);
const NO_STORE = { "Cache-Control": "no-store" };
const no = (status: number, error: string, message: string) => NextResponse.json({ error, message }, { status, headers: NO_STORE });

async function marketFor(site: { domain: string; url: string }, sells: string): Promise<Market | "unreadable" | null> {
  const read = sells ? null : await siteText(site.url).catch(() => null);
  const page = sells ? typedPage(site.domain, sells) : read;
  if (!page || (!sells && page.replace(/\s/g, "").length < 120)) return "unreadable";
  // Sarvam first: Groq's free allowance is what writes for signed-in people. Twice, because now and
  // then a model names the company in one buyer too many.
  for (const salt of ["a", "b"]) {
    const r = await generateText({ prompt: marketPrompt(site.domain, page), preferProvider: "sarvam", thinkBriefly: true, json: true, maxTokens: 2_200, temperature: 0.7, cacheSalt: `lost-sales:${salt}` }).catch(() => null);
    if (!r?.ok) continue;
    try {
      const m = readMarket(extractJson(r.text), site.domain, page);
      if (m) return m;
    } catch { /* not JSON: ask again */ }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { url?: unknown; sells?: unknown };
  const site = siteFrom(typeof body.url === "string" ? body.url.slice(0, 300) : "");
  if (!site) return no(400, "bad_url", "Enter a website address, like example.com.");

  const sells = typeof body.sells === "string" ? body.sells.replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const store = receiptStore();
  const had = await store.get(site.domain).catch(() => null);
  const fresh = had && Date.now() - had.at < FRESH_MS ? had : null;
  if (!fresh) {
    const visitor = `lost-sales:${requestKey(req.headers)}`, now = new Date().toISOString();
    if (!rateLimit(visitor, PER_VISITOR, DAY_MS).allowed) return no(429, "rate_limited", "That's enough shopping for one day. Come back tomorrow for more.");
    if ((await usageRepo().add("lost-sales:minute", now.slice(0, 16), 1).catch(() => 0)) > aMinute()) {
      giveBack(visitor, PER_VISITOR, DAY_MS); // waiting shouldn't cost them one of theirs
      return NextResponse.json({ error: "queue", wait: 61 - Number(now.slice(17, 19)), message: "There's a queue. Try again in a minute." }, { status: 503, headers: NO_STORE });
    }
    const today = await usageRepo().add("lost-sales", now.slice(0, 10), 1).catch(() => 0);
    if (today > EVERYBODY_A_DAY) return no(429, "closed", "The buyers have gone home for today. They're back tomorrow.");
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const say = (o: unknown) => { if (open) try { controller.enqueue(encoder.encode(`${JSON.stringify(o)}\n`)); } catch { open = false; } };
      try {
        if (fresh) return say({ receipt: fresh });
        const market = await marketFor(site, sells);
        if (market === "unreadable") return say({ ask: "sells" });
        if (!market) return say({ error: "We couldn't work out who buys from this website. Try again in a minute." });
        say({ market: { brand: market.brand, sells: market.sells, currency: market.currency, buyers: market.buyers } });

        const sales: (Sale | null)[] = Array(BUYERS).fill(null);
        let next = 0, model = "";
        await Promise.all(Array.from({ length: AT_ONCE }, async () => {
          while (next < BUYERS) {
            const i = next++, r = await sendBuyer(market.buyers[i], market, site.domain);
            if (r) { sales[i] = r.sale; model = r.model; }
            say({ i, sale: r?.sale ?? null });
          }
        }));
        const paid = sales.filter((s) => s !== null);
        if (paid.length < BUYERS * 0.7) return say({ error: "Too many buyers walked out without deciding. Try again in a minute." });
        const receipt: Receipt = { domain: site.domain, brand: market.brand, sells: market.sells, currency: market.currency, sales: paid, model, at: Date.now(), ...(sells ? { typed: true as const } : {}) };
        // Anyone can type anything about anyone, so only a receipt read off the website itself is shared.
        if (!sells) await store.save(receipt).catch(() => undefined);
        say({ receipt });
      } catch (e) {
        console.warn(JSON.stringify({ event: "lost_sales_failed", domain: site.domain, error: String(e).slice(0, 160) }));
        say({ error: "Something went wrong on our side. Try again in a minute." });
      } finally {
        if (open) controller.close();
      }
    },
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8" } });
}
