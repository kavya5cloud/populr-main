import { generateText } from "@/lib/services/llm";
import { routeGeneration } from "@/lib/services/model-router";
import { plain } from "@/lib/ugc/slop";
import { language, isEnglish, languageCode } from "@/lib/i18n/languages";
import { withoutBackstage } from "./backstage";
import { faultsIn, pretendsIn, SHORT_ARTICLE, toConfirm, type Fault, unfancy } from "./check";
import { coldEmail, mailLink } from "./email";
import { checkFacts, factSheet, statements, without } from "./facts";
import { allText, fromOwner, recruits, whose, type SiteRead } from "./site";
import type { Job, Work, Writer } from "./types";

// The finished piece: written from the pages that matter, read back against the site, sent
// back once with its faults listed, and whatever is still unproven handed to the owner by name.

const LIMIT = /(?:n['’]t|\bnot) (?:yet )?(?:support|available|handle|integrate|(?:work|run) (?:on|with|in|offline))\b|(?:n['’]t|\bnot|\bno)\b[^.?!]{1,60}\byet\b|\bcoming soon\b|\bon (?:the|our) roadmap\b|\b(?:in|public|private|closed|open) beta\b|\bonly (?:works|runs|supports|available)\b/i;
/** Someone else's limit, or an instruction to the reader. Neither is ours to admit to. */
const NOT_OURS = /^(?:do not|don['’]t)\b|\b(?:other|others|another|most|unlike|competitors?|they|their|you|your)\b|\?$/i;

/**
 * Something the site says the product doesn't do yet, in its own words, or null.
 *
 * Looked up here and not asked for. The Hacker News form used to end "and what it doesn't do yet
 * if the site says so", and on a site with no such line the model answered the "if" in the post.
 * A form should only ask for what is there: decide the "if" in code, then ask or don't.
 */
export const statedLimit = (site: SiteRead): string | null =>
  allText(site).split(/\n+|(?<=[.!?])\s+/).map((l) => l.trim()).find((l) => l.length <= 240 && l.split(/\s+/).length >= 4 && LIMIT.test(l) && !NOT_OURS.test(l)) ?? null;

const SHAPE: Record<Exclude<Writer, "ugc">, (brand: string, limit: string | null) => string> = {
  x: () => `One post for X, 120 to 260 characters, 2 to 4 short sentences. First the most surprising true detail, then the reason behind it or what it means for someone buying, using a second fact from the site. It should sound like a person at the counter with an opinion about their work, not a label on a packet. No hashtags, no emoji, no link. For a knife sharpener, a good one is: "We sharpen at 15 degrees. 20 lasts longer, but you feel 15 on a ripe tomato. Bring one knife and try both."`,
  linkedin: (b) => `A LinkedIn post from ${b}, 90 to 150 words, as "we". The first line is one concrete fact or decision, not a question and not an announcement. Then how it works and why it's done that way, in short paragraphs. End on a plain sentence, with no call to action. Pick one subject and stay on it: this is not a tour of everything they sell. No hashtags, no emoji, no headings.`,
  instagram: (b) => `A caption for an Instagram post from ${b}, 35 to 70 words, as "we". The first line is under 60 characters and names one exact thing: a product, a price, a step or a place. Then 2 or 3 short sentences on how it's made, what it does or who it's for. End with one plain sentence saying where to find it. No hashtags, no emoji, no link.`,
  facebook: (b) => `A Facebook post from ${b}'s page to people who already follow it, 45 to 90 words, as "we", the way the owner would tell a regular. Start with one exact thing from the site, then what it means for them in everyday words, in 2 or 3 short paragraphs. End with a real question about how they do it themselves. No hashtags, no emoji, no link.`,
  outreach: (b) => `Two emails from ${b} to someone at the kind of business named in the title. They have never heard of ${b} and didn't ask to be written to. First line: "Subject: " and 3 to 6 plain words about their problem. Then "Hi [first name]," on its own line. Then 50 to 85 words in 2 or 3 short paragraphs. Start by asking about the problem, because you don't know that they have it. Then the one thing ${b} does about it, with an exact detail from the site. End with one easy question that can be answered in a few words. Then a line with only "---". Then the second email, 20 to 40 words, for when there is no answer: one different fact from the site and one question, with no "just checking in" and no "following up". If the site speaks to more than one kind of reader, use only what is meant for the kind in the title. You know nothing about the reader, so state nothing about them and never say you saw, read or liked anything of theirs. No sign-off, no links, no emoji. For a knife sharpener writing to restaurants, a good first one is: "Do your knives last until Friday? We sharpen at 15 degrees, which you can feel on a ripe tomato. We collect on Monday and they're back before Tuesday lunch. Who looks after the knives in your kitchen?"`,
  reddit: (b) => `A reply on Reddit to the question in the title, 80 to 150 words in 2 or 3 short paragraphs. The first sentence says who is writing: "I work at ${b}, so take this with that in mind." Then answer the question so it helps someone who never buys from ${b}: what to look for, what to ask, what to avoid. Mention ${b} at most once more, and only where it answers the question. Never write as a customer. No links, no headings, no "hope this helps".`,
  articles: (b) => `A page for ${b}'s own site that answers what the title says, 550 to 700 words. Start with "# " and the title. The first paragraph answers the question outright in two or three sentences. Then 5 or 6 sections, each under "## " and a heading that is a question a buyer would ask next, each 80 to 120 words with at least two exact facts from the site: names, prices, limits, places. Use a list where the site gives a list. If the title asks for more than these facts answer, answer the part they do. Where a buyer needs a fact the site doesn't give, write a gap in square brackets saying what to add, at most twice. End with the one next step. No introduction about the industry, no conclusion.`,
  hn: (b, limit) => `A Show HN post for ${b}. First line: "Show HN: " and what it is, under 80 characters. Then 100 to 180 words as "we", in paragraphs with no labels: the problem, how it works, and one technical decision the site explains.${limit ? ` Also give this limit, in your own words: "${limit}"` : ``} Plain text. No marketing words, no emoji, no request for upvotes.`,
};

/**
 * The forms teach by example, and the example is a knife sharpener. A tired model once wrote a
 * coffee roaster a cold email offering to sharpen knives. Nothing that mentions them is used,
 * unless the site does.
 */
const EXAMPLE = /\bkni(?:fe|ves)\b|\bsharpen|\bserrated\b|\bwet stone\b/i;
export const borrowed = (text: string, told: string) => EXAMPLE.test(text) && !EXAMPLE.test(told);
/** A form without its example, for a prompt that asks for several pieces at once. */
export const formOf = (agent: Exclude<Writer, "ugc">, brand: string) => SHAPE[agent](brand, null).replace(/ For a knife sharpener[\s\S]*$/, "");

/** What holds for every piece, whoever it's for. */
export const rulesFor = (gaps = false): string[] => [
  `- Every fact, name, number, price and promise must be on the site above. If it isn't there, leave it out. Never invent a figure, a result, a customer, a quote or an award.`,
  // An article is allowed its gaps in square brackets, so it isn't told to skip them.
  `- ${gaps ? "Outside those square brackets, never" : "If the site has nothing for part of the form, skip that part without a word. Never"} write about what the site does or doesn't say, and never repeat these instructions: the reader hasn't seen them.`,
  `- Never say what customers feel, love or say, and never tell a story about something that happened, unless the site tells it.`,
  `- Say nothing about another company or its product that the site doesn't say: not its price, its features or what it lacks. Never say which of the two is cheaper or better.`,
  `- If the site gives two prices for the same thing, say which is for paying monthly and which for paying yearly, or use only one.`,
  `- Describe steps, buttons and menus only when the site describes them.`,
  `- A fact about one product is true of that product only. Never move a shelf life, a price, a size or a rule from one thing to another.`,
  `- Say exact things: a product by name, a price, a step, a place. If a sentence would still be true with a competitor's name in it, cut it.`,
  `- Write the way a person who works there talks. Short sentences, plain words, contractions. No "ever wonder", "imagine", "game changer", "elevate", "in today's", "not just X but Y", "we've got you covered", "quality you can trust". No dashes between clauses.`,
  `- Example businesses, sample screens and demo data on the site are illustrations, not customers.`,
];

/** What we ask for and how. Kept apart from the site and the title, because none of it belongs in the answer. */
function brief(site: SiteRead, agent: Exclude<Writer, "ugc">, brand: string, lang?: string): string {
  const code = languageCode(lang);
  return [
    `FORM: ${SHAPE[agent](brand, agent === "hn" ? statedLimit(site) : null)}`,
    ``,
    `RULES`,
    ...rulesFor(agent === "articles"),
    isEnglish(code) ? `` : `- Write in ${language(code).native} (${language(code).name}), the way people there really talk.`,
  ].filter(Boolean).join("\n");
}

/** Characters of the site a piece is written from. A page needs more to say than a post does. */
const SHEET: Record<Exclude<Writer, "ugc">, number> = { x: 4_600, instagram: 4_600, facebook: 4_600, linkedin: 5_200, outreach: 5_200, reddit: 5_200, hn: 5_200, articles: 7_200 };

export function writePrompt(site: SiteRead, job: Job, agent: Exclude<Writer, "ugc">, brand: string, lang?: string, sheet = factSheet(site, job, SHEET[agent])): string {
  return [
    whose(site, brand),
    ``,
    sheet,
    ``,
    `WRITE THIS: ${job.title}`,
    job.quote ? `It comes from this line ${fromOwner(site) ? "of what the owner said" : "on their site"}: "${job.quote.text}"` : ``,
    brief(site, agent, brand, lang),
    ``,
    agent === "articles" ? // It writes about a quarter less than it is asked for, so this asks for more than a page needs.
      `LENGTH: 550 to 700 words. Each section has 5 to 7 sentences, or two sentences and a list with every item the site gives. If the facts run out, stop there. This page is part of ${brand}'s site, so never write "the site says".` : ``,
    `Give only the finished text. No preamble, no notes, no quotation marks around it.`,
  ].filter(Boolean).join("\n");
}

/** The same lead-in, halfway through a sentence. */
const AND_IT_SAYS = /(,? (?:and|but|because|so) |, )(?:the|their|our) (?:web ?)?(?:site|page) (?:\w+ly )?(?:says|states|mentions|notes|explains|confirms)(?: that)? /gi;
/** "The site says setup takes a minute", on that very site. The fact is fine and the lead-in isn't. */
const SITE_SAYS = /(^|[.!?:]\s+|\n|[-*•]\s+)(?:the|their|our) (?:web ?)?(?:site|page) (?:\w+ly )?(?:says|states|mentions|notes|explains|confirms)(?: that)? (\p{L})/giu;

export const clean = (text: string, agent: Writer) => {
  const t = text.trim().replace(/^```\w*\n?|\n?```$/g, "").replace(/^(?:here(?:'s| is)[^\n:]*:)\s*/i, "").trim();
  const bare = /^["“][\s\S]*["”]$/.test(t) && !/["“”]/.test(t.slice(1, -1)) ? t.slice(1, -1) : t;
  // Paragraphs survive; emoji and spaced dashes don't.
  // A gap says what to add. A remark in square brackets is the writer talking to us.
  const noted = agent === "articles" ? bare.replace(/[ \t]*\[(?!\s*(?:add|insert|your|say|name|list|link|price|date)\b)[^\]\n]*\](?!\()/gi, "") : bare;
  // "$74 a month (annual pricing not listed)" is a note to us too.
  const said = noted.replace(/[ \t]*\([^()\n]*\bnot (?:listed|stated|given|specified|shown|mentioned|published|provided)\b[^()\n]*\)/gi, "").replace(SITE_SAYS, (_, before: string, next: string) => before + next.toUpperCase()).replace(AND_IT_SAYS, "$1").split("\n").map((l) => plain(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const flat = said.replace(/\*\*([^*]+)\*\*/g, "$1");
  return agent === "articles" ? flat : flat.replace(/^#{1,4}\s+/gm, "").replace(agent === "hn" ? /(?!)/g : /(?:^|\s)#[a-z]\w+/gi, "").trim();
};

/**
 * A post as people read it on a phone: a line to open with, then two sentences at a time.
 *
 * The brief asks for short paragraphs and the model often hands back one block. Only the line
 * breaks change. A piece that already has them is left as it is.
 */
export function airy(text: string): string {
  if (/\n/.test(text.trim()) || count(text) < 60) return text;
  const all = text.match(/.+?(?:[.!?]["”’)]*(?=\s+["“‘(]?[\p{Lu}₹$€£])|$)/gu)?.map((s) => s.trim()).filter(Boolean) ?? [];
  if (all.length < 4) return text;
  const out = [all[0]];
  for (let i = 1; i < all.length; i += 2) out.push(all.slice(i, i + 2).join(" "));
  // One sentence on its own at the end is a good ending. Four words are a leftover.
  if (count(out.at(-1)!) < 5) out.push(out.splice(-2).join(" "));
  return out.join("\n\n");
}

/** Invented things weigh more than a stock phrase. */
const weight = (f: Fault[]) => f.reduce((n, x) => n + (x.kind === "slop" ? 1 : x.kind === "form" || x.kind === "unproven" ? 2 : 4), 0);

const BUDGET: Record<Exclude<Writer, "ugc">, number> = { x: 900, instagram: 900, facebook: 900, linkedin: 1_200, outreach: 1_200, reddit: 1_200, hn: 1_200, articles: 1_800 };
/** Someone is watching the button. Past this, the first draft with its doubts marked beats a wait. */
const REDO_WITHIN_MS = 14_000;
/** Less than this left after the false lines come out, and it isn't the same post any more. */
const STILL_A_PIECE = 0.6;
/** An article is still worth handing over at this many words, without the lines that failed. */
const STILL_A_PAGE = 150;
/** Said to the owner about a line that was taken out. */
const TAKEN_OUT: Partial<Record<Fault["kind"], string>> = { figure: "This number isn't on your site", promise: "Your site doesn't promise this", experience: "This tells a story nobody gave us", unproven: "Your site doesn't say this" };
const count = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** For somebody watching: the first draft as it was written, then the lines it's being sent back for. */
export type Watch = (e: { draft: string } | { fixing: string[] }) => void;

export type WriteOpts = {
  brand: string; lang?: string; signal?: AbortSignal; salt?: string; watch?: Watch;
  /** A first draft written together with others, and what reading them together against the site found. */
  first?: { text: string; cut: { said: string; why: string }[] | null };
};

export async function writeJob(full: SiteRead, job: Job, opts: WriteOpts): Promise<Work | null> {
  // A cold email is for someone who could buy. A page for creators once had it offering a gym a job.
  const site = job.agent === "outreach" ? { ...full, pages: full.pages.filter((p) => !recruits(p.url)) } : full;
  const agent = job.agent as Exclude<Writer, "ugc">, started = Date.now();
  const told = `${allText(site)}\n${opts.brand}`;
  const sheet = factSheet(site, job, SHEET[agent]), prompt = writePrompt(site, job, agent, opts.brand, opts.lang, sheet);
  // The one sentence of the brief a reply is meant to repeat.
  const ours = brief(site, agent, opts.brand, opts.lang).replace(/"I work at [^"]*"/, "");
  const tidied = (t: string) => (borrowed(t, told) ? "" : withoutBackstage(clean(unfancy(t), agent), { brief: ours, told, gaps: agent === "articles" }));
  const ask = async (p: string, salt: string) => {
    const r = await generateText({ prompt: p, preferProvider: isEnglish(languageCode(opts.lang)) ? "groq" : routeGeneration({ language: opts.lang }).preferProvider, thinkBriefly: true, maxTokens: BUDGET[agent], temperature: 0.6, cacheSalt: `work:${salt}:${opts.salt ?? ""}`, signal: opts.signal }).catch(() => null);
    // An answer in the checker's form is not a piece of writing.
    return r?.ok && !/^\s*\{/.test(r.text) ? tidied(r.text) : "";
  };
  /** One draft, made safe to hand over and read against the site. */
  const review = async (draft: string, found?: { said: string; why: string }[] | null) => {
    const faults = faultsIn(draft, agent, { site: told, brand: opts.brand });
    // An advert that doesn't say it's one is never handed over, whoever is waiting.
    const hidden = faults.some((f) => f.kind === "hidden");
    // Nor is a line that pretends to know a stranger, even when the second try still had one.
    const fake = agent === "outreach" ? pretendsIn(draft) : [];
    const honest = fake.length ? without(draft, statements(draft).filter((s) => fake.some((f) => f.includes(s.said) || s.said.includes(f)))) : draft;
    const drafted = agent === "outreach" ? coldEmail(honest, { brand: opts.brand, english: isEnglish(languageCode(opts.lang)) }) : hidden ? `I work at ${opts.brand}, so take this with that in mind.\n\n${draft}` : draft;
    // A page can lose a line and still be a page, so its bad lines come out here and now. A post
    // can't, so it goes back to be written again.
    const struck = agent === "articles" ? statements(drafted).flatMap((s) => { const f = faults.find((x) => x.kind !== "form" && s.said.includes(x.said)); return f ? [{ ...s, kind: f.kind }] : []; }) : [];
    const base = struck.length ? without(drafted, struck) : drafted;
    const said = (c: { said: string }) => statements(base).filter((s) => s.said === c.said);
    const read = found === null ? null : found ? { text: without(base, found.flatMap(said)), cut: found.filter((c) => said(c).length) } : await checkFacts(site, base, { brand: opts.brand, signal: opts.signal, sheet, exempt: /^(?:I|we) (?:work|run|own)|^Show HN:|^Subject:|^If (?:this isn['’]t for you|they don['’]t answer)/i });
    const cut = [...struck.flatMap((s) => (TAKEN_OUT[s.kind] ? [{ said: s.said, why: TAKEN_OUT[s.kind]! }] : [])), ...(read?.cut ?? [])], kept = read?.text ?? base;
    // Taking out a line helps an article. Taking out half a post leaves nothing, so then it's
    // handed over whole with the doubts listed.
    const whole = kept.length < drafted.length * STILL_A_PIECE && (agent !== "articles" || count(kept) < STILL_A_PAGE);
    const text = whole ? drafted : kept;
    return { draft, faults: whole ? faults : faults.filter((f) => !struck.some((s) => s.said.includes(f.said))), cut, whole, text, unchecked: !read, short: agent === "articles" && count(text) < SHORT_ARTICLE };
  };
  type Review = Awaited<ReturnType<typeof review>>;
  /** What the owner would have to put right. A line quietly taken out costs less than one left in with a warning. */
  const trouble = (r: Review) => weight(r.faults) + r.cut.length * (r.whole ? 4 : 1) + (r.short ? 2 : 0) + (r.unchecked ? 3 : 0);

  const given = opts.first ? tidied(opts.first.text) : "", first = given || await ask(prompt, "1");
  if (!first) return null;
  opts.watch?.({ draft: first });
  let best = await review(first, given ? opts.first?.cut : undefined);
  // Everything wrong with it goes back once, together: what the code found and what the checker
  // found. The doubts used to go to the owner instead, who saw seven warnings over a page.
  if ((best.faults.length || best.whole || best.short) && Date.now() - started < REDO_WITHIN_MS) {
    const list = [
      ...best.faults.slice(0, 8).map((f) => `- "${f.said}": ${f.fix}`),
      ...best.cut.slice(0, 10).map((c) => `- "${c.said}": the site doesn't back this up${c.why ? ` (${c.why})` : ""}. Say what the site does say instead, or leave it out.`),
    ].join("\n");
    opts.watch?.({ fixing: [...best.faults.map((f) => f.said), ...best.cut.map((c) => c.said)].filter((x, i, all) => best.draft.includes(x) && all.indexOf(x) === i) });
    const again = await ask(`${prompt}\n\nYour last draft was:\n${best.draft}\n\nThese parts can't be published. Fix each one and keep the rest:\n${list}`, "2");
    if (again) { const second = await review(again); if (trouble(second) < trouble(best)) best = second; }
  }
  const { cut, whole, unchecked } = best, text = agent === "linkedin" || agent === "reddit" || agent === "facebook" ? airy(best.text) : best.text;
  const confirm = [...toConfirm(best.faults), ...(whole ? cut.map((c) => c.said) : [])].filter((c, i, all) => all.indexOf(c) === i && text.includes(c));
  return {
    text, confirm,
    ...(!whole && cut.length ? { cut } : {}),
    ...(unchecked ? { unchecked: true } : {}),
    ...(agent === "reddit" ? { link: { href: `https://www.reddit.com/search/?q=${encodeURIComponent(job.search || job.title.replace(/[?]/g, ""))}&sort=new`, label: "Find people asking this" } } : {}),
    ...(agent === "x" ? { link: { href: `https://x.com/intent/post?text=${encodeURIComponent(text)}`, label: "Open in X" } } : {}),
    ...(agent === "outreach" ? { link: { href: mailLink(text), label: "Open in your email" } } : {}),
    ...(agent === "outreach" ? { find: { href: "/studio/outreach", label: "Send it to businesses", search: job.search ?? "" } } : {}),
    ...(agent === "hn" ? { link: { href: "https://news.ycombinator.com/submit", label: "Open Hacker News" } } : {}),
  };
}
