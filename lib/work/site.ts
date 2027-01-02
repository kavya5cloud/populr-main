import { FROM_OWNER, JUST_SAID } from "./types";
import { safeFetchText } from "@/lib/net/safe-fetch";
import { runChecks, scoreChecks, type Check } from "@/lib/check/checks";
import { readPageFacts } from "@/lib/site-audit/audit";

// Reading a business's site the way a new hire would: the home page, then the few pages that
// say what it sells, what it costs and who runs it.
//
// The summary the model used to get was a title, a description and four paragraphs, which is
// why nothing it wrote could name a product or a price.

type Fetch = typeof safeFetchText;

export type SitePage = { url: string; title: string; description: string; text: string };
export type SiteRead = { url: string; domain: string; at: number; score: number; checks: Check[]; pages: SitePage[] };

export class SiteUnreadable extends Error {}

const UA = { "User-Agent": "PopulrCheck/1.0 (+https://www.trypopulr.in/check)" };
const MORE_PAGES = 5;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", rupee: "₹", euro: "€", pound: "£", times: "×", middot: "·", bull: "•" };
const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => safeChar(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
const safeChar = (n: number) => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : " ");

/**
 * Without the parts a page says aren't its text: a picture made of markup (role="img") and what
 * it keeps out of search results (data-nosnippet). Product demos live there, and a demo's sample
 * customer is not a customer. Hidden panels stay: that is where most sites keep their FAQ answers.
 */
export function withoutSamples(html: string): string {
  const tag = /<(\/?)([a-z][\w-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;
  let out = "", from = 0, skipping = "", depth = 0;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    const [whole, close, name, attrs] = m, closed = attrs.endsWith("/");
    if (skipping) {
      if (name.toLowerCase() !== skipping || closed) continue;
      depth += close ? -1 : 1;
      if (depth === 0) { skipping = ""; from = m.index + whole.length; }
    } else if (!close && !closed && !/^(img|input|br|hr|meta|link|source)$/i.test(name) && /\s(?:role=["']?img\b|data-nosnippet\b)/i.test(attrs)) {
      out += html.slice(from, m.index) + "\n"; skipping = name.toLowerCase(); depth = 1; from = m.index;
    }
  }
  // Never closed means the markup is broken, not that the rest of the page is a sample.
  return out + html.slice(from);
}

/**
 * The words a visitor sees, a line for each block. Menus and repeated furniture come out once:
 * lines already seen on an earlier page are dropped by the caller through `seen`.
 */
export function visibleText(html: string, seen: Set<string> = new Set()): string {
  const body = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
  const text = decode(withoutSamples(body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|iframe|select)\b[^>]*>[\s\S]*?<\/\1>/gi, " "))
    .replace(/<\/?(?:p|div|section|article|header|footer|main|nav|aside|li|ul|ol|h[1-6]|tr|td|th|table|br|hr|button|figure|figcaption|blockquote|form|label|dt|dd|summary|details)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "));
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    const key = line.toLowerCase();
    // One or two words is a menu item, unless it carries a number: "₹450" is worth keeping.
    if (line.length < 3 || (line.split(" ").length < 3 && !/\d/.test(line)) || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out.join("\n");
}

const TELLING = /\/(about|our-story|story|who-we-are|products?|collections?|shop|store|menu|services?|solutions?|features?|pricing|plans|faqs?|how-it-works|work|portfolio|customers|locations?|contact)\b/i;
const FURNITURE = /\/(login|log-in|signin|sign-in|signup|register|account|cart|checkout|wishlist|search|privacy|terms|refund|shipping-policy|policies|cookie|legal|careers?|jobs|cdn-cgi|wp-admin|feed|tag|author)\b|\.(pdf|jpe?g|png|webp|svg|zip|xml|json|mp4)$/i;

const RECRUITS = /\/(?:for-)?(?:creators?|influencers?|ambassadors?|affiliates?|partners?|resellers?|sellers?|vendors?|suppliers?|contributors?|careers?|jobs|hiring|work-with-us|join(?:-us|-our-team|-the-team)|become-[\w-]+)\/?$/i;
/** A page that speaks to people who'd work with the business, not to those who'd buy from it. */
export const recruits = (url: string): boolean => RECRUITS.test(new URL(url).pathname);

/** The pages most likely to say something, best first. */
export function pagesWorthReading(links: string[], home: string): string[] {
  const start = home.replace(/[?#].*$/, "").replace(/\/$/, "");
  const seen = new Set([start]);
  return links
    .map((l) => l.replace(/[?#].*$/, "").replace(/\/$/, ""))
    // The path only: on login.example or shop.example the name isn't a page.
    .filter((l) => !FURNITURE.test(new URL(l).pathname) && !seen.has(l) && seen.add(l))
    .map((l, i) => ({ l, rank: (TELLING.test(new URL(l).pathname) ? 0 : 100) + new URL(l).pathname.split("/").filter(Boolean).length * 10 + i / 100 }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MORE_PAGES)
    .map((x) => x.l);
}

const page = (html: string, url: string, seen: Set<string>): SitePage => {
  const f = readPageFacts(html, url);
  return { url, title: (f.title ?? "").trim(), description: (f.description ?? "").trim(), text: visibleText(html, seen) };
};

const recent = new Map<string, SiteRead>();
const KEEP_MS = 15 * 60_000;

export async function readSite(url: string, opts: { fetch?: Fetch; now?: number } = {}): Promise<SiteRead> {
  const fetch = opts.fetch ?? safeFetchText, now = opts.now ?? Date.now();
  const had = recent.get(url);
  if (had && now - had.at < KEEP_MS && !opts.fetch) return had;

  let home: { url: string; status: number; text: string };
  try { home = await fetch(url, { timeoutMs: 10_000, maxBytes: 3_000_000, headers: UA }); }
  catch { throw new SiteUnreadable("The site didn't answer."); }
  if (home.status >= 400 || !home.text) throw new SiteUnreadable(`The site answered with an error (${home.status}).`);

  const origin = new URL(home.url).origin;
  const get = async (u: string, maxBytes: number, timeoutMs = 5_000) => {
    try { const r = await fetch(u, { timeoutMs, maxBytes, headers: UA }); return r.status === 200 ? r : null; } catch { return null; }
  };
  const more = pagesWorthReading(readPageFacts(home.text, home.url).links, home.url);
  const [robots, llms, sitemap, ...others] = await Promise.all([
    get(`${origin}/robots.txt`, 200_000), get(`${origin}/llms.txt`, 200_000), get(`${origin}/sitemap.xml`, 500_000),
    ...more.map((u) => get(u, 2_000_000)),
  ]);

  const domain = new URL(home.url).hostname.replace(/^www\./, "");
  const result = scoreChecks(domain, home.url, runChecks({ finalUrl: home.url, html: home.text, robots: robots?.text ?? null, llms: llms?.text ?? null, sitemap: sitemap?.text ?? null }), now);
  const seen = new Set<string>();
  const pages = [page(home.text, home.url, seen)];
  // Same address after a redirect means the same page: a missing /about that lands on home.
  for (const o of others) if (o && !pages.some((p) => p.url === o.url)) pages.push(page(o.text, o.url, seen));

  const read: SiteRead = { url: home.url, domain, at: now, score: result.score, checks: result.checks, pages };
  if (!opts.fetch) {
    if (recent.size > 40) recent.delete(recent.keys().next().value!);
    recent.set(url, read);
  }
  return read;
}

/** There is no website: the owner typed the words. */
export const fromOwner = (site: string | Pick<SiteRead, "url">): boolean => (typeof site === "string" ? site : site.url) === FROM_OWNER;

/** A business with no website. What its owner says about it stands where the site's own words would. */
export function siteFromOwner(name: string, about: string, now: number = Date.now()): SiteRead {
  return { url: FROM_OWNER, domain: name, at: now, score: 0, checks: [], pages: [{ url: FROM_OWNER, title: name, description: "", text: about.trim().replace(/([.!?।])[ \t]+(?=\S)/g, "$1\n") }] };
}

/** The site, and something its owner has just told us. The site itself is shared, so this is a copy. */
export const andTheOwnerSays = <T extends Pick<SiteRead, "pages">>(site: T, said: string): T =>
  said.trim() ? { ...site, pages: [...site.pages, { url: JUST_SAID, title: "", description: "", text: said.trim().replace(/([.!?।])[ \t]+(?=\S)/g, "$1\n") }] } : site;

/** How a prompt says whose words it is working from. */
export const whose = (site: SiteRead, brand: string): string => (fromOwner(site)
  ? `You write for one business: ${brand}, which has no website. Everything you know about it is what its owner says below.`
  : `You write for one business: ${brand}, which owns ${site.domain}. Everything you know about it is what its own site says below.`);

/** Everything the site says, for looking things up in. */
export const allText = (site: SiteRead) => site.pages.map((p) => `${p.title}\n${p.description}\n${p.text}`).join("\n");

/** What a prompt is told about a page before its words. The business with no website has one "page", and it is its owner talking. */
export const pageHead = (p: SitePage): string[] => p.url === FROM_OWNER ? ["THE OWNER SAYS (where you are told \"the site\", it means this):"] : p.url === JUST_SAID ? ["THE OWNER SAYS TODAY (this counts as being on the site):"] :
  [`PAGE ${p.url}${recruits(p.url) ? " (written for people who work with this business, not for its customers)" : ""}`, p.title && `Title: ${p.title}`, p.description && `Description: ${p.description}`].filter(Boolean);

/** The site as a prompt gets it: each page under its address, the longest cut first. */
export function forPrompt(site: SiteRead, budget = 8_000, first?: string): string {
  const order = [...site.pages].sort((a, b) => Number(b.url === first) - Number(a.url === first));
  const share = Math.floor(budget / Math.max(1, order.length));
  let spare = budget - order.reduce((n, p) => n + Math.min(share, p.text.length), 0);
  return order.map((p) => {
    const extra = Math.min(Math.max(0, p.text.length - share), Math.max(0, spare));
    spare -= extra;
    return [...pageHead(p), p.text.slice(0, Math.min(share, p.text.length) + extra)].filter(Boolean).join("\n");
  }).join("\n\n");
}

const flat = (s: string) => s.toLowerCase().replace(/[“”"'’‘`]/g, "").replace(/[^\p{L}\p{N}₹$€£%.]+/gu, " ").replace(/\s*\.+(?=\s|$)/g, "").trim();

/** The page a quote is really on, or null. Quotes and spacing may differ; the words may not. */
export function pageSaying(site: Pick<SiteRead, "pages">, quote: string): SitePage | null {
  const q = flat(quote);
  if (q.length < 8) return null;
  return site.pages.find((p) => flat(`${p.title}\n${p.description}\n${p.text}`).includes(q)) ?? null;
}
