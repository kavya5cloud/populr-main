import { generateText } from "@/lib/services/llm";
import { extractJson } from "@/lib/llm-json";
import { stems } from "./check";
import { allText, type SiteRead } from "./site";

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
function facts(site: SiteRead): string[] {
  const out: string[] = [];
  for (const page of allText(site).split("\n").map((l) => l.trim())) {
    const last = out.length - 1;
    if (page.length < 3) continue;
    if (last >= 0 && page.split(/\s+/).length <= 4 && out[last].length < 160) out[last] += ` | ${page}`;
    else out.push(page);
  }
  return [...new Set(out)].map((l) => l.slice(0, 320));
}

const numbers = (t: string) => new Set((t.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]/g, "")));

/** The lines on the site closest to what the draft says. The whole site is searched, not only the part the writer was shown. */
export function linesAbout(site: SiteRead, text: string, budget: number): string[] {
  const words = new Set(stems(text)), figures = numbers(text), lines = facts(site), picked = new Set<number>();
  const score = (l: string) => [...new Set(stems(l))].filter((s) => words.has(s)).length + 2 * [...numbers(l)].filter((n) => figures.has(n)).length;
  let left = budget;
  for (const { i, l } of lines.map((l, i) => ({ i, l, hits: score(l) })).filter((x) => x.hits).sort((a, b) => b.hits - a.hits || a.i - b.i)) {
    if (l.length > left) continue;
    picked.add(i); left -= l.length;
  }
  return lines.filter((_, i) => picked.has(i));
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
export async function checkFacts(site: SiteRead, text: string, opts: { brand: string; signal?: AbortSignal; exempt?: RegExp }): Promise<{ text: string; cut: Cut[] } | null> {
  const said = statements(text).filter((s) => !opts.exempt?.test(s.said)).slice(0, 45);
  if (!said.length) return { text, cut: [] };
  const r = await generateText({
    prompt: [
      `Check a draft written for ${opts.brand} against what its own website says.`, ``,
      `WEBSITE`, ...linesAbout(site, text, 4_200).map((l) => `- ${l}`), ``,
      `DRAFT`, ...said.map((s, i) => `${i + 1}. ${s.said}`), ``,
      `List the draft's statements that would mislead a buyer: ones that state a fact about ${opts.brand}, its products, prices, delivery, stock, rules or history that the website doesn't support.`,
      `- Look hardest for a fact moved from one thing to another. If the site gives a shelf life for one product, the draft can't give it to a different product.`,
      `- Then look at every step, message, page, phone number and payment option the draft describes. If the website doesn't describe it, list it: a confirmation SMS nobody sends is a false statement.`,
      `- Also list a promise about how something tastes, performs or stays the same everywhere, when the site doesn't say it.`,
      `- Rewording is fine. General advice to the reader is fine. Text in [square brackets] is fine. If the site says it in other words, it is supported.`,
      `Return ONLY JSON: {"unsupported":[{"n":number,"why":"under 14 words, to the business owner"}]}. Use an empty list when everything holds.`,
    ].join("\n"),
    preferProvider: "groq", thinkBriefly: true, json: true, maxTokens: 1_100, temperature: 0, cacheSalt: "work:facts", signal: opts.signal,
  }).catch(() => null);
  if (!r?.ok) return null;
  let found: { n?: unknown; why?: unknown }[];
  try { const d = extractJson<{ unsupported?: unknown }>(r.text).unsupported; if (!Array.isArray(d)) return null; found = d; } catch { return null; }
  const cuts = found.flatMap((f) => { const s = said[Number(f?.n) - 1]; return s ? [{ ...s, why: typeof f.why === "string" ? f.why.trim().slice(0, 120) : "" }] : []; });
  return { text: without(text, cuts), cut: cuts.map(({ said: s, why }) => ({ said: s, why })) };
}
