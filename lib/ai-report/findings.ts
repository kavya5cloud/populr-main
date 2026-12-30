import { engine } from "./engines.ts";
import { linesNaming, namedInOrder, names, questionsFor, whereNamed } from "./read.ts";
import type { Answer, Brand, Brief, Page, PageRead } from "./types.ts";

// From answers to what the report says. Counting only: every number here can be checked against
// the saved answers, and every piece of advice comes with the count that caused it.

export type Tally = {
  brand: string;
  you: boolean;
  /** Answers that name it, out of `of`. */
  named: number;
  /** Answers where it is the first of the tracked names a reader meets. */
  first: number;
  /** Fewer than all of them: a question that already names a rival says nothing about that rival. */
  of: number;
};

export type Row = {
  question: string;
  group: string;
  /** One per AI, in the brief's order. null when that AI wasn't asked this one. */
  cells: ({ you: boolean; others: string[] } | null)[];
};

export type FoundPage = { url: string; title: string; host: string; answers: number; names: string[] };
export type Action = { title: string; why: string; todo: string[]; /** Questions to start with, one to a line. */ asks?: string[]; links?: FoundPage[] };

export type Findings = {
  engines: { id: string; name: string; about: string; searches: boolean; model: string; asked: number }[];
  total: number;
  questions: number;
  from: string;
  to: string;
  tally: Tally[];
  byEngine: { name: string; tally: Tally[] }[];
  byGroup: { name: string; tally: Tally[] }[];
  rows: Row[];
  /** Lists and comparisons an AI found that name a rival and not you, most used first. */
  missing: FoundPage[];
  /** Where the pages came from. */
  hosts: { host: string; answers: number; whose: string | null }[];
  /** `lists` are the comparisons among the pages read, and `you` how many of those name you. */
  pages: { found: number; read: number; lists: number; you: number };
  /** Answers that came with a search. */
  searched: number;
  /** A rival the searching AIs name and the others don't know: proof that pages can do it. */
  foundOnly: { brand: string; searched: Tally; memory: Tally } | null;
  quotes: { brand: string; question: string; engine: string; words: string }[];
  actions: Action[];
};

export const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const owns = (host: string, b: Brand) => Boolean(b.site) && (host === b.site || host.endsWith(`.${b.site}`));

/**
 * A page that compares products, going by its title and address.
 *
 * Most of what these AIs find is some product's own page, which mentions QuickBooks because it
 * works with QuickBooks. Nobody gets added to one of those by asking.
 */
export const isList = (p: Page) => /\b(best|top \d+|alternatives?|compare|comparison|compared|reviews?|competitors?|vs)\b/i.test(`${p.title} ${new URL(p.url).pathname}`.replace(/[^\w]+/g, " "));

/** Found for more than one answer first, then in the order they came up. Forty is plenty to read. */
export function pagesWorthReading(answers: Answer[], max = 40): Page[] {
  const seen = new Map<string, Page & { n: number }>();
  for (const a of answers) for (const p of a.pages) {
    const had = seen.get(p.url);
    if (had) { had.n++; had.title ||= p.title; } else seen.set(p.url, { ...p, n: 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n).slice(0, max).map(({ url, title }) => ({ url, title }));
}

function tallyOf(brief: Brief, answers: Answer[]): Tally[] {
  const brands = [brief.you, ...brief.rivals];
  const read = answers.map((a) => ({ a, order: namedInOrder(a.text, brands) }));
  return brands.map((b, i) => {
    const fair = read.filter(({ a }) => !names(a.question, b));
    return {
      brand: b.name, you: i === 0, of: fair.length,
      named: fair.filter((r) => r.order.includes(b.name)).length,
      first: fair.filter((r) => r.order[0] === b.name).length,
    };
  });
}

const share = (t: Tally) => (t.of ? t.named / t.of : 0);
/** Shares this close are a draw: ask again tomorrow and they could swap. */
const A_DRAW = 0.06;
/** The rivals level at the top, the one named first most often leading. Empty when none was named at all. */
export function leaders(tally: Tally[]): Tally[] {
  const rivals = tally.filter((t) => !t.you && t.named), top = Math.max(0, ...rivals.map(share));
  return rivals.filter((t) => top - share(t) <= A_DRAW).sort((a, b) => b.first - a.first || share(b) - share(a));
}
export const leader = (tally: Tally[]): Tally | null => leaders(tally)[0] ?? null;
export const yours = (tally: Tally[]) => tally.find((t) => t.you)!;

export function findings(brief: Brief, answers: Answer[], reads: PageRead[]): Findings {
  const brands = [brief.you, ...brief.rivals];
  // Only what the brief still asks: a question taken out of it leaves the report too.
  const asked = questionsFor(brief);
  const kept = answers.filter((a) => brief.ask.some((e) => e.engine === a.engine) && asked.some((q) => q.question === a.question));
  const order = new Map(asked.map((q, i) => [q.question, i]));
  kept.sort((a, b) => order.get(a.question)! - order.get(b.question)!);

  const used = brief.ask.map((e) => engine(e.engine)!).filter((e) => kept.some((a) => a.engine === e.id));
  const engines = used.map((e) => {
    const its = kept.filter((a) => a.engine === e.id);
    return { id: e.id, name: e.name, about: e.about, searches: e.searches, model: its[0].model, asked: its.length };
  });

  const rows: Row[] = asked.filter((q) => kept.some((a) => a.question === q.question)).map((q) => ({
    ...q,
    cells: used.map((e) => {
      const a = kept.find((x) => x.engine === e.id && x.question === q.question);
      if (!a) return null;
      const who = namedInOrder(a.text, brands.filter((b) => !names(q.question, b)));
      return { you: who.includes(brief.you.name), others: who.filter((n) => n !== brief.you.name) };
    }),
  }));

  const uses = new Map<string, number>(), hostUses = new Map<string, number>();
  for (const a of kept) {
    for (const p of a.pages) uses.set(p.url, (uses.get(p.url) ?? 0) + 1);
    for (const h of new Set(a.pages.map((p) => hostOf(p.url)))) hostUses.set(h, (hostUses.get(h) ?? 0) + 1);
  }
  const whose = (host: string) => brands.find((b) => owns(host, b))?.name ?? null;
  const known = reads.filter((r) => uses.has(r.url));
  const readable = known.filter((r) => r.names);
  // A rival's own page will never list you, so those are left out of the ones to go after.
  const lists = readable.filter((r) => !whose(hostOf(r.url)) && isList(r) && r.names!.length);
  const missing = lists
    .filter((r) => !r.names!.includes(brief.you.name))
    .map((r) => ({ url: r.url, title: r.title, host: hostOf(r.url), answers: uses.get(r.url)!, names: r.names! }))
    .sort((a, b) => b.answers - a.answers || b.names.length - a.names.length);

  const tally = tallyOf(brief, kept);
  const byGroup = brief.groups.map((g) => ({ name: g.name, tally: tallyOf(brief, kept.filter((a) => a.group === g.name)) })).filter((g) => g.tally[0].of);

  const top = leader(tally);
  const quotes = [brief.you, ...(top ? brief.rivals.filter((r) => r.name === top.brand) : [])].flatMap((b) => kept
    .filter((a) => !names(a.question, b))
    .flatMap((a) => linesNaming(a.text, b).map((words) => ({ brand: b.name, question: a.question, engine: used.find((e) => e.id === a.engine)!.name, words })))
    // A line that opens with the name is about it. "Do you use QuickBooks or Xero?" isn't.
    .filter((q) => q.words.length > 60 && whereNamed(q.words, b) !== -1 && whereNamed(q.words, b) < 12)
    .filter((q, i, all) => all.findIndex((o) => o.engine === q.engine) === i)
    .slice(0, 2));

  const bySearch = (yes: boolean) => tallyOf(brief, kept.filter((a) => engine(a.engine)!.searches === yes));
  const searched = bySearch(true), memory = bySearch(false);
  const foundOnly = searched.map((s, i) => ({ brand: s.brand, searched: s, memory: memory[i] }))
    .filter((x) => !x.searched.you && x.memory.of >= 10 && x.searched.named >= 3 && share(x.memory) < 0.1 && share(x.searched) - share(x.memory) >= 0.3)
    .sort((a, b) => share(b.searched) - share(a.searched))[0] ?? null;

  const f = {
    engines, foundOnly, total: kept.length, questions: rows.length,
    from: kept.map((a) => a.at).sort()[0] ?? "", to: kept.map((a) => a.at).sort().at(-1) ?? "",
    tally, byGroup, rows, missing, quotes,
    byEngine: used.map((e) => ({ name: e.name, tally: tallyOf(brief, kept.filter((a) => a.engine === e.id)) })),
    hosts: [...hostUses].map(([host, n]) => ({ host, answers: n, whose: whose(host) })).sort((a, b) => b.answers - a.answers || a.host.localeCompare(b.host)),
    pages: { found: uses.size, read: readable.length, lists: lists.length, you: lists.length - missing.length },
    searched: kept.filter((a) => a.pages.length).length,
  };
  return { ...f, actions: actionsFrom(brief, f) };
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What to do, most useful first. Nothing is suggested without the finding it answers. */
function actionsFrom(brief: Brief, f: Omit<Findings, "actions">): Action[] {
  const you = brief.you.name;
  const out: Action[] = [];

  if (f.missing.length) {
    out.push({
      title: "Get onto the lists the AIs already find",
      why: `Of the pages the AIs found and we could read, ${f.pages.lists} ${f.pages.lists === 1 ? "is a list or comparison" : "are lists or comparisons"} of tools like yours. ${you} is on ${f.pages.you || "none"} of them.`,
      todo: [
        "Write to the ones run by reviewers and magazines. Offer a free account, and three plain facts: who it is for, what it costs, and the one thing the others don't do.",
        "Some are written by a rival, who will say no. Write a list of your own instead, and be fair to everyone on it. Theirs are being found, so yours can be.",
      ],
      links: f.missing.slice(0, 5),
    });
  }

  // Where rivals are named and you are not, the widest gap first.
  const lost = f.rows
    .map((r) => ({ r, gap: r.cells.reduce((s, c) => s + (c && !c.you ? c.others.length : 0), 0) }))
    .filter((x) => x.gap > 0)
    .sort((a, b) => b.gap - a.gap);
  if (lost.length) {
    const groups = f.byGroup.filter((g) => (leader(g.tally)?.named ?? 0) > yours(g.tally).named)
      .sort((a, b) => (leader(b.tally)!.named - yours(b.tally).named) - (leader(a.tally)!.named - yours(a.tally).named));
    out.push({
      title: "Answer the questions you are losing, on your own site",
      why: `In ${n(lost.length, "question")} of ${f.questions}, an AI named a rival and not ${you}.${groups[0] ? ` The widest gap is in “${groups[0].name}”.` : ""}`,
      todo: [
        "Give each question its own page, with the question as the heading and the answer in the first two sentences.",
        lost.length > 1 ? "Start with these, where the most rivals are named:" : "Start with this one:",
      ],
      asks: lost.slice(0, 3).map((x) => x.r.question),
    });
  }

  const top = leader(f.tally);
  if (top && share(top) > share(yours(f.tally))) {
    out.push({
      title: `Publish an honest ${you} and ${top.brand} comparison`,
      why: `${top.brand} is in ${top.named} of ${n(top.of, "answer")}, and is the first name in ${top.first}, ${leaders(f.tally).length > 1 ? "more than anyone else" : "which makes it the one to beat"}.`,
      todo: [
        `Say plainly who should pick ${top.brand} and who should pick ${you}. A page that only praises you gives an AI nothing to use.`,
        "Put the prices side by side, with the date you checked them.",
      ],
    });
  }

  out.push({
    title: "Ask the same questions again in 30 days",
    why: "One report is a photograph. Only the same questions, asked again, show whether any of this worked.",
    todo: ["Keep the questions exactly as they are. Change them and the two reports can't be compared."],
  });
  return out;
}
