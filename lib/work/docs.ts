import { generateText } from "@/lib/services/llm";
import { generateLlmsTxt } from "@/lib/tools/llms-txt";
import { faultsIn, toConfirm, unfancy } from "./check";
import type { DocKind } from "./docs-kinds";
import { checkFacts } from "./facts";
import { allText, forPrompt, type SiteRead } from "./site";
import type { Work } from "./types";

// The company documents. Each used to be one line of instruction over a one-line summary, so
// "Competitor Analysis" was a model's memory of other companies. These are built from the
// site, and where the site is silent they say what is missing instead of filling it in.


const SHAPE: Record<Exclude<DocKind, "llms">, string> = {
  product: `Write the fact sheet a new employee would need. Sections: "What we sell" (each product or service by name, with its price where the site gives one), "Who buys it", "How to buy" (ordering, delivery, trial, areas served), "Rules" (returns, storage, terms the site states), "What the site doesn't say" (up to 5 facts a buyer would ask for that are missing).`,
  compet: `You haven't seen any competitor's site, so state no facts about them. Sections: "What we can point to" (up to 5 exact things on our site a buyer could compare, each with the line it comes from), "What to check on theirs" (for each competitor named below, 2 questions to look up on their site, chosen from what our site is strong or silent on), "Where we're quiet" (up to 3 things buyers compare that our site doesn't mention).`,
  voice: `Sections: "How we sound" (3 traits, each with one real line from the site that shows it), "Words we use" (8 words or phrases from the site), "Words to drop" (up to 6 stock phrases on the site that any competitor could say), "Before and after" (2 weak lines copied from the site, each rewritten to say something exact using facts from the site).`,
  strategy: `Write a plan for the next 4 weeks for a small team. Sections: "The one thing to be known for" (one sentence, from the site), "Week 1" to "Week 4" (two jobs each: what to make, where to put it, and which fact from the site it uses), "What to leave alone" (3 things not worth doing for this business, and why), "How to tell it's working" (3 things they can count themselves). Promise no results.`,
};

export async function writeDoc(site: SiteRead, kind: DocKind, opts: { brand: string; competitors?: string[]; signal?: AbortSignal }): Promise<Work | null> {
  if (kind === "llms") {
    const r = await generateLlmsTxt(site.url, { budgetMs: 12_000 }).catch(() => null);
    return r ? { text: `Save this as a file called llms.txt so it opens at ${new URL(site.url).origin}/llms.txt. It was made from ${r.pages} of your own pages.`, paste: r.content.trim(), confirm: [] } : null;
  }
  const r = await generateText({
    prompt: [
      `This is an internal document for ${opts.brand}, which owns ${site.domain}. Everything you know about them is what their own site says below.`, ``,
      forPrompt(site, 6_000), ``,
      kind === "compet" && opts.competitors?.length ? `COMPETITORS: ${opts.competitors.slice(0, 4).join(", ")}` : ``,
      SHAPE[kind], ``,
      `RULES`,
      `- Use only what the site says. Never invent a number, a price, a customer or a result.`,
      `- Exact words and names from the site. Cut any sentence that would be true of another business.`,
      `- Short lines. Each section starts with "## ". Lists use "- ". No tables, no bold, no introduction, no summary.`,
      `- Example businesses and sample screens on the site are illustrations, not customers.`,
      `Give only the document.`,
    ].filter(Boolean).join("\n"),
    preferProvider: "groq", thinkBriefly: true, maxTokens: 1_900, temperature: 0.4, cacheSalt: `work:doc:${kind}`, signal: opts.signal,
  }).catch(() => null);
  if (!r?.ok) return null;
  const text = unfancy(r.text).trim().replace(/^```\w*\n?|\n?```$/g, "").replace(/\*\*([^*]+)\*\*/g, "$1").trim();
  // A fact sheet is copied from, so each line has to be the site's. The others propose things.
  const read = kind === "product" || kind === "compet" ? await checkFacts(site, text, { brand: opts.brand, signal: opts.signal, exempt: /\b(?:not (?:listed|given|mentioned|stated)|doesn['’]t say|no )\b/i }) : { text, cut: [] };
  // Only invented figures are worth a warning here: a plan is allowed to propose things.
  const figures = faultsIn(text.replace(/\bweeks? \d\b/gi, ""), "articles", { site: `${allText(site)}\n${opts.brand}\n1 2 3 4 5 6 7 8 9 10`, brand: opts.brand }).filter((f) => f.kind === "figure" && !/week|day/i.test(f.said));
  const kept = read?.text ?? text;
  return { text: kept, confirm: kind === "strategy" ? [] : toConfirm(figures).filter((f) => kept.includes(f)), ...(read?.cut.length ? { cut: read.cut } : {}), ...(read ? {} : { unchecked: true }) };
}
