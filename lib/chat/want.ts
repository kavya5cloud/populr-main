import { isResearchQuestion } from "@/lib/agents/live/intent";
import { extractJson } from "@/lib/llm-json";
import { APPS, PLATFORM, POSTING_APPS, type App, type PostingApp } from "@/lib/live/types";
import { generateText } from "@/lib/services/llm";
import { DOES, type Ask, type Does, type Want } from "./types";
import { whenIn } from "./when";

// What did they ask for?
//
// The short, clear ones are settled here in code: "post it", "connect Instagram", "what's
// scheduled". They cost nothing and answer at once. Everything else is one small question to the
// AI, whose answer is checked against what was really typed. If it can't be reached, the words
// decide. It never decides that something should be sent without saying so on the screen.

const NAMES: [RegExp, App][] = [
  [/\blinked ?in\b/i, "linkedin"], [/\b(?:twitter|tweets?|(?:on|to|for|in|an?|and|,) x|x (?:post|thread|account)|x\.com)\b|^x$/i, "x"], [/\b(?:instagram|insta|ig|reels?)\b/i, "instagram"],
  [/\b(?:facebook|fb)\b/i, "facebook"], [/\bthreads\b/i, "threads"], [/\breddit\b/i, "reddit"], [/\b(?:blog|article|landing page)s?\b/i, "blog"], [/\bcold e-?mails?\b|\be-?mail\b/i, "email"],
];
const named = (said: string): App[] => NAMES.flatMap(([re, app]) => (re.test(said) ? [app] : []));
/** Where the subject starts. In "a LinkedIn post saying we now write cold emails", the emails are the news and not the place. */
const SUBJECT = /\b(?:saying|says?|about|announc(?:e|ing)|telling|tell|explain(?:ing)?|mention(?:ing)?|that|because)\b/i;
/** The places they want something written for, and not the ones they only talk about. */
export function appsIn(said: string): App[] {
  const at = said.search(SUBJECT), all = named(said);
  const before = at > 0 ? named(said.slice(0, at)) : [];
  if (!before.length) return all;
  // "…about our price, and put it on X too" is still a place.
  const tail = said.slice(at), after = NAMES.flatMap(([re, app]) => ((app === "x" ? /\b(?:on|to|for) (?:x|twitter)\b/i : new RegExp(`\\b(?:on|to|for) (?:my |our |the )?(?:${re.source})`, "i")).test(tail) ? [app] : []));
  return all.filter((a) => before.includes(a) || (after.includes(a) && a !== "email" && a !== "blog"));
}
const TELLS = /\b(?:saying|says|announc(?:e|ing)|tell(?:ing)? (?:people|them|everyone|customers|the world)|mention(?:ing)?|to say|let(?:ting)? (?:people|them|everyone|customers) know)\b(?: that\b)?[:,]?\s+([\s\S]+)$/i;
const THEN = /(?:[,;]?\s+(?:and|then|and then)|[.!?;,])\s+(?:please )?(?:post|schedule|send|publish|share|put|make it|add|draw|use|keep it)\b[\s\S]*$/i;
const WHERE = /\s+(?:on|for) (?:my |our |the )?(?:linked ?in|x|twitter|instagram|insta|facebook|fb|threads|reddit|all socials?)\b[\s\S]{0,60}$/i;
/** "…saying we now deliver to Goa, and post it at 9": the news in the middle. Theirs, word for word. */
export function newsIn(said: string): string {
  const t = said.match(TELLS)?.[1].replace(THEN, "").replace(WHERE, "").replace(/\s+/g, " ").trim() ?? "";
  return t.split(" ").length >= 3 ? t.slice(0, 400) : "";
}
const EVERYWHERE = /\b(?:all (?:the |my |our )?(?:apps|places|channels|platforms|socials?|of them)|everywhere|every (?:app|platform|channel)|all socials?)\b/i;
const posting = (a: App): a is PostingApp => a in PLATFORM;

const BLANK: Want = { does: "answer", apps: [], topic: "", facts: "", send: false, at: null, show: "", line: "", search: "" };
/** "Post it", and the ways people say it. Nothing else in the sentence, or it's about something new. */
const SEND_IT = /^(?:ok(?:ay)?|yes|yeah|yep|perfect|great|good|nice|love it|looks good|go ahead|please|now|then|and|just|,|\.|!|\s)*(?:(?:can|could) you )?(?:please )?(?:post|publish|send|schedule|share|approve|ship|put)\s+(?:it|this|that|them|this one|that one|these|those)\b/i;
const YES = /^(?:yes|yeah|yep|ok(?:ay)?|sure|go ahead|do it|go|send|post|publish|approve|approved)[\s.!,]*(?:please|now|do it|go ahead)?[\s.!]*$/i;
const CONNECT = /\b(?:connect|link|hook up|integrate|add|log ?in to|sign ?in to|reconnect)\b/i;
const POSTS = /\b(?:what(?:'s| is| do i have| have i| will)?|show|list|see|when|which|any)\b.*\b(?:scheduled|going out|coming up|queued?|next post|been posted|went out|have i posted|my posts|upcoming)\b|^(?:my )?(?:schedule|calendar|queue|posts)\??$/i;
const QUESTION = /^(?:what|why|how|who|when|where|which|is|are|do|does|did|can|could|should|would|will)\b/i;

/** The ones that need no thinking. Null means it does. */
export function plainly(a: Ask): Want | null {
  const said = a.message.trim(), apps = appsIn(said), short = said.split(/\s+/).length <= 14;
  if (a.focus && short && (SEND_IT.test(said) || YES.test(said))) return { ...BLANK, does: "send", apps: apps.length ? apps : [a.focus.app], send: true, at: whenIn(said, a.now, a.tz) };
  if (POSTS.test(said) && short) return { ...BLANK, does: "posts" };
  if (QUESTION.test(said) && isResearchQuestion(said)) return { ...BLANK, does: "news" };
  if (short && CONNECT.test(said) && !/\b(?:post|write|email|page|section)\b/i.test(said)) {
    const which = apps.filter(posting);
    if (/\b(?:slack|google|search console|whatsapp|wordpress)\b/i.test(said) && !which.length) return { ...BLANK, does: "connect", topic: said.match(/\b(slack|google|search console|whatsapp|wordpress)\b/i)![1].toLowerCase() };
    if (which.length || /\b(?:accounts?|apps?|socials?|social media|everything)\b/i.test(said)) return { ...BLANK, does: "connect", apps: which.length ? which : [...POSTING_APPS] };
  }
  return null;
}

/** From the words alone, for when the AI can't be asked. */
export function guess(a: Ask): Want {
  const said = a.message.trim(), apps = appsIn(said), at = whenIn(said, a.now, a.tz), send = at !== null || /\b(?:and|then) (?:post|publish|send|schedule) (?:it|them|this)\b/i.test(said);
  const base = { ...BLANK, apps, at, send, facts: newsIn(said) };
  if (/\b(?:find|look for|get me)\b.*\b(?:customers|clients|leads|businesses|companies|people|buyers)\b|\bcold e-?mail(?:s|ing)?\b.*\b(?:to|for|many|bunch|\d+)\b/i.test(said)) return { ...base, does: "find", search: said.replace(/^.*?\b(?:find|look for|get me|e-?mail(?:s|ing)?(?: to)?)\b\s*(?:me |some |\d+ |a bunch of )?/i, "").slice(0, 80) };
  if (/\b(?:fix|improve|check)\b.*\b(?:site|website|seo|google)\b/i.test(said)) return { ...base, does: "site", apps: [] };
  if (a.focus && !/\b(?:new|another|write|create)\b/i.test(said) && /\b(?:make it|shorter|longer|funnier|simpler|change|remove|add|rewrite|translate|less|more|instead|tone|in (?:hindi|tamil|spanish|french|german|marathi|telugu|kannada|bengali))\b/i.test(said)) return { ...base, does: "change", apps: [a.focus.app] };
  if (/\b(?:picture|image|photo|graphic|illustration|drawing|draw)\b/i.test(said) && !/\b(?:post|caption|write)\b/i.test(said)) return { ...base, does: "picture", show: said };
  if (!QUESTION.test(said) && (apps.length || /\b(?:write|post|caption|draft|create|make)\b/i.test(said))) return { ...base, does: "write", topic: said.slice(0, 200) };
  return base;
}

const prompt = (a: Ask) => [
  `A business owner is typing to the assistant that does their marketing. Say what they want. Don't do it.`,
  a.turns?.length ? `EARLIER\n${a.turns.slice(-4).map((t) => `${t.who === "you" ? "Owner" : "Assistant"}: ${t.text.replace(/\s+/g, " ").slice(0, 220)}`).join("\n")}` : ``,
  a.focus ? `ON THEIR SCREEN: a ${a.focus.app} piece called "${a.focus.title}". It starts: "${a.focus.text.replace(/\s+/g, " ").slice(0, 160)}"` : `ON THEIR SCREEN: nothing yet`,
  `THE OWNER TYPES: "${a.message.slice(0, 1_200)}"`,
  ``,
  `"does" is one of:`,
  `write: wants new words. A post, a caption, an article, an email, a reply, or "do my marketing today".`,
  a.focus ? `change: wants the piece on their screen to be different. Shorter, another tone, another language, something added or taken out.` : ``,
  `picture: wants a picture and no new words.`,
  `connect: wants to connect an account.`,
  a.focus ? `send: wants the piece on their screen to go out.` : ``,
  `posts: asks what is scheduled or what went out.`,
  `site: wants their website, SEO or how they show on Google fixed.`,
  `find: wants customers or businesses found, or an email sent to many of them.`,
  `news: asks what is happening in their market, or about competitors or trends.`,
  `answer: a question, advice, or talk.`,
  ``,
  `"apps": the places they name, from ${[...APPS.filter((x) => x !== "google"), "threads"].join(", ")}. Empty if they name none. "all" on its own if they want everywhere.`,
  `"topic": what it should be about, in under 15 of their words. Empty if they left it open.`,
  `"facts": what they say here about the business that would go in the writing, copied word for word. An offer, a date, a price, some news. Never their instruction. Empty if there is none.`,
  `"send": true only if they ask for it to be posted or scheduled.`,
  `"show": for a picture, what should be in it. "line": the exact words they want on it, if they gave any.`,
  `"search": for find, the kind of business and the place, such as "dentists in Pune".`,
  ``,
  `Return ONLY JSON: {"does":string,"apps":string[],"topic":string,"facts":string,"send":boolean,"show":string,"line":string,"search":string}`,
].filter(Boolean).join("\n");

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Only what they really typed. The next step treats it as true, so a model's own idea must not get in. */
const theirs = (part: string, said: string) => { const has = new Set(words(said)), w = words(part); return w.length > 0 && w.every((x) => has.has(x)) ? part : ""; };

export function readWant(raw: unknown, a: Ask): Want | null {
  const d = (raw ?? {}) as Record<string, unknown>, does = DOES.find((x) => x === str(d.does, 20).toLowerCase()) as Does | undefined;
  if (!does || ((does === "change" || does === "send") && !a.focus)) return null;
  const list = Array.isArray(d.apps) ? d.apps.map((x) => str(x, 20).toLowerCase()) : [], asked = appsIn(a.message), spoken = named(a.message);
  const all = EVERYWHERE.test(a.message), from = [...APPS.filter((x) => x !== "google"), "threads" as const].filter((x) => asked.includes(x) || (list.includes(x) && !spoken.includes(x)));
  const at = whenIn(a.message, a.now, a.tz);
  return {
    does, apps: all ? (a.connected.length ? [...a.connected] : APPS.filter(posting)) : does === "change" || (does === "send" && !from.length) ? [a.focus!.app] : from,
    topic: str(d.topic, 200), facts: [theirs(str(d.facts, 400), a.message), newsIn(a.message)].sort((x, y) => y.length - x.length)[0], send: does === "send" || (d.send === true && does === "write") || (does === "write" && at !== null), at,
    show: str(d.show, 300), line: theirs(str(d.line, 140), a.message), search: str(d.search, 80),
  };
}

export async function wantOf(a: Ask, signal?: AbortSignal): Promise<Want> {
  const clear = plainly(a);
  if (clear) return clear;
  const r = await generateText({ prompt: prompt(a), json: true, small: true, thinkBriefly: true, maxTokens: 500, temperature: 0, preferProvider: "groq", signal }).catch(() => null);
  if (r?.ok) { try { const w = readWant(extractJson(r.text), a); if (w) return w; } catch { /* the words decide */ } }
  return guess(a);
}

/** Where to write for when they didn't say. What is connected first, since that can go out today. */
export const placesFor = (w: Want, a: Ask): App[] => w.apps.length ? w.apps : a.connected.length ? a.connected.slice(0, 3) : ["linkedin", "x", "instagram"];
