import { generateText } from "@/lib/services/llm";
import { routeGeneration } from "@/lib/services/model-router";
import { plain } from "@/lib/ugc/slop";
import { language, isEnglish, languageCode } from "@/lib/i18n/languages";
import { withoutBackstage } from "./backstage";
import { faultsIn, pretendsIn, toConfirm, type Fault, unfancy } from "./check";
import { coldEmail, mailLink } from "./email";
import { checkFacts, statements, without } from "./facts";
import { allText, forPrompt, recruits, type SiteRead } from "./site";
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
  outreach: (b) => `Two emails from ${b} to someone at the kind of business named in the title. They have never heard of ${b} and didn't ask to be written to. First line: "Subject: " and 3 to 6 plain words about their problem. Then "Hi [first name]," on its own line. Then 50 to 85 words in 2 or 3 short paragraphs. Start by asking about the problem, because you don't know that they have it. Then the one thing ${b} does about it, with an exact detail from the site. End with one easy question that can be answered in a few words. Then a line with only "---". Then the second email, 20 to 40 words, for when there is no answer: one different fact from the site and one question, with no "just checking in" and no "following up". If the site speaks to more than one kind of reader, use only what is meant for the kind in the title. You know nothing about the reader, so state nothing about them and never say you saw, read or liked anything of theirs. No sign-off, no links, no emoji. For a knife sharpener writing to restaurants, a good first one is: "Do your knives last until Friday? We sharpen at 15 degrees, which you can feel on a ripe tomato. We collect on Monday and they're back before Tuesday lunch. Who looks after the knives in your kitchen?"`,
  reddit: (b) => `A reply on Reddit to the question in the title, 80 to 150 words. The first sentence says who is writing: "I work at ${b}, so take this with that in mind." Then answer the question so it helps someone who never buys from ${b}: what to look for, what to ask, what to avoid. Mention ${b} at most once more, and only where it answers the question. Never write as a customer. No links, no headings, no "hope this helps".`,
  articles: (b) => `A page for ${b}'s own site that answers what the title says, 450 to 650 words. Start with "# " and the title. The first paragraph answers the question outright in two sentences. Then 3 to 4 sections, each under "## " and a heading that is a question a buyer would ask, each answered with facts from the site: names, prices, steps, places. Where a buyer needs a fact the site doesn't give, write a gap in square brackets saying what to add, at most twice. End with the one next step. No introduction about the industry, no conclusion.`,
  hn: (b, limit) => `A Show HN post for ${b}. First line: "Show HN: " and what it is, under 80 characters. Then 100 to 180 words as "we", in paragraphs with no labels: the problem, how it works, and one technical decision the site explains.${limit ? ` Also give this limit, in your own words: "${limit}"` : ``} Plain text. No marketing words, no emoji, no request for upvotes.`,
};

/** What we ask for and how. Kept apart from the site and the title, because none of it belongs in the answer. */
function brief(site: SiteRead, agent: Exclude<Writer, "ugc">, brand: string, lang?: string): string {
  const code = languageCode(lang);
  return [
    `FORM: ${SHAPE[agent](brand, agent === "hn" ? statedLimit(site) : null)}`,
    ``,
    `RULES`,
    `- Every fact, name, number, price and promise must be on the site above. If it isn't there, leave it out. Never invent a figure, a result, a customer, a quote or an award.`,
    // An article is allowed its gaps in square brackets, so it isn't told to skip them.
    `- ${agent === "articles" ? "Outside those square brackets, never" : "If the site has nothing for part of the form, skip that part without a word. Never"} write about what the site does or doesn't say, and never repeat these instructions: the reader hasn't seen them.`,
    `- Never say what customers feel, love or say, and never tell a story about something that happened, unless the site tells it.`,
    `- A fact about one product is true of that product only. Never move a shelf life, a price, a size or a rule from one thing to another.`,
    `- Say exact things: a product by name, a price, a step, a place. If a sentence would still be true with a competitor's name in it, cut it.`,
    `- Write the way a person who works there talks. Short sentences, plain words, contractions. No "ever wonder", "imagine", "game changer", "elevate", "in today's", "not just X but Y", "we've got you covered", "quality you can trust". No dashes between clauses.`,
    `- Example businesses, sample screens and demo data on the site are illustrations, not customers.`,
    isEnglish(code) ? `` : `- Write in ${language(code).native} (${language(code).name}), the way people there really talk.`,
  ].filter(Boolean).join("\n");
}

export function writePrompt(site: SiteRead, job: Job, agent: Exclude<Writer, "ugc">, brand: string, lang?: string): string {
  return [
    `You write for one business: ${brand}, which owns ${site.domain}. Everything you know about it is what its own site says below.`,
    ``,
    forPrompt(site, 5_200, job.quote?.url),
    ``,
    `WRITE THIS: ${job.title}`,
    job.quote ? `It comes from this line on their site: "${job.quote.text}"` : ``,
    brief(site, agent, brand, lang),
    ``,
    `Give only the finished text. No preamble, no notes, no quotation marks around it.`,
  ].filter(Boolean).join("\n");
}

const clean = (text: string, agent: Writer) => {
  const t = text.trim().replace(/^```\w*\n?|\n?```$/g, "").replace(/^(?:here(?:'s| is)[^\n:]*:)\s*/i, "").trim();
  const bare = /^["“][\s\S]*["”]$/.test(t) && !/["“”]/.test(t.slice(1, -1)) ? t.slice(1, -1) : t;
  // Paragraphs survive; emoji and spaced dashes don't.
  const said = bare.split("\n").map((l) => plain(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const flat = said.replace(/\*\*([^*]+)\*\*/g, "$1");
  return agent === "articles" ? flat : flat.replace(/^#{1,4}\s+/gm, "").replace(agent === "hn" ? /(?!)/g : /(?:^|\s)#[a-z]\w+/gi, "").trim();
};

/** Invented things weigh more than a stock phrase. */
const weight = (f: Fault[]) => f.reduce((n, x) => n + (x.kind === "slop" ? 1 : x.kind === "form" || x.kind === "unproven" ? 2 : 4), 0);

const BUDGET: Record<Exclude<Writer, "ugc">, number> = { x: 900, linkedin: 1_200, outreach: 1_200, reddit: 1_200, hn: 1_200, articles: 2_400 };
/** Someone is watching the button. Past this, the first draft with its doubts marked beats a wait. */
const REDO_WITHIN_MS = 14_000;

export async function writeJob(full: SiteRead, job: Job, opts: { brand: string; lang?: string; signal?: AbortSignal; salt?: string }): Promise<Work | null> {
  // A cold email is for someone who could buy. A page for creators once had it offering a gym a job.
  const site = job.agent === "outreach" ? { ...full, pages: full.pages.filter((p) => !recruits(p.url)) } : full;
  const agent = job.agent as Exclude<Writer, "ugc">, started = Date.now();
  const told = `${allText(site)}\n${opts.brand}`;
  const prompt = writePrompt(site, job, agent, opts.brand, opts.lang);
  // The one sentence of the brief a reply is meant to repeat.
  const ours = brief(site, agent, opts.brand, opts.lang).replace(/"I work at [^"]*"/, "");
  const ask = async (p: string, salt: string) => {
    const r = await generateText({ prompt: p, preferProvider: isEnglish(languageCode(opts.lang)) ? "groq" : routeGeneration({ language: opts.lang }).preferProvider, thinkBriefly: true, maxTokens: BUDGET[agent], temperature: 0.6, cacheSalt: `work:${salt}:${opts.salt ?? ""}`, signal: opts.signal }).catch(() => null);
    const text = r?.ok ? withoutBackstage(clean(unfancy(r.text), agent), { brief: ours, told, gaps: agent === "articles" }) : "";
    return text ? { text, faults: faultsIn(text, agent, { site: told, brand: opts.brand }) } : null;
  };

  let best = await ask(prompt, "1");
  if (!best) return null;
  if (best.faults.length && Date.now() - started < REDO_WITHIN_MS) {
    const list = best.faults.slice(0, 8).map((f) => `- "${f.said}": ${f.fix}`).join("\n");
    const again = await ask(`${prompt}\n\nYour last draft was:\n${best.text}\n\nThese parts can't be published. Fix each one and keep the rest:\n${list}`, "2");
    if (again && weight(again.faults) < weight(best.faults)) best = again;
  }
  // An advert that doesn't say it's one is never handed over, whoever is waiting.
  const hidden = best.faults.some((f) => f.kind === "hidden");
  // Nor is a line that pretends to know a stranger, even when the second try still had one.
  const fake = agent === "outreach" ? pretendsIn(best.text) : [];
  const honest = fake.length ? without(best.text, statements(best.text).filter((s) => fake.some((f) => f.includes(s.said) || s.said.includes(f)))) : best.text;
  const drafted = agent === "outreach" ? coldEmail(honest, { brand: opts.brand, english: isEnglish(languageCode(opts.lang)) }) : hidden ? `I work at ${opts.brand}, so take this with that in mind.\n\n${best.text}` : best.text;
  const read = await checkFacts(site, drafted, { brand: opts.brand, signal: opts.signal, exempt: /^(?:I|we) (?:work|run|own)|^Show HN:|^Subject:|^If (?:this isn['’]t for you|they don['’]t answer)/i });
  // Taking out a line helps an article. Taking out half a post leaves nothing, so then it's
  // handed over whole with the doubts listed.
  const whole = read && read.cut.length > 0 && read.text.length < drafted.length * 0.6;
  const text = read && !whole ? read.text : drafted;
  const confirm = [...toConfirm(best.faults), ...(whole ? read.cut.map((c) => c.said) : [])].filter((c, i, all) => all.indexOf(c) === i && text.includes(c));
  return {
    text, confirm,
    ...(read && !whole && read.cut.length ? { cut: read.cut } : {}),
    ...(read ? {} : { unchecked: true }),
    ...(agent === "reddit" ? { link: { href: `https://www.reddit.com/search/?q=${encodeURIComponent(job.search || job.title.replace(/[?]/g, ""))}&sort=new`, label: "Find people asking this" } } : {}),
    ...(agent === "x" ? { link: { href: `https://x.com/intent/post?text=${encodeURIComponent(text)}`, label: "Open in X" } } : {}),
    ...(agent === "outreach" ? { link: { href: mailLink(text), label: "Open in your email" } } : {}),
    ...(agent === "outreach" && job.search ? { find: { href: `https://www.google.com/search?q=${encodeURIComponent(job.search)}`, label: "Find businesses to write to" } } : {}),
    ...(agent === "hn" ? { link: { href: "https://news.ycombinator.com/submit", label: "Open Hacker News" } } : {}),
  };
}
