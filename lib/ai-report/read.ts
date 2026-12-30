import type { Answer, Brand, Brief } from "./types.ts";

// Reading an answer: who it names, and who it names first.
//
// Plain matching, never a second AI asked "was this company mentioned?". Anyone holding the
// answer can check the count by eye, and that is what a customer paying for it will do.

/** What a person reads: link addresses, bare addresses and source marks taken out. */
export function visible(text: string): string {
  return (text || "")
    .replace(/【[^】]*】/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b(?:[a-z0-9-]+\.)+(?:com|io|ai|co|net|org|app|in|dev|uk)\b(?:\/\S*)?/g, " ")
    .replace(/[*_`#]+/g, "");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where a brand first appears, or -1. Whole names only: "purchaser" doesn't name Chaser. */
export function whereNamed(text: string, brand: Brand): number {
  let first = -1;
  for (const name of [brand.name, ...(brand.also ?? [])]) {
    const pattern = escape(name.trim()).replace(/\s+/g, "\\s+");
    const at = text.search(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, brand.exactCase ? "u" : "iu"));
    if (at !== -1 && (first === -1 || at < first)) first = at;
  }
  return first;
}

export const names = (text: string, brand: Brand) => whereNamed(text, brand) !== -1;

/** Everyone tracked who is in the answer, in the order a reader meets them. */
export function namedInOrder(answer: string, brands: Brand[]): string[] {
  const text = visible(answer);
  return brands
    .map((b) => ({ name: b.name, at: whereNamed(text, b) }))
    .filter((b) => b.at !== -1)
    .sort((a, b) => a.at - b.at)
    .map((b) => b.name);
}

/** The sentences and table rows a brand is named in, cut to a length that can be quoted. */
export function linesNaming(answer: string, brand: Brand, max = 220): string[] {
  return visible(answer).split(/\n+|(?<=[.!?])\s+/)
    .map((l) => l.replace(/\s*\|\s*/g, " · ").replace(/^[\s·•\d.)-]+|[\s·]+$/g, "").replace(/\s+/g, " "))
    .filter((l) => names(l, brand))
    .map((l) => (l.length <= max ? l : l.slice(0, max).replace(/\s+\S*$/, "") + "…"));
}

/**
 * What's wrong with a brief. Nothing may be asked until this is empty.
 *
 * A question holding the company's own name measures nothing: any AI will talk about a name it
 * has just been given.
 */
export function briefProblems(brief: Brief): string[] {
  const all = brief.groups.flatMap((g) => g.questions);
  const out = all.filter((q) => names(q, brief.you)).map((q) => `This question names ${brief.you.name}: "${q}"`);
  const seen = new Set<string>();
  for (const q of all) {
    if (seen.has(q)) out.push(`Asked twice: "${q}"`);
    seen.add(q);
  }
  if (!all.length) out.push("There are no questions.");
  if (!brief.rivals.length) out.push("There are no rivals to compare with.");
  return out;
}

/** The questions one AI is asked, in order. */
export function questionsFor(brief: Brief, perGroup?: number): { group: string; question: string }[] {
  return brief.groups.flatMap((g) => g.questions.slice(0, perGroup).map((question) => ({ group: g.name, question })));
}

/**
 * Names that keep coming up and aren't in the brief, for whoever is writing it.
 *
 * Bold text and the first cell of a table row are where these AIs put product names. Some of
 * what this finds is only a bold phrase, so it is printed for a person and never in the report.
 */
export function othersNamed(answers: Answer[], known: Brand[], atLeast = 3): { name: string; answers: number }[] {
  const count = new Map<string, number>();
  for (const a of answers) {
    const here = new Set<string>();
    for (const m of a.text.matchAll(/\*\*([^*\n|]{2,32})\*\*|^\|\s*([^|\n*]{2,32}?)\s*\|/gm)) {
      const name = (m[1] ?? m[2]).replace(/[:.]+$/, "").trim();
      if (/^[A-Z0-9]/.test(name) && name.split(/\s+/).length <= 3 && !known.some((b) => names(name, b))) here.add(name);
    }
    for (const n of here) count.set(n, (count.get(n) ?? 0) + 1);
  }
  return [...count].filter(([, n]) => n >= atLeast).map(([name, n]) => ({ name, answers: n })).sort((a, b) => b.answers - a.answers);
}
