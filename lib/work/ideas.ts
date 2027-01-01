import { generateText } from "@/lib/services/llm";
import { extractJson } from "@/lib/llm-json";
import { figuresNotIn } from "@/lib/ugc/claims";
import { slopIn } from "@/lib/ugc/slop";
import { stems, support, unfancy } from "./check";
import { allText, forPrompt, pageSaying, recruits, type SiteRead } from "./site";
import { WRITERS, type Job, type Skip, type Writer } from "./types";

// Ideas for the agents that write. The model proposes, and each idea has to bring the line on
// the site it came from. No line, or a line that isn't there, and the idea is dropped: that one
// check removes everything that would fit any business.

type Raw = { profile?: unknown; ideas?: { agent?: string; title?: string; quote?: string; why?: string; search?: string }[]; skip?: { agent?: string; why?: string }[] };

const PER_AGENT = 2;

/** Hacker News is for people who build software. Everyone else is only embarrassed there. */
const SOFTWARE = /\b(api|sdk|open[- ]source|github|developers?|self[- ]host(?:ed|ing)?|command line|cli|npm|integrations?|webhooks?|script tag|javascript|python|mcp|saas|software)\b/gi;
export const isSoftware = (text: string) => new Set((text.match(SOFTWARE) ?? []).map((m) => m.toLowerCase())).size >= 3;

/** Characters of the site a prompt carries. About 1,500 tokens: the free AI allowance is 8,000 a minute for everyone. */
const SITE_CHARS = 5_800;

const PROFILE = `"profile":{"name":"business name","oneLiner":"what it sells and where, one plain sentence","audience":"who buys it, under 12 words","positioning":"what makes it different according to the site, 2 sentences","competitors":["3 or 4 real businesses its buyers would also consider"],"voice":"3 adjectives","description":"3 plain sentences: what they sell, who buys it, one concrete detail"}`;

export function ideasPrompt(site: SiteRead, writers: Writer[], opts: { avoid?: string[]; about?: string; profile?: boolean; insist?: boolean } = {}): string {
  const avoid = opts.avoid ?? [];
  return [
    `You plan marketing for the business that owns ${site.domain}${site.pages[0].title ? ` ("${site.pages[0].title}")` : ``}. Everything you know about it is what its own site says below. If the site shows a made-up shop or a sample screen to explain a product, the business is the one selling the product, not the sample.`,
    opts.about ? `The owner says: "${opts.about.slice(0, 300)}"` : ``,
    ``,
    forPrompt(site, SITE_CHARS),
    ``,
    `Give ${PER_AGENT} ideas for each of these, unless it is a bad place for this business:`,
    writers.includes("ugc") ? `- ugc: a short video someone films on a phone. Name exactly what is in the shot.` : ``,
    writers.includes("x") ? `- x: one short post.` : ``,
    writers.includes("linkedin") ? `- linkedin: a post by the owner. Good for selling to other businesses, or for a decision they made and why.` : ``,
    writers.includes("outreach") ? `- outreach: a first email to a stranger at one kind of business that would buy this. The title starts "Email", names that kind of business, then the problem of theirs this solves. "search" is 2 to 5 plain words that find such businesses, with the trade and a place if the site names one. Only for selling to other businesses: if the buyers are the public, skip it.` : ``,
    writers.includes("reddit") ? `- reddit: a question people really ask there that this business can answer from what it knows. The title is the question itself. "search" is 2 to 4 plain words to find people asking it, never the business's name.` : ``,
    writers.includes("articles") ? `- articles: a page that answers a question a buyer has just before buying. The title is that question, or "X price in Y", as a person would say it, and the site above has to hold the answer. Use "X vs Y" only when the quote itself compares the two.` : ``,
    writers.includes("hn") ? `- hn: something developers would argue about: a technical choice on the site and its cost.` : ``,
    ``,
    `RULES`,
    `- "title" is 5 to 12 plain words and names a real product, price, place, step or offer from the site. If the title would still work for a competitor, it is wrong.`,
    `- "quote" is copied word for word from the site above, 4 to 25 words, and is the reason for the idea. Never change a word of it. Use a different quote for every idea.`,
    `- "why" is one short sentence to the owner about their buyer, starting with "People" or "Buyers" or "Someone". For the knife sharpener: "People think sharper always means duller sooner." No promises about results.`,
    `- Never suggest a case study, a testimonial, a customer story, an unboxing, a giveaway, an influencer or a poll.`,
    `- Example businesses, sample screens and demo data on the site are illustrations, not customers. Never use them.`,
    `- The business speaks as the one that makes and sells it, never as somebody who chose or tried it. Never say it improves, increases or ensures something unless the quote says exactly that.`,
    `- Plain words. No "leverage", "engage", "showcase", "highlight", "boost", "elevate".`,
    opts.insist ? `- The owner has asked for these places, so give ideas for every one of them.` : `- If one of these places suits this business badly, give no ideas for it and put it in "skip" with an honest reason of under 15 words.`,
    avoid.length ? `- They have already had these, so give different ones: ${avoid.slice(0, 16).join(" / ")}` : ``,
    ``,
    `GOOD TITLES, for a knife sharpener in Leeds. ugc: "Slice a tomato before and after the wet stone". x: "Why we sharpen at 15 degrees, not 20". linkedin: "Why we turn away serrated knives". outreach: "Email restaurant kitchens about knives going blunt mid-week", with the search "restaurants in Leeds". reddit: "How often should kitchen knives be sharpened?". articles: "Knife sharpening cost in Leeds". Write yours about this business, in that plain way.`,
    ``,
    opts.profile ? `First describe the business in "profile". Use only what the site says; never invent a number, a customer or an award.` : ``,
    `Return ONLY JSON: {${opts.profile ? `${PROFILE},` : ``}"ideas":[{"agent":string,"title":string,"quote":string,"why":string,"search":string (reddit and outreach only)}],"skip":[{"agent":string,"why":string}]}`,
  ].filter(Boolean).join("\n");
}

const tidy = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const VAGUE = /\b(case stud(?:y|ies)|testimonials?|success stor(?:y|ies)|customer stor(?:y|ies)|giveaway|influencers?|poll|leverag\w*|engag\w*|showcas\w*|highlight\w*|promot\w*|boost\w*|attract\w*|thought leadership|trending|unboxing|presence|appeals?|search intent|quality focus|awareness|fuel(?:s|led|ling)?|missions?|journeys?|passions?|humble|growth|limited[- ]time|hurry|last chance|today only|solutions?)\b/i;

/** Strangers at home. A cold email goes to a business that could buy, never to the public or to people who already did. */
const PRIVATE = /\b(?:customers?|shoppers?|families|parents|consumers?|subscribers?|followers?|homeowners?|students?|friends|(?:your|our) (?:list|clients?|users?))\b/i;

const COMPARES = /\b(?:vs\.?|versus|compared (?:to|with)|(?:cheaper|better|faster|easier|safer|simpler) than|alternatives? to)(?=\s|$)/i;
const PRICED = /\b(?:pric(?:e|es|ing)|costs?|cheap(?:er|est)?|how much)\b/i;
/**
 * A question the site can't answer. "Is it cheaper than Google Analytics 4?" was quoted against a
 * line about subscribers, and the article said yes. Google Analytics is free.
 */
export function unanswerable(title: string, quote: string, told: string, own: string): boolean {
  if (COMPARES.test(title)) {
    // Each side of it is the business itself, or somebody the quote talks about.
    const said = quote.toLowerCase(), us = own.toLowerCase();
    const known = (side: string) => {
      const names = (side.match(/\b\p{Lu}[\p{L}\d.]+/gu) ?? []).filter((w) => !/^(?:Is|Are|Does|Do|Which|What|Why|How|Can|Should|The|For|And|Or|Better|Best)$/.test(w));
      return names.length ? names.some((w) => us.includes(w.toLowerCase()) || said.includes(w.toLowerCase())) : stems(side).some((w) => said.includes(w));
    };
    if (!title.replace(/:.*$/, "").split(COMPARES).every(known)) return true;
    if (/\bcheap(?:er)?\b/i.test(title) && !/[$€£₹]|\bfree\b|\bcheap|\bprice|\bcost/i.test(quote)) return true;
  }
  return PRICED.test(title) && !/[$€£₹]\s?\d|\d\s?(?:usd|inr|eur|gbp)\b|\brs\.?\s?\d|\bfree\b/i.test(told);
}

/** The ideas that hold up: real quote, no invented number, nothing said twice. */
export function keepReal(raw: Raw, site: SiteRead, writers: Writer[], avoid: string[] = []): { jobs: Job[]; skipped: Skip[] } {
  const told = allText(site), jobs: Job[] = [];
  const used = new Set(avoid.map((a) => a.toLowerCase())), quoted = new Set<string>(), spare: Job[] = [];
  for (const i of Array.isArray(raw.ideas) ? raw.ideas : []) {
    if (!i || typeof i !== "object") continue;
    const agent = writers.find((w) => w === i.agent);
    const title = tidy(i.title, 120).replace(/[.]$/, ""), quote = tidy(i.quote, 260).replace(/^["“]|["”]$/g, "");
    // The model describes its own cleverness when asked why. Only keep a reason said to the owner.
    // A reason in marketing words is no reason. The quote says enough by itself.
    const reason = tidy(i.why, 160), why = VAGUE.test(reason) || slopIn(reason) || /^(?:targets?|shows?|explains?|demonstrates?|helps?|provides?|sparks?|stimulates?|addresses|appeals|matches|guides?|offers?|answers a quick)\b/i.test(reason) ? "" : reason;
    if (!agent || title.split(" ").length < 3 || used.has(title.toLowerCase()) || jobs.filter((j) => j.agent === agent).length >= PER_AGENT) continue;
    const page = pageSaying(site, quote);
    // For a post in the business's own voice, a title made mostly of words the site never uses is
    // the model's opinion: "Expanding to 30 cities improves supply chain efficiency".
    if ((agent === "x" || agent === "linkedin" || agent === "hn") && support(title, told) < 0.5) continue;
    // "I chose this tool" is a customer talking, and "improves rankings" is a result nobody measured.
    const claim = title.match(/\b(improv|increas|ensur|guarantee|driv|sav|reduc)(?:e|es|ed|ing|s)?\b/i)?.[1];
    if (/\b(?:I|we) (?:chose|switched|tried|picked|bought)\b/i.test(title) || (claim && !quote.toLowerCase().includes(claim.toLowerCase()))) continue;
    if ((agent === "articles" || agent === "reddit") && unanswerable(title, quote, told, `${site.domain} ${site.pages[0]?.title ?? ""}`)) continue;
    if (agent === "outreach" && PRIVATE.test(title.split(/\babout\b/i)[0])) continue;
    if (!page || quote.split(" ").length < 4 || VAGUE.test(title) || slopIn(title) || figuresNotIn(`${title} ${why}`, told).length) continue;
    // What a business says to its creators or its staff is no reason for a customer to buy.
    if (agent === "outreach" && recruits(page.url)) continue;
    const search = agent === "reddit" || agent === "outreach" ? tidy(i.search, 50).replace(/["?]/g, "") : "";
    const job: Job = { id: `idea:${agent}:${jobs.filter((j) => j.agent === agent).length}`, agent, title, why, quote: { text: quote, url: page.url }, ...(search ? { search } : {}) };
    // Three ideas off one line are one idea.
    if (quoted.has(quote.toLowerCase())) { spare.push(job); continue; }
    used.add(title.toLowerCase()); quoted.add(quote.toLowerCase()); jobs.push(job);
  }
  // Unless it leaves someone with nothing to do. Articles and Reddit come last in the answer, so
  // on a site with few good lines they were the ones that went without.
  for (const s of spare) if (!jobs.some((j) => j.agent === s.agent) && jobs.filter((j) => j.quote?.text.toLowerCase() === s.quote!.text.toLowerCase()).length < 2) jobs.push(s);
  const skipped = (Array.isArray(raw.skip) ? raw.skip : []).flatMap((s) => {
    if (!s || typeof s !== "object") return [];
    const agent = writers.find((w) => w === s.agent), why = tidy(s.why, 140);
    return agent && why && !jobs.some((j) => j.agent === agent) ? [{ agent, why }] : [];
  });
  return { jobs, skipped };
}

export type Ideas = { jobs: Job[]; skipped: Skip[]; /** As the model wrote it, for normalizeProfile. */ profile?: unknown; missing?: "busy" | "no_text" };

export async function ideasFor(site: SiteRead, opts: { avoid?: string[]; about?: string; profile?: boolean; signal?: AbortSignal; salt?: string; /** One agent at work, not the whole board. */ only?: Writer[]; /** They want it there whatever we think of the place. */ insist?: boolean } = {}): Promise<Ideas> {
  const told = allText(site);
  const software = isSoftware(told);
  const skipped: Skip[] = software ? [] : [{ agent: "hn", why: "It's for people who build software. Your customers aren't there." }];
  const thin = `${told}${opts.about ?? ""}`.replace(/\s/g, "").length < 120;
  if (thin) return { jobs: [], skipped, missing: "no_text" };
  const writers = (opts.only ?? WRITERS).filter((w) => w !== "hn" || software);
  const r = await generateText({
    prompt: ideasPrompt(site, writers, opts), preferProvider: "groq", thinkBriefly: true, json: true, maxTokens: opts.only ? 900 : opts.profile ? 2_850 : 2_450, temperature: 0.5,
    cacheSalt: `work:${opts.salt ?? ""}`, signal: opts.signal,
  }).catch(() => null);
  if (!r?.ok) return { jobs: [], skipped, missing: "busy" };
  try {
    const raw = extractJson<Raw>(unfancy(r.text)), kept = keepReal(raw, site, writers, opts.avoid);
    return { jobs: kept.jobs, ...(raw.profile ? { profile: raw.profile } : {}), skipped: [...skipped, ...kept.skipped], ...(kept.jobs.length ? {} : { missing: "busy" as const }) };
  } catch (e) {
    console.warn(JSON.stringify({ event: "work_ideas_unreadable", domain: site.domain, provider: r.provider, chars: r.text.length, error: String(e).slice(0, 160) }));
    return { jobs: [], skipped, missing: "busy" };
  }
}
