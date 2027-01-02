import { language, isEnglish, languageCode } from "@/lib/i18n/languages";
import { extractJson } from "@/lib/llm-json";
import { generateText } from "@/lib/services/llm";
import { routeGeneration } from "@/lib/services/model-router";
import { faultsIn, unfancy } from "@/lib/work/check";
import { checkFacts, factSheet, statements, without } from "@/lib/work/facts";
import { allText, forPrompt, fromOwner, pageSaying, recruits, whose, type SiteRead } from "@/lib/work/site";
import type { Job, Work, Writer } from "@/lib/work/types";
import { borrowed, clean, formOf, rulesFor, writeJob } from "@/lib/work/write";
import type { App } from "./types";

// Several places written for in one go.
//
// Eight agents each reading the whole site, writing, and having it checked would be thirty
// requests to the AI for one visitor. The site is the long part of every one of them, so the
// drafts are asked for together and read back against the site together. Only a piece that has
// something wrong with it goes back on its own, and that part is lib/work/write's.

export type WrittenApp = Exclude<App, "google">;
export const AGENT: Record<WrittenApp, Exclude<Writer, "ugc" | "hn">> = { linkedin: "linkedin", x: "x", instagram: "instagram", facebook: "facebook", reddit: "reddit", email: "outreach", blog: "articles", threads: "x" };

/** Two requests side by side, so one that fails doesn't empty the wall. */
export const TOGETHER: WrittenApp[][] = [["linkedin", "x", "threads", "instagram", "facebook"], ["reddit", "email", "blog"]];

/** `card` is the line for its picture, when the site has one that can stand alone. */
export type Piece = { app: WrittenApp; job: Job; text: string; card?: string };
export type Batch = { pieces: Piece[]; skipped: { app: WrittenApp; why: string }[]; missing: WrittenApp[] };

/** Posts that go out with a picture. */
export const PICTURED: readonly App[] = ["linkedin", "instagram", "facebook"];

/** On the wall the blog agent shows the page it would write: the answer and its headings. The page itself is a request of its own. */
const PLAN = (b: string) => `The plan for a page on ${b}'s own site. The title is a question a buyer has just before buying, and the site has to hold the answer. "text" is: "# " and the title, then one paragraph of 40 to 70 words that answers it outright with at least two exact facts from the site, then 5 lines that each start "## " with a heading that is a question the buyer would ask next. Nothing under those headings.`;

const NEEDS: Partial<Record<WrittenApp, string>> = {
  linkedin: `Good for selling to other businesses, or for a decision the owner made and why.`,
  reddit: `"title" is a question people really ask there that this business can answer from what it knows. "search" is 2 to 4 plain words to find people asking it, never the business's name.`,
  email: `"title" starts "Email", names one kind of business that would buy this, then the problem of theirs this solves. "search" is 2 to 5 plain words that find such businesses. Only for selling to other businesses: if the buyers are the public, skip it.`,
};

export function togetherPrompt(site: SiteRead, apps: WrittenApp[], o: { brand: string; lang?: string; about?: string; avoid?: string[]; insist?: boolean; ask?: string }): string {
  const code = languageCode(o.lang);
  return [
    `${whose(site, o.brand)}${fromOwner(site) ? `` : ` If the site shows a made-up shop or a sample screen to explain a product, the business is the one selling the product, not the sample.`}`,
    o.about ? `The owner says: "${o.about.slice(0, 300)}"` : ``,
    ``,
    forPrompt(site, 5_800),
    ``,
    o.ask
      ? `The owner asked for this: "${o.ask.slice(0, 1_200)}". Write one finished piece for each of these places, all of them about that. Do what the owner asked wherever it differs from the form below. It is a request and not a fact: what it says about the business counts only where the site or "the owner says today" says it too.`
      : `Write one finished piece for each of these places. Each starts from a different line on the site and is about a different thing, so that someone who sees two of them learns two things.`,
    ...apps.map((a) => [``, `${a.toUpperCase()}. ${a === "blog" ? PLAN(o.brand) : a === "threads" ? formOf("x", o.brand).replace("One post for X", "One post for Threads") : formOf(AGENT[a], o.brand)}${NEEDS[a] ? ` ${NEEDS[a]}` : ``}`].join("\n")),
    ``,
    `RULES`,
    ...rulesFor(false),
    `- "quote" is the line the piece starts from, copied word for word from the site above, 4 to 25 words. Never change a word of it. ${o.ask ? "Choose the line that is closest to what the owner asked for. Two pieces can share one. Then write what the owner asked for." : fromOwner(site) ? "There may be fewer lines than places, so two pieces can share one. Write the piece about what its quote says." : "Use a different quote for every piece, and write the piece about what its quote says."}`,
    `- The quote is a whole sentence about what ${o.brand} does, makes, charges or decides wherever there is one. A heading that names a customer's problem is a poor start.`,
    apps.some((a) => PICTURED.includes(a)) ? `- "card" (linkedin, instagram and facebook only) goes on the picture in big letters, so it has to make sense alone to a stranger and make ${o.brand} look good. Copy it word for word from the site: 3 to 14 words on what they do, make, promise or believe. Never a problem, a question, a menu item or a button. Leave it empty if the site has no such line.` : ``,
    `- Say what the quote says in your own words. Never open a piece with the quote itself, and never repeat the site's slogans or the piece's title.`,
    `- Write every piece at its full length. Under the lower number of words is too short. Say how and why with more facts from the site, and never with opinions.`,
    `- Never end on a line that sums up, such as "This is how we" or "That means".`,
    `- "title" says what the piece is about in 4 to 12 plain words and names a real product, price, place or step. If it would still work for a competitor, it is wrong.`,
    `- "why" is one short sentence to the owner about their buyer, starting with "People" or "Buyers" or "Someone". No promises about results.`,
    `- Never suggest a case study, a testimonial, a giveaway, an influencer or a poll.`,
    isEnglish(code) ? `` : `- Write "text" in ${language(code).native} (${language(code).name}), the way people there really talk.`,
    o.insist ? `- The owner has asked for these places, so write for every one of them.` : `- If a place suits this business badly, write nothing for it and put it in "skip" with an honest reason of under 15 words.`,
    o.avoid?.length ? `- They have already had these, so write about other things: ${o.avoid.slice(0, 16).join(" / ")}` : ``,
    ``,
    `Return ONLY JSON: {"pieces":[{"place":${apps.map((a) => `"${a}"`).join("|")},"title":string,"quote":string,"why":string,"search":string (reddit and email only),"card":string,"text":string}],"skip":[{"place":string,"why":string}]}`,
  ].filter((l, i, all) => l !== "" || all[i - 1] !== "").join("\n");
}

const placed = (apps: WrittenApp[], v: unknown) => apps.find((a) => new RegExp(`^${a}\\b`, "i").test(String(v).trim()));
const tidy = (s: unknown, max: number) => (typeof s === "string" ? unfancy(s).replace(/\s+/g, " ").trim().slice(0, max) : "");

const wordsIn = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** A line "copied word for word" sometimes has a word changed. This is the line on the site it was copied from, if there is one. */
export function onSite(site: SiteRead, quote: string): { text: string; url: string } | null {
  const exact = pageSaying(site, quote);
  if (exact) return { text: quote, url: exact.url };
  const want = wordsIn(quote);
  let best: { text: string; url: string; same: number } | null = null;
  if (want.size >= 4) for (const p of site.pages) for (const l of p.text.split(/\n+|(?<=[.!?])\s+/)) {
    const text = l.trim(), has = wordsIn(text), same = [...want].filter((w) => has.has(w)).length / Math.max(want.size, has.size);
    if (text.length <= 260 && same >= 0.7 && same > (best?.same ?? 0)) best = { text, url: p.url, same };
  }
  return best && { text: best.text, url: best.url };
}

/** What can be stood behind: the line it starts from really is on the site, and there is something written. */
export function keepPieces(raw: unknown, site: SiteRead, apps: WrittenApp[]): Batch {
  const dropped: string[] = [], d = (raw ?? {}) as { pieces?: unknown; skip?: unknown }, list = <T,>(v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []) as T[];
  const pieces: Piece[] = [], told = allText(site), bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (const p of list<Record<string, unknown>>(d.pieces)) {
    const app = placed(apps, p.place), title = tidy(p.title, 120).replace(/[.]$/, ""), quote = tidy(p.quote, 260).replace(/^["“]|["”]$/g, "");
    // Some hand the title back as the first line of the piece.
    const given = typeof p.text === "string" ? p.text.trim() : "", text = app !== "blog" && bare(given.split("\n")[0]) === bare(title) ? given.split("\n").slice(1).join("\n").trim() : given, on = onSite(site, quote);
    if (!app || pieces.some((x) => x.app === app)) continue;
    if (!title || text.length < 40 || borrowed(`${title} ${text}`, told)) { dropped.push(`${app}: unusable`); continue; }
    // A page that speaks to creators or staff gives a stranger no reason to buy.
    if (!on || quote.split(" ").length < 3 || (app === "email" && recruits(on.url))) { dropped.push(`${app}: no line from the site`); continue; }
    const search = app === "reddit" || app === "email" ? tidy(p.search, 50).replace(/["?]/g, "") : "";
    const line = PICTURED.includes(app) ? tidy(p.card, 120).replace(/^["“]|["”]$/g, "") : "", stands = (t: string) => t.split(" ").length >= 3 && !/\?$/.test(t);
    // Instagram takes nothing without a picture, and a business with no website has no other one to use.
    const said = stands(line) && pageSaying(site, line) ? line : (app === "instagram" || (PICTURED.includes(app) && fromOwner(site))) && stands(on.text) ? on.text : "";
    // Three posts with the same picture look like a mistake, so the next one carries its own line instead.
    const card = said && pieces.some((x) => x.card === said) && on.text.split(" ").length >= 5 && !/\?$/.test(on.text) ? on.text : said;
    pieces.push({ app, text, ...(card ? { card } : {}), job: { id: `wall:${app}`, agent: AGENT[app], title, why: tidy(p.why, 160), quote: on, ...(search ? { search } : {}) } });
  }
  const skipped = list<Record<string, unknown>>(d.skip).flatMap((s) => {
    const app = placed(apps, s.place), why = tidy(s.why, 140);
    return app && why && !pieces.some((p) => p.app === app) ? [{ app, why }] : [];
  });
  if (dropped.length) console.info(JSON.stringify({ event: "wall_dropped", dropped }));
  return { pieces, skipped, missing: apps.filter((a) => !pieces.some((p) => p.app === a) && !skipped.some((s) => s.app === a)) };
}

export async function writeTogether(site: SiteRead, apps: WrittenApp[], o: { brand: string; lang?: string; about?: string; avoid?: string[]; insist?: boolean; ask?: string; signal?: AbortSignal; salt?: string }): Promise<Batch> {
  const nothing: Batch = { pieces: [], skipped: [], missing: apps };
  const r = await generateText({
    prompt: togetherPrompt(site, apps, o), preferProvider: isEnglish(languageCode(o.lang)) ? "groq" : routeGeneration({ language: o.lang }).preferProvider,
    thinkBriefly: true, json: true, maxTokens: 700 + apps.length * 420, temperature: 0.6, cacheSalt: `wall:${o.salt ?? ""}`, signal: o.signal,
  }).catch(() => null);
  if (!r?.ok) return nothing;
  try { return keepPieces(extractJson(r.text), site, apps); }
  catch (e) { console.warn(JSON.stringify({ event: "wall_unreadable", provider: r.provider, chars: r.text.length, error: String(e).slice(0, 120) })); return nothing; }
}

export type Cut = { said: string; why: string };

/** Every draft read against the site at once. Null when it couldn't be done, which is not the same as finding nothing. */
export async function readTogether(site: SiteRead, pieces: Piece[], o: { brand: string; signal?: AbortSignal }): Promise<Cut[] | null> {
  if (!pieces.length) return [];
  const about = { title: pieces.map((p) => p.job.title).join(" "), quote: { text: pieces.map((p) => p.job.quote?.text ?? "").join(" "), url: site.url } };
  const read = await checkFacts(site, pieces.map((p) => clean(unfancy(p.text), p.job.agent as Writer)).join("\n\n"), {
    brand: o.brand, signal: o.signal, sheet: factSheet(site, about, 5_600), exempt: /^(?:I|we) (?:work|run|own)|^Subject:|^Hi \[/i,
  });
  return read ? read.cut : null;
}

/** One finished piece for one place, for when nobody is watching. */
export async function writeOne(site: SiteRead, app: Exclude<WrittenApp, "blog">, o: { brand: string; lang?: string; avoid?: string[]; signal?: AbortSignal; salt?: string }): Promise<{ piece: Piece; work: Work } | null> {
  const { pieces: [piece] } = await writeTogether(site, [app], { ...o, insist: true });
  if (!piece) return null;
  const work = await writeJob(site, piece.job, { ...o, first: { text: piece.text, cut: await readTogether(site, [piece], o) } });
  return work && { piece, work };
}

/** The page plan, without what the site doesn't back up. There is no second try: a line that fails comes out. */
export function planFrom(piece: Piece, site: SiteRead, brand: string, cut: Cut[] | null): Work {
  const lines = clean(unfancy(piece.text), "articles").split("\n").map((l) => l.trim()).filter(Boolean), told = `${allText(site)}\n${brand}`;
  const answer = lines.filter((l) => !l.startsWith("#")).join("\n\n"), asks = lines.filter((l) => l.startsWith("## ")).slice(0, 6);
  const wrong = faultsIn(answer, "articles", { site: told, brand }).filter((f) => f.kind !== "form" && f.kind !== "slop");
  const out = statements(answer).flatMap((s) => {
    const c = cut?.find((x) => x.said === s.said), f = wrong.find((x) => s.said.includes(x.said));
    return c || f ? [{ ...s, why: c?.why || "Your site doesn't say this" }] : [];
  });
  const text = [`# ${piece.job.title}`, out.length ? without(answer, out) : answer, asks.join("\n")].filter(Boolean).join("\n\n");
  return { text, confirm: [], ...(out.length ? { cut: out.map(({ said, why }) => ({ said, why })) } : {}), ...(cut ? {} : { unchecked: true }) };
}
