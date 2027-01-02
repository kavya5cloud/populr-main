import { generateText } from "@/lib/services/llm";
import { extractJson } from "@/lib/llm-json";
import { stems } from "./check";
import { allText, pageHead, type SiteRead } from "./site";
import { JUST_SAID } from "./types";

// The last read before anyone sees a draft.
//
// The other checks look for things the site never says. They can't see a true thing said about
// the wrong product: an article gave a cheesecake the brownies' four-day shelf life, and every
// word and number in that sentence was on the site. So each statement is matched to the line
// it came from, and one without a line is taken out.

export type Cut = { said: string; why: string };

/** Statements in a draft, each with where it sits, so it can be lifted out again. */
export function statements(text: string): { said: string; line: number }[] {
  return text.split("\n").flatMap((l, line) => {
    if (/^\s*#/.test(l)) return [];
    // "Rs. 500" is one thing. A full stop ends a sentence only when a new one starts after it.
    const parts = l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").match(/.+?(?:[.!?]["”’)]*(?=\s+["“‘(]?[\p{Lu}₹$€£])|$)/gu) ?? [];
    return parts.map((p) => ({ said: p.trim(), line })).filter((s) => s.said.split(/\s+/).length > 3 && !/\?["”’)]*$/.test(s.said));
  });
}

/** A price is often on its own line under the product. On its own it belongs to nothing, so short lines join the one above. */
function facts(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    const last = out.length - 1;
    if (line.length < 3) continue;
    if (last >= 0 && line.split(/\s+/).length <= 4 && out[last].length < 160) out[last] += ` | ${line}`;
    else out.push(line);
  }
  return [...new Set(out)].map((l) => l.slice(0, 320));
}

const numbers = (t: string) => new Set((t.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]/g, "")));

/** The lines on the site closest to what the draft says. The whole site is searched, not only the part the writer was shown. */
export function linesAbout(site: SiteRead, text: string, budget: number, shown = ""): string[] {
  const words = new Set(stems(text)), figures = numbers(text), lines = facts(allText(site)), picked = new Set<number>();
  const score = (l: string) => [...new Set(stems(l))].filter((s) => words.has(s)).length + 2 * [...numbers(l)].filter((n) => figures.has(n)).length;
  let left = budget;
  for (const { i, l } of lines.map((l, i) => ({ i, l, hits: score(l) })).filter((x) => x.hits && !(shown && shown.includes(x.l))).sort((a, b) => b.hits - a.hits || a.i - b.i)) {
    if (l.length > left) continue;
    picked.add(i); left -= l.length;
  }
  return lines.filter((_, i) => picked.has(i));
}

const SAYS_NO = /n['’]t\b|\b(?:no|not|never|without|cannot|none)\b/i;
/**
 * Whether one line of the site says this, near enough word for word.
 *
 * The checker is a model, and a busy evening's model struck out "one site and 25 actions a
 * month" with the site's own line in front of it. Where the words and the numbers are all in
 * one line, and neither or both of them say no, the line wins. A name that isn't in the line
 * never gets by: "we deliver every day to Mumbai" is one word away from the line about Pune.
 */
export function backedBy(said: string, lines: string[]): boolean {
  const words = [...new Set(stems(said))], figures = [...numbers(said)];
  const names = [...new Set((said.replace(/^\P{L}*\p{L}+/u, "").match(/(?<!\p{L})\p{Lu}[\p{L}\d]*/gu) ?? []).flatMap((n) => stems(n)))];
  if (words.length < 3) return false;
  return lines.some((l) => {
    const has = new Set(stems(l)), nums = numbers(l);
    // Two words of a long list may differ. In a short line one word is the difference.
    return words.filter((w) => has.has(w)).length / words.length >= (words.length >= 10 ? 0.8 : 0.85) && names.every((n) => has.has(n)) && figures.every((n) => nums.has(n)) && SAYS_NO.test(said) === SAYS_NO.test(l);
  });
}

/** "Ask whether the file is up to date." Nobody is claiming anything about the business. */
const ADVICE = /^(?:(?:when|before|after|if|once)\b[^,]{3,70},\s*)?(?:(?:so|then|also|first|next|finally|and),?\s+)?(?:you (?:should|might want to|may want to|need to)|ask|check|avoid|make sure|decide|think|look (?:at|for)|keep|write down|compare|consider|watch|remember|don['’]t|never|always|pay attention)\b/i;
/** Whether a line only tells the reader what to do. One that names the business, or has a number in it, is a claim. */
export const isAdvice = (said: string, brand: string) => ADVICE.test(said) && !/\d|[$€£₹]|\b(?:we|our|ours|us)\b/i.test(said) && !said.toLowerCase().includes(brand.toLowerCase());

const MONEY = /[$€£₹]\s?\d|\d\s?(?:usd|inr|eur|gbp)\b|\brs\.?\s?\d/i;
const ASKS_PRICE = /\b(?:pric(?:e|es|ing)|costs?|cheap(?:er)?|afford\w*|how much|plans?|free)\b/i;

/**
 * The part of the site one piece is written from: the lines about its subject, from every page
 * that was read, under the page they're on.
 *
 * The writer used to get the first lines of each page. Asked what a form builder's paid plan
 * adds, it had the menu and the slogan and never the plan, so it stopped at 240 words or filled
 * the gap itself. The checker then read a different selection and struck out true lines it
 * hadn't been shown. Both read this one now.
 */
export function factSheet(site: SiteRead, about: { title: string; quote?: { text: string; url: string }; search?: string }, budget: number): string {
  const topic = new Set(stems(`${about.title} ${about.quote?.text ?? ""} ${about.search ?? ""}`)), price = ASKS_PRICE.test(about.title);
  const pages = site.pages.map((p) => ({ p, head: pageHead(p), lines: facts(p.text) }));
  const seenIn = new Map<string, number>();
  for (const l of pages.flatMap((x) => x.lines)) for (const s of new Set(stems(l))) if (topic.has(s)) seenIn.set(s, (seenIn.get(s) ?? 0) + 1);
  // A word on every line of the site says little about which line to read.
  const hits = (l: string) => [...new Set(stems(l))].reduce((n, s) => n + (topic.has(s) ? 1 / Math.sqrt(seenIn.get(s) ?? 1) : 0), 0);

  const ranked = pages.flatMap(({ p, lines }, page) => {
    // By its address, not its title: a title carries the business's name and slogan on every page.
    const own = lines.map(hits), onTopic = stems(new URL(p.url).pathname.replace(/[^a-z]+/gi, " ")).some((s) => topic.has(s)) || (page > 0 && p.url === about.quote?.url);
    return lines.map((l, line) => ({
      page, line, size: l.length + 1,
      // The line before and after usually finish the thought, and a price sits under its name.
      score: own[line] + 0.5 * Math.max(own[line - 1] ?? 0, own[line + 1] ?? 0) + (onTopic ? 0.9 : 0) + (price && MONEY.test(l) ? 0.5 : 0) + (page === 0 && line < 6 ? 1 : 0) + (p.url === JUST_SAID ? 9 : 0),
    }));
  }).sort((a, b) => b.score - a.score || a.page - b.page || a.line - b.line);

  let left = budget - pages.reduce((n, x) => n + x.head.join("\n").length, 0);
  const kept = new Set<string>();
  for (const r of ranked) if (r.size <= left) { kept.add(`${r.page}:${r.line}`); left -= r.size; }
  return pages.map(({ head, lines }, i) => [...head, ...lines.filter((_, j) => kept.has(`${i}:${j}`))].join("\n")).join("\n\n");
}

/** The text without those statements, and without a heading left standing over nothing. */
export function without(text: string, cuts: { said: string; line: number }[]): string {
  const lines = text.split("\n").map((l, i) => {
    const here = cuts.filter((c) => c.line === i);
    if (!here.length) return l;
    const rest = here.reduce((t, c) => t.replace(c.said, ""), l).replace(/\s{2,}/g, " ").trim();
    return /^(?:[-*•]|\d+[.)])?$/.test(rest) ? null : rest;
  }).filter((l): l is string => l !== null);
  const kept = lines.filter((l, i) => !/^##+\s/.test(l) || lines.slice(i + 1).find((n) => n.trim())?.match(/^(?!#)/));
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Null when the check couldn't be made, which is not the same as finding nothing. */
export async function checkFacts(site: SiteRead, text: string, opts: { brand: string; signal?: AbortSignal; exempt?: RegExp; /** What the writer was shown. A checker shown less strikes out things that are true. */ sheet?: string }): Promise<{ text: string; cut: Cut[] } | null> {
  const said = statements(text).filter((s) => !opts.exempt?.test(s.said)).slice(0, 45);
  if (!said.length) return { text, cut: [] };
  const shown = opts.sheet ?? "", lines = linesAbout(site, text, shown ? 1_800 : 4_200, shown).map((l) => `- ${l}`);
  const r = await generateText({
    prompt: [
      `Check a draft written for ${opts.brand} against what its own website says.`, ``,
      `WEBSITE`, ...(shown ? [shown, ``] : []), ...lines, ``,
      `DRAFT`, ...said.map((s, i) => `${i + 1}. ${s.said}`), ``,
      `List the draft's statements that would mislead a buyer: ones that state a fact about ${opts.brand}, its products, prices, delivery, stock, rules or history that the website doesn't support, and ones that say what another company or its product does, costs or lacks when the website doesn't say it.`,
      `- Look hardest for a fact moved from one thing to another. If the site gives a shelf life for one product, the draft can't give it to a different product.`,
      `- Then look at every step, message, page, phone number and payment option the draft describes. If the website doesn't describe it, list it: a confirmation SMS nobody sends is a false statement.`,
      `- Also list a promise about how something tastes, performs or stays the same everywhere, when the site doesn't say it.`,
      `- Rewording is fine. Text in [square brackets] is fine. If the site says it in other words, or in several places put together, it is supported. Read the whole website above before listing anything.`,
      `- A shorter or less exact version of what the site says is supported. So is telling the reader to visit or try something the site has. List only what would be untrue.`,
      `- "about" says who the statement is about: "business" for ${opts.brand} and what it sells, "other" for another company, "general" for advice to the reader or how something works everywhere. General statements are fine, so leave them out.`,
      `Return ONLY JSON: {"unsupported":[{"n":number,"about":"business"|"other"|"general","why":"under 14 words, to the business owner"}]}. Use an empty list when everything holds.`,
    ].join("\n"),
    preferProvider: "groq", thinkBriefly: true, small: true, json: true, maxTokens: 1_000, temperature: 0, cacheSalt: "work:facts", signal: opts.signal,
  }).catch(() => null);
  if (!r?.ok) return null;
  let found: { n?: unknown; why?: unknown; about?: unknown }[];
  try { const d = extractJson<{ unsupported?: unknown }>(r.text).unsupported; if (!Array.isArray(d)) return null; found = d; } catch { return null; }
  const told = facts(allText(site));
  // How a thing works in general is not a claim about this business. It was struck out as one.
  const cuts = found.filter((f) => f?.about !== "general").flatMap((f) => { const s = said[Number(f?.n) - 1]; return s && !isAdvice(s.said, opts.brand) && !backedBy(s.said, told) ? [{ ...s, why: typeof f.why === "string" ? f.why.trim().slice(0, 120) : "" }] : []; });
  return { text: without(text, cuts), cut: cuts.map(({ said: s, why }) => ({ said: s, why })) };
}
