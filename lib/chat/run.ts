import { asksAboutIdentity, IDENTITY_ANSWER, scrubIdentity } from "@/lib/cmo/identity";
import { isEnglish, language, languageCode } from "@/lib/i18n/languages";
import type { WrittenApp } from "@/lib/live/pieces";
import { runWall, type WallOpts } from "@/lib/live/wall";
import { PLATFORM, type App } from "@/lib/live/types";
import { generateText } from "@/lib/services/llm";
import { siteNameFrom } from "@/lib/tools/llms-txt";
import { andTheOwnerSays, forPrompt, readSite, siteFromOwner, SiteUnreadable, whose, type SiteRead } from "@/lib/work/site";
import { FROM_OWNER } from "@/lib/work/types";
import { rewrite } from "./change";
import { newsIn, placesFor } from "./want";
import { sayWhen } from "./when";
import type { Ask, ChatEvent, Want } from "./types";

// Doing what they asked. Every kind of work here already has an engine: this starts the right one
// and says in a sentence what is happening. It never sends anything. Where something would go out
// it hands over a card, and the button on the card is the owner's.

const WORD: Record<App, string> = { linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook", threads: "Threads", reddit: "Reddit", email: "email", blog: "your website", google: "Google" };
const list = (x: string[]) => (x.length < 2 ? x[0] ?? "" : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
const places = (apps: readonly App[]) => list(apps.map((a) => WORD[a]));
const posts = (a: App) => a in PLATFORM;
const BUSY = "The writer is busy right now. Give it a minute and ask again.";

/** How much of a month's AI work this is, or 0 when it takes none. Asked before it starts. */
export const costOf = (w: Want, a: Ask): number => w.does === "write" ? (placesFor(w, a).length > 2 ? 4 : 2) : w.does === "site" ? 2 : w.does === "change" || w.does === "answer" ? 1 : 0;
/** What can't be done before there is a business to do it for. */
export const needsSite = (w: Want): boolean => w.does === "write" || w.does === "change" || w.does === "site" || w.does === "answer";

const siteOf = async (a: Ask): Promise<SiteRead> => (a.words ? siteFromOwner(a.words.name, a.words.about, a.now) : readSite(a.url!));
const nameOf = (a: Ask, s: SiteRead) => a.words?.name || a.brand || siteNameFrom(`<title>${s.pages[0].title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title>`, s.url);

const mine = (a: Ask) => (a.turns ?? []).filter((t) => t.who === "you").map((t) => t.text.replace(/\s+/g, " ").trim());
/** What the owner has told us about the business in this chat, now and a few messages ago. */
export const told = (a: Ask, w: Want): string => [...new Set([w.facts, ...mine(a).map(newsIn)])].filter(Boolean).slice(0, 5).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(" ").slice(0, 900);
/** "Turn it into a LinkedIn post": the request, and what "it" is. */
const asked = (a: Ask) => (a.focus && /\b(?:it|this|that|same)\b/i.test(a.message) ? `${a.message.slice(0, 500)}" The piece they mean is: "${a.focus.text.replace(/\s+/g, " ").slice(0, 600)}` : a.message);

/** True when something came of it. When nothing did, it isn't counted against them. */
export async function runChat(a: Ask, w: Want, say: (e: ChatEvent) => void, o: { signal: AbortSignal; open?: WallOpts["open"] }): Promise<boolean> {
  if (needsSite(w) && !a.url && !a.words) {
    say({ t: "say", text: "First tell me about your business. Type your website, or describe it in two or three sentences if you don't have one." });
    say({ t: "card", card: { kind: "site" } });
    return false;
  }
  switch (w.does) {
    case "connect": {
      if (w.topic === "slack") {
        say({ t: "say", text: a.slack ? "Add Populr to your Slack, and you can ask for posts there and approve them with a button." : "Slack isn't switched on here yet." });
        if (a.slack) say({ t: "card", card: { kind: "link", href: "/api/slack/install", label: "Add to Slack" } });
        return true;
      }
      if (w.topic) { say({ t: "say", text: "That one connects in Settings." }); say({ t: "card", card: { kind: "link", href: w.topic === "wordpress" ? "/account" : "/studio/integrations", label: "Open Settings" } }); return true; }
      const has = w.apps.filter((x) => (a.connected as App[]).includes(x)), can = w.apps.filter((x) => !has.includes(x) && (a.open as App[]).includes(x)), not = w.apps.filter((x) => !has.includes(x) && !can.includes(x));
      say({ t: "say", text: [has.length ? `${places(has)} ${has.length > 1 ? "are" : "is"} connected already.` : "", can.length ? `Press the button and log in there. You come straight back here.` : "", not.length ? `${places(not)} ${not.length > 1 ? "aren't" : "isn't"} open for connecting yet. I can still write for ${not.length > 1 ? "them" : "it"}, and you copy and post it yourself.` : ""].filter(Boolean).join(" ") });
      if (can.length) say({ t: "card", card: { kind: "connect", apps: can.filter((x): x is keyof typeof PLATFORM => posts(x)) } });
      return true;
    }
    case "send": {
      const app = w.apps[0] ?? a.focus!.app;
      if (!posts(app)) { say({ t: "say", text: app === "reddit" ? "A person has to send this one. Reddit bans accounts that post automatically. Open the piece, copy it, and post it there." : `I can't send this one for you. Open the piece and copy it from there.` }); return true; }
      if (!(a.connected as App[]).includes(app)) {
        const can = (a.open as App[]).includes(app);
        say({ t: "say", text: can ? `Connect ${WORD[app]} first. It takes a minute, and then this can go out.` : `${WORD[app]} isn't open for connecting yet. Open the piece, copy the words, save the picture, and post it yourself.` });
        if (can) say({ t: "card", card: { kind: "connect", apps: [app as keyof typeof PLATFORM] } });
        return true;
      }
      say({ t: "say", text: w.at ? `Ready to go to ${WORD[app]} ${sayWhen(w.at, a.now, a.tz)}. Press the button and it's set.` : `Ready for ${WORD[app]}. Press the button and it goes out.` });
      say({ t: "card", card: { kind: "send", app, at: w.at } });
      return true;
    }
    case "posts": say({ t: "say", text: "Here is what's lined up and what went out." }); say({ t: "card", card: { kind: "posts" } }); return true;
    case "news": say({ t: "card", card: { kind: "news", question: a.message } }); return true;
    case "find":
      say({ t: "say", text: w.search ? `I'll read the website of each business, write each one its own email, and send them one at a time from your own address while you watch.` : "Tell me what kind of business would buy from you, and where. Like: dentists in Pune." });
      if (w.search) say({ t: "card", card: { kind: "find", search: w.search } });
      return true;
    case "picture":
      say({ t: "card", card: { kind: "picture", app: w.apps[0] ?? a.focus?.app ?? null, show: w.show || a.focus?.title || w.topic || a.message.slice(0, 200), line: w.line } });
      return true;
    case "site": return wall(a, { ...w, apps: ["google"] }, ["google"], say, o, "Checking how your website looks to Google and to AI assistants.");
    case "write": {
      const apps = placesFor(w, a);
      return wall(a, w, apps, say, o, `On it. ${apps.length === 1 ? `The ${apps[0] === "blog" ? "blog" : WORD[apps[0]]} agent reads` : `${apps.length} agents read`} ${a.words ? "what you told us" : "your website"} first, then write${apps.length === 1 ? "s" : ""}. Every line gets checked before it's called finished.`);
    }
    case "change": return change(a, w, say, o.signal);
    default: return answer(a, say, o.signal);
  }
}

async function wall(a: Ask, w: Want, apps: App[], say: (e: ChatEvent) => void, o: { signal: AbortSignal; open?: WallOpts["open"] }, first: string): Promise<boolean> {
  say({ t: "say", text: first });
  say({ t: "start", apps });
  const done = await runWall(a.words ? FROM_OWNER : a.url!, (e) => say({ t: "wall", e }), {
    words: a.words, apps, brand: a.brand, lang: a.lang, avoid: a.avoid, insist: true, signal: o.signal, open: o.open,
    ...(w.does === "write" && (w.topic || w.facts || a.focus) ? { ask: asked(a) } : {}), facts: told(a, w),
  });
  if (o.signal.aborted || !done) return done > 0;
  // Asked for it to go out as well, so the button is there as soon as the piece is.
  if (w.send) for (const app of apps) if ((a.connected as App[]).includes(app)) say({ t: "card", card: { kind: "send", app, at: w.at } });
  if (w.send && !apps.some((x) => (a.connected as App[]).includes(x))) {
    const can = apps.filter((x): x is keyof typeof PLATFORM => (a.open as App[]).includes(x));
    say({ t: "say", text: can.length ? `To post ${can.length > 1 ? "these" : "this"}, connect ${places(can)} first.` : "I can't post there for you yet. Open the piece, copy it, and post it yourself." });
    if (can.length) say({ t: "card", card: { kind: "connect", apps: can } });
  }
  return true;
}

async function change(a: Ask, w: Want, say: (e: ChatEvent) => void, signal: AbortSignal): Promise<boolean> {
  const was = a.focus!, app = was.app;
  if (app === "google") { say({ t: "say", text: "That one is a fix for your website, so there's nothing to reword. Ask me for a different one if it doesn't suit you." }); return false; }
  const site = await read(a, say);
  if (!site) return false;
  // Shorter must not lose the news, so what they said when they first asked for it still counts.
  const known = andTheOwnerSays(site, [told(a, w), ...mine(a).slice(-4)].filter(Boolean).join("\n").slice(0, 1_600));
  say({ t: "start", apps: [app], change: true });
  const work = await rewrite(known, was, a.message, { brand: nameOf(a, site), lang: a.lang, signal, salt: `${a.now}`, watch: (e) => { if (!signal.aborted) say({ t: "wall", e: "draft" in e ? { t: "draft", app, text: e.draft } : { t: "strike", app: app as WrittenApp, said: e.fixing } }); } });
  if (signal.aborted) return true;
  if (!work) { say({ t: "wall", e: { t: "fail", app, message: BUSY } }); return false; }
  say({ t: "wall", e: { t: "done", app, made: { title: was.title, quote: was.quote, work } } });
  return true;
}

async function read(a: Ask, say: (e: ChatEvent) => void): Promise<SiteRead | null> {
  try { return await siteOf(a); }
  catch (e) { if (!(e instanceof SiteUnreadable)) throw e; say({ t: "error", message: `${e.message} Check the address, or try again in a minute.` }); return null; }
}

export const answerPrompt = (a: Ask, site: SiteRead, brand: string) => [
  `You are Populr, the marketing team for one business. Its owner is talking to you in a chat.`,
  whose(site, brand), ``, forPrompt(site, 4_500), ``,
  a.board ? `THEIR DASHBOARD TODAY\n${a.board}\n` : ``,
  a.turns?.length ? `EARLIER IN THE CHAT\n${a.turns.slice(-6).map((t) => `${t.who === "you" ? "Owner" : "You"}: ${t.text.replace(/\s+/g, " ").slice(0, 400)}`).join("\n")}\n` : ``,
  a.focus ? `On their screen is the ${WORD[a.focus.app]} piece "${a.focus.title}":\n${a.focus.text.slice(0, 900)}\n` : ``,
  `THE OWNER SAYS: "${a.message.slice(0, 1_500)}"`, ``,
  `Answer them.`,
  `- Start with the answer itself. 30 to 110 words, in short paragraphs or up to 4 short lines starting "- ". Plain words, the way a colleague talks.`,
  `- Be exact about this business: name its real product, price or page from above. Advice that would suit any company is no use to them.`,
  `- Never invent a number, a result, a customer, a study or a trend. You can't see their sales, followers or visitors, so say so if it matters.`,
  `- Say nothing about another company that isn't written above. If you don't know, say that in a few words.`,
  `- Never say you have done something, posted something or connected something. In this chat you can write posts, emails and pages, make pictures, change what is on the screen, fix their Google listing, find businesses to email, and post or schedule once they press the button. If one of those would help, end with the exact words they could type, in quotation marks.`,
  `- No headings, no bold, no emoji, no dashes between clauses.`,
  isEnglish(languageCode(a.lang)) ? `` : `- Answer in the language they wrote in. Their business writes in ${language(languageCode(a.lang)).name}.`,
].filter((l, i, all) => l !== "" || all[i - 1] !== "").join("\n");

async function answer(a: Ask, say: (e: ChatEvent) => void, signal: AbortSignal): Promise<boolean> {
  if (asksAboutIdentity(a.message)) { say({ t: "say", text: IDENTITY_ANSWER }); return false; }
  const site = await read(a, say);
  if (!site) return false;
  const r = await generateText({ prompt: answerPrompt(a, site, nameOf(a, site)), thinkBriefly: true, maxTokens: 700, temperature: 0.4, preferProvider: "groq", cacheSalt: `chat:${a.now}`, signal }).catch(() => null);
  if (signal.aborted) return true;
  const text = r?.ok ? scrubIdentity(r.text.trim()).text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/^#{1,4}\s+/gm, "").replace(/ [–—] /g, ", ").trim() : "";
  if (!text) { say({ t: "error", message: BUSY }); return false; }
  say({ t: "say", text });
  return true;
}
