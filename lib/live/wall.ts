import { siteNameFrom } from "@/lib/tools/llms-txt";
import { fixJobs } from "@/lib/work/find";
import { fixJob } from "@/lib/work/fix";
import { andTheOwnerSays, fromOwner, readSite, siteFromOwner, SiteUnreadable, type SiteRead } from "@/lib/work/site";
import { JUST_SAID } from "@/lib/work/types";
import { writeJob } from "@/lib/work/write";
import { canDraw } from "./ai-picture";
import { AgentBrowser, type Look } from "./browser";
import { cardLine, wordsCard } from "./card";
import { PICTURED, planFrom, readTogether, TOGETHER, writeTogether, type Batch, type Piece } from "./pieces";
import { APPS, PLACES, type App, type Picture, type Shot, type Spot, type WallEvent } from "./types";

// The agents at work on one business, told as it happens. They share one visit to the site: it is
// opened and read once, and then each one finds its own line on it, writes its own piece, has
// what the site doesn't back up taken out, and hands it over as soon as it's ready.

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** "RYSA Dynamics | Contact" is the Contact page, whichever side of the line the name is on. */
const pageName = (p: { url: string; title: string }, home: string, brand: string) => (p.url === home ? "Home page" : short(p.title.split(/\s+[|–—·:-]\s+/).find((x) => x.trim() && x.trim().toLowerCase() !== brand.toLowerCase()) ?? new URL(p.url).pathname, 40));
const yours = (s: string) => s.replace(/\b(Your) site doesn't (say|promise)\b/, "You didn't $2").replace(/isn't on your site\b/, "isn't in what you wrote");
const wordsOf = (s: SiteRead, url: string): WallEvent => { const p = s.pages.find((x) => x.url === url) ?? s.pages[0]; return { t: "words", url: p.url, title: p.title, lines: p.text.split("\n").slice(0, 40).map((l) => short(l, 220)) }; };

const BUSY = "The writer is busy right now. Try again in a minute.";
/** Pages opened besides the one they start on. Each takes a few seconds. */
const MORE_PAGES = 3;

export type WallOpts = { /** Said by the owner, when there is no website to read. Then `url` is FROM_OWNER. */ words?: { name: string; about: string }; apps?: readonly App[]; brand?: string; about?: string; lang?: string; avoid?: string[]; insist?: boolean; /** What the owner asked for, in their words, and anything they said about the business while asking. */ ask?: string; facts?: string; signal: AbortSignal; open?: typeof AgentBrowser.open };

/** How many of them handed something over. */
export async function runWall(url: string, say: (e: WallEvent) => void, o: WallOpts): Promise<number> {
  const apps = PLACES.filter((a) => (o.apps ?? APPS).includes(a));
  let browser: AgentBrowser | null = null, done = 0;
  const gone = () => o.signal.aborted;
  const shut = () => { const b = browser; browser = null; void b?.close(); };
  o.signal.addEventListener("abort", shut, { once: true });
  try {
    say({ t: "open", url });
    // Looking and reading are separate: the browser shows the page, and the reader takes its words.
    const looking = o.words ? Promise.resolve(null) : (o.open ?? AgentBrowser.open)().then(async (b) => {
      if (!b) return null;
      if (gone()) { await b.close(); return null; }
      browser = b;
      const seen = await b.visit(url);
      if (seen && !gone()) say({ t: "page", shot: seen.shot });
      return seen?.shot ?? null;
    });
    let site: SiteRead;
    try { site = o.words ? siteFromOwner(o.words.name, o.words.about) : await readSite(url); }
    catch (e) { if (!(e instanceof SiteUnreadable)) throw e; await looking; say({ t: "error", message: `${e.message} Check the address, or try again in a minute.` }); return 0; }
    if (!o.words && !site.pages.some((p) => p.text.replace(/\s/g, "").length > 120)) { await looking; say({ t: "error", message: "There isn't enough text on this site to write from." }); return 0; }

    const read = site.pages;
    site = andTheOwnerSays(site, o.facts ?? "");
    const brand = o.words?.name || o.brand || siteNameFrom(`<title>${escapeHtml(site.pages[0].title)}</title>`, site.url), salt = `${Date.now()}`;
    const batches = TOGETHER.map((b) => b.filter((a) => apps.includes(a))).filter((b) => b.length)
      .map(async (b): Promise<Batch> => {
        const write = (apps: typeof b, avoid: string[], salt: string) => writeTogether(site, apps, { brand, lang: o.lang, about: o.about, avoid, insist: o.insist, ask: o.ask, signal: o.signal, salt });
        // One request that breaks leaves the other half of the wall working.
        try {
          const first = await write(b, o.avoid ?? [], salt);
          // They asked for it there, so one that would rather not gets asked again too.
          const got = o.insist ? { ...first, skipped: [], missing: [...first.missing, ...first.skipped.map((s) => s.app)] } : first;
          // A few didn't bring a real line from the site. They get one more go, without the others.
          if (!got.missing.length || gone()) return got;
          const more = await write(got.missing, [...(o.avoid ?? []), ...got.pieces.map((p) => p.job.title)], `${salt}:again`);
          return { pieces: [...got.pieces, ...more.pieces], skipped: [...got.skipped, ...more.skipped], missing: more.missing };
        } catch (e) { console.warn(JSON.stringify({ event: "wall_batch_failed", error: String(e).slice(0, 160) })); return { pieces: [], skipped: [], missing: b }; }
      });
    const home = await looking;
    if (!home) say(wordsOf(site, site.url));
    say({ t: "read", brand, domain: site.domain, pages: read.map((p) => ({ url: p.url, title: pageName(p, site.url, brand) })) });
    if (gone()) return 0;

    const eyes = new Eyes(browser as AgentBrowser | null, home, site, say, gone);
    const hand = (app: App, made: Extract<WallEvent, { t: "done" }>["made"]) => { if (!gone()) { done++; say({ t: "done", app, made }); } };
    await Promise.all([
      ...(apps.includes("google") ? [google(site, brand, say, hand, o.signal)] : []),
      ...batches.map(async (batch) => {
        const { pieces, skipped, missing } = await batch;
        if (gone()) return;
        for (const s of skipped) say({ t: "pass", app: s.app, why: s.why });
        for (const app of missing) say({ t: "fail", app, message: pieces.length || skipped.length ? o.words ? "This one needs a little more to go on. Add a sentence about what you sell, and try again." : "Nothing on your site gave this one enough to start from. Try it once more." : BUSY });
        const reading = readTogether(site, pieces, { brand, signal: o.signal });
        await Promise.all(pieces.map((p) => finish(p, { site, brand, eyes, reading, say, hand, o, salt })));
      }),
    ]);
    return done;
  } finally {
    o.signal.removeEventListener("abort", shut);
    shut();
  }
}

type Job = { site: SiteRead; brand: string; eyes: Eyes; reading: ReturnType<typeof readTogether>; say: (e: WallEvent) => void; hand: (app: App, made: Extract<WallEvent, { t: "done" }>["made"]) => void; o: WallOpts; salt: string };

/** One agent, from the line it found to the piece it hands over. */
async function finish(p: Piece, { site, brand, eyes, reading, say, hand, o, salt }: Job): Promise<void> {
  const { app, job } = p, quote = job.quote!, gone = () => o.signal.aborted;
  // One browser, so they take turns with it. The checking goes on meanwhile.
  const { spots, near } = await eyes.find(quote, PICTURED.includes(app));
  if (gone()) return;
  say({ t: "pick", app, title: job.title, why: job.why, quote: quote.text, url: quote.url, spots });
  const pictures = PICTURED.includes(app) ? drawFor(p, near, { brand, site, look: eyes.look }) : Promise.resolve([]);

  const made = app === "blog"
    ? await (async () => { say({ t: "draft", app, text: p.text }); const cut = await reading, work = planFrom(p, site, brand, cut); if (work.cut?.length) say({ t: "strike", app, said: work.cut.map((c) => c.said) }); return work; })()
    : await writeJob(site, job, {
      brand, lang: o.lang, signal: o.signal, salt: `wall:${salt}`, first: { text: p.text, cut: await reading },
      watch: (e) => { if (!gone()) say("draft" in e ? { t: "draft", app, text: e.draft } : { t: "strike", app, said: e.fixing }); },
    });
  if (gone()) return;
  if (!made) return say({ t: "fail", app, message: BUSY });
  if (fromOwner(site)) for (const c of made.cut ?? []) c.why = yours(c.why);
  if (PICTURED.includes(app)) say({ t: "pictures", app, pictures: await pictures, canMakeAi: canDraw() });
  hand(app, { title: job.title, quote, work: made, ...(job.search ? { search: job.search } : {}) });
}

async function drawFor({ app, card, job }: Piece, near: string | null, o: { brand: string; site: SiteRead; look: Look | null }): Promise<Picture[]> {
  const quote = job.quote!, line = card ? cardLine(card) : null, image = line ? await wordsCard(line, { brand: o.brand, domain: o.site.domain, look: o.look, square: app === "instagram" }) : null;
  return [
    ...(image && line ? [{ kind: "words" as const, image, alt: short(`${line} ${o.brand}`, 120) }] : []),
    ...(near ? [{ kind: "site" as const, image: near, alt: short(`The ${new URL(quote.url).pathname === "/" ? "home page" : "page"} of ${o.site.domain}, at the line: ${quote.text}`, 120) }] : []),
  ];
}

/** The Google agent doesn't write posts. It fixes the worst thing the checks measured. */
async function google(site: SiteRead, brand: string, say: (e: WallEvent) => void, hand: Job["hand"], signal: AbortSignal): Promise<void> {
  if (fromOwner(site)) return say({ t: "pass", app: "google", fine: true, why: "This agent fixes how a website shows up on Google. It starts as soon as you have one." });
  const jobs = fixJobs(site);
  if (!jobs.length) return say({ t: "pass", app: "google", fine: true, why: `Your site passes all ${site.checks.length} checks for Google and AI assistants. There is nothing to fix today.` });
  for (const job of jobs.slice(0, 2)) {
    const work = await fixJob(site, job, { brand, signal });
    if (signal.aborted) return;
    if (!work) continue;
    say({ t: "pick", app: "google", title: job.title, why: job.why, quote: "", url: site.url, spots: [] });
    say({ t: "draft", app: "google", text: work.google ? `${work.google.title}\n${work.google.description}` : work.paste ?? work.text });
    return hand("google", { title: job.title, work });
  }
  say({ t: "fail", app: "google", message: BUSY });
}

/** The browser they share. Asked one at a time, and each page is opened once. */
class Eyes {
  private turn: Promise<unknown> = Promise.resolve();
  private seen = new Map<string, Shot | null>();
  private at: string;
  readonly look: Look | null;
  constructor(private b: AgentBrowser | null, home: Shot | null, private site: SiteRead, private say: (e: WallEvent) => void, private gone: () => boolean) {
    this.at = site.url; this.look = b?.look ?? null;
    if (home) this.seen.set(site.url, home);
  }

  find(quote: { text: string; url: string }, closeUp: boolean): Promise<{ spots: Spot[]; near: string | null }> {
    const mine = this.turn.then(() => this.go(quote, closeUp)).catch(() => ({ spots: [], near: null }));
    this.turn = mine;
    return mine;
  }

  private async go({ text, url }: { text: string; url: string }, closeUp: boolean): Promise<{ spots: Spot[]; near: string | null }> {
    // Something the owner said isn't on any page, so there is nowhere to look.
    if (this.gone() || url === JUST_SAID) return { spots: [], near: null };
    if (!this.b) {
      if (url !== this.site.url && !this.seen.has(url)) { this.seen.set(url, null); this.say(wordsOf(this.site, url)); }
      return { spots: [], near: null };
    }
    const known = this.seen.get(url);
    let spots: Spot[] = [];
    if (this.at === url && known) spots = (await this.b.point(text)).filter((s) => s.y + s.h <= known.height);
    // Not on this page's photograph: go to its page, or further down this one.
    if (!spots.length && (known === undefined ? this.seen.size <= MORE_PAGES : this.at !== url)) {
      const there = await this.b.visit(url, text);
      if (there && !this.gone()) { this.at = url; spots = there.spots; if (known === undefined) { this.seen.set(url, there.shot); this.say({ t: "page", shot: there.shot }); } else spots = spots.filter((s) => s.y + s.h <= (known?.height ?? 0)); }
    }
    return { spots, near: closeUp && this.at === url ? await this.b.closeUp(spots) : null };
  }
}
