import { blocksWholeSite } from "@/lib/check/checks";
import { safeFetchText } from "@/lib/net/safe-fetch";
import { readPageFacts, type PageFacts } from "@/lib/site-audit/audit";
import { visibleText, type SitePage } from "@/lib/work/site";
import { EMAIL, FREE_MAIL } from "./types";

// Opening one business's site to learn three things: what it's called, what it says about
// itself, and the address it gives people to write to.
//
// Only an address they publish as text or a link counts. Plenty of sites scramble theirs so
// that programs can't collect it, and that is an answer: it isn't unscrambled here. A site
// that shuts out programs, or says it doesn't want sales email, is left alone too.

export type Business = { ok: true; host: string; url: string; name: string; email: string; pages: SitePage[] };
export type Unusable = { ok: false; host: string; why: string };

type Fetch = typeof safeFetchText;

const UA = { "User-Agent": "PopulrCheck/1.0 (+https://www.trypopulr.in/check)" };
const WHY = {
  shut: "Their site didn't open.",
  robots: "Their site asks programs to stay out.",
  asked: "Their site says they don't want sales email.",
  none: "No email address on their site.",
} as const;

const CONTACT = /\/(?:contact|kontakt|contacto|contatti|get-in-touch|reach-us|enquir|inquir|impressum)[\w-]*/i;
const ABOUT = /\/(?:about|our-story|story|who-we-are|team|services?|what-we-do|work|menu|products?)\b/i;

/** "No sales emails, please", in the ways people write it. Not "we never send spam", which is a promise to customers. */
const NO_SALES = /(?<!\b(?:we|we['’]ll|will|never|you)\s)\b(?:no|please (?:do not|don['’]t)|do not|don['’]t)\s+(?:(?:send|email|contact|call)\s+(?:us\s+)?(?:with\s+|for\s+|about\s+)?)?(?:any\s+)?(?:unsolicited|cold|sales|marketing|agency|agencies|seo|spam|solicit\w*)\b(?:\s+(?:or|and|\/)\s+\w+)?(?:\s+(?:e-?mails?|calls?|enquir\w+|inquir\w+|pitch\w*|offers?|messages?|approach\w*|solicit\w*|please))?|nicht ausdrücklich angeforderte[rn]? (?:werbung|informationsmaterial)/i;
export const asksNotTo = (text: string) => NO_SALES.test(text);

const NEVER = /^(?:no-?reply|do-?not-?reply|mailer|bounce\w*|postmaster|webmaster|hostmaster|abuse|security|privacy|gdpr|dpo|dataprotection|datenschutz|legal|compliance|careers?|jobs?|recruit\w*|talent|hr|press|media|invoices?|billing|unsubscribe|example|your-?(?:name|email)|user|name|email|test)$/i;
const FOR_ANYONE = /^(?:info|hello|hi|hey|hallo|contact|contacto|kontakt|enquir(?:y|ies)|inquir(?:y|ies)|sales|office|team|mail|bookings?|reservations?|orders?|admin|studio|shop|store|reception|events|connect|getintouch|ask|partners?(?:hips?)?|business)$/i;
const NOT_REAL = /(?:^|\.)(?:example|domain|yourdomain|yoursite|email|company|sentry|wixpress|sentry-next|mysite|website)\.(?:com|io|net|org)$|\.(?:png|jpe?g|gif|webp|svg|css|js)$/i;

const decodeOnce = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Addresses this page prints or links to, as written. Entity-scrambled and "name [at] domain" ones stay unread. */
export function addressesOn(html: string): string[] {
  const linked = [...html.matchAll(/href\s*=\s*["']\s*mailto:([^"'?]+)/gi)].flatMap((m) => decodeOnce(m[1]).split(","));
  const shown = html
    .replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .match(/[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) ?? [];
  return [...new Set([...linked, ...shown].map((a) => a.trim().replace(/\.$/, "").toLowerCase()).filter((a) => EMAIL.test(a)))];
}

const base = (host: string) => host.split(".").slice(-2).join(".");

/** The best address to write to: the general one on their own domain first. Somebody else's domain is their web designer's. */
export function bestAddress(found: string[], host: string): string {
  const score = (a: string) => {
    const [who, domain] = a.split("@");
    if (NEVER.test(who) || NOT_REAL.test(domain)) return Infinity;
    const own = domain === host || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`) || (base(domain) === base(host) && base(host).length > 7);
    if (!own && !FREE_MAIL.test(domain)) return Infinity;
    return (own ? 0 : 20) + (FOR_ANYONE.test(who) ? 0 : /^(?:support|help|care|service)/i.test(who) ? 5 : 10);
  };
  return found.map((a, i) => ({ a, s: score(a) + i / 1000 })).filter((x) => x.s < Infinity).sort((x, y) => x.s - y.s)[0]?.a ?? "";
}

const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, "");

/** What they call themselves, or nothing. A wrong name in a greeting is worse than none. */
export function nameOf(f: Pick<PageFacts, "title" | "og">, host: string): string {
  const label = slug(host.split(".")[0]);
  const parts = [f.og.siteName ?? "", ...(f.title ?? "").split(/\s+[|–—•·:»-]\s+|\s*[|•·»]\s*|:\s+/)]
    .map((p) => p.replace(/^welcome to\s+/i, "").replace(/\s+/g, " ").replace(/[.,!]+$/, "").trim())
    .filter((p) => p.length > 1 && p.length <= 40 && !/^(?:home(?: ?page)?|index)$/i.test(p) && !/[[\]<>{}@]/.test(p));
  const hit = parts.find((p) => { const s = slug(p); return s.length > 2 && (label.includes(s) || s.includes(label)); });
  return hit ?? "";
}

export async function readBusiness(host: string, opts: { fetch?: Fetch } = {}): Promise<Business | Unusable> {
  const fetch = opts.fetch ?? safeFetchText;
  const get = async (u: string, maxBytes: number, timeoutMs: number) => {
    try { const r = await fetch(u, { timeoutMs, maxBytes, headers: UA }); return r.status === 200 && r.text ? r : null; } catch { return null; }
  };
  const no = (why: keyof typeof WHY): Unusable => ({ ok: false, host, why: WHY[why] });

  const robots = await get(`https://${host}/robots.txt`, 200_000, 4_000);
  if (blocksWholeSite(robots?.text ?? null, "PopulrCheck")) return no("robots");
  const home = (await get(`https://${host}/`, 2_000_000, 8_000)) ?? (await get(`https://www.${host}/`, 2_000_000, 6_000));
  if (!home) return no("shut");

  const facts = readPageFacts(home.text, home.url), links = facts.links.filter((l) => l.replace(/\/$/, "") !== home.url.replace(/\/$/, ""));
  const first = (r: RegExp, n: number) => links.filter((l) => r.test(new URL(l).pathname)).sort((a, b) => a.length - b.length).slice(0, n);
  const more = [...new Set([...first(CONTACT, 2), ...first(ABOUT, 2)])].slice(0, 3);
  const others = (await Promise.all(more.map((u) => get(u, 1_500_000, 6_000)))).filter((r) => r !== null);

  const all = [home, ...others], seen = new Set<string>();
  const pages = all.map((r) => {
    const f = r === home ? facts : readPageFacts(r.text, r.url);
    return { url: r.url, title: (f.title ?? "").trim(), description: (f.description ?? "").trim(), text: visibleText(r.text, seen) };
  });
  if (pages.some((p) => asksNotTo(p.text))) return no("asked");
  const email = bestAddress(all.flatMap((r) => addressesOn(r.text)), host);
  if (!email) return no("none");
  return { ok: true, host, url: home.url, name: nameOf(facts, host), email, pages };
}
