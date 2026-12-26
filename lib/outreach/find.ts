import { hostOf } from "./types";

// Finding businesses of one kind.
//
// With a place, the search is for places on a map, which gives each business's own website.
// Without one ("Shopify stores") it's an ordinary web search. Either way all we keep from the
// answer is where to look: names and addresses come from the business's own site, read by us.
// The search company's results aren't ours to store.

/** Directories, marketplaces, social networks and news: pages about businesses, not businesses. */
const ABOUT_BUSINESSES = /(?:^|\.)(?:facebook|instagram|linkedin|twitter|x|youtube|tiktok|pinterest|threads|reddit|quora|medium|substack|wikipedia|wikidata|yelp|tripadvisor|trustpilot|yell|yellowpages|foursquare|justdial|indiamart|sulekha|tradeindia|urbancompany|zomato|swiggy|magicpin|dineout|eazydiner|opentable|thefork|deliveroo|ubereats|doordash|booking|agoda|airbnb|expedia|makemytrip|practo|zocdoc|houzz|bark|thumbtack|checkatrade|clutch|goodfirms|sortlist|designrush|upwork|fiverr|freelancer|g2|capterra|getapp|crunchbase|tracxn|zoominfo|apollo|rocketreach|glassdoor|indeed|naukri|ambitionbox|behance|dribbble|google|apple|bing|amazon|flipkart|ebay|etsy|forbes|timeout|timesofindia|hindustantimes|theguardian|bbc|nytimes|github|linktr|wa|t|bit|maps|goo)\.(?:[a-z]{2,4})(?:\.[a-z]{2})?$|\.(?:gov|edu|mil)(?:\.[a-z]{2})?$|\.(?:gov|ac|nic)\.[a-z]{2}$/i;
const LIST_TITLE = /\b(?:top|best)\s+\d+\b|\b\d+\s+(?:best|top|great)\b|\b(?:best|top)\b.{1,60}\bin\b|\bdirectory\b|\blist of\b|\bnear (?:me|you)\b|\bjobs?\b/i;

export const searchConfigured = () => Boolean(process.env.BRAVE_SEARCH_API_KEY);

export type Search = { ok: true; hosts: string[]; more: boolean } | { ok: false; reason: "off" | "busy" | "failed" };

type Hit = { url?: unknown; title?: unknown };

/** The businesses in an answer, each once, without the pages that only list them. */
export function businessesIn(hits: Hit[], opts: { places: boolean }): string[] {
  const out = new Set<string>();
  for (const h of hits) {
    const host = typeof h?.url === "string" ? hostOf(h.url) : "";
    if (!host.includes(".") || ABOUT_BUSINESSES.test(host)) continue;
    if (!opts.places && typeof h.title === "string" && LIST_TITLE.test(h.title)) continue;
    out.add(host);
  }
  return [...out];
}

async function ask(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<{ ok: true; data: any } | { ok: false; reason: "off" | "busy" | "failed" }> {
  const key = process.env.BRAVE_SEARCH_API_KEY;
  if (!key) return { ok: false, reason: "off" };
  try {
    const r = await fetch(`https://api.search.brave.com/res/v1/${path}?${new URLSearchParams(params)}`, {
      headers: { Accept: "application/json", "X-Subscription-Token": key },
      signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]),
      cache: "no-store",
    });
    if (r.ok) return { ok: true, data: await r.json() };
    // The status and nothing else: what they search for is theirs, and the key is ours.
    console.warn(JSON.stringify({ event: "outreach_search_refused", status: r.status }));
    return { ok: false, reason: r.status === 429 || r.status === 402 ? "busy" : [400, 401, 403].includes(r.status) ? "off" : "failed" };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/** One search. Places come a hundred at a time and web results twenty, by page. */
export async function searchBusinesses(q: { kind: string; place: string; page: number }, signal?: AbortSignal): Promise<Search> {
  if (q.place && q.page === 0) {
    const r = await ask("local/place_search", { q: q.kind, location: q.place.replace(/[^\p{L}\p{N}\s-]+/gu, " ").replace(/\s+/g, " ").trim().toLowerCase(), count: "100" }, signal);
    if (!r.ok) return r;
    return { ok: true, hosts: businessesIn(r.data?.results ?? [], { places: true }), more: true };
  }
  const offset = q.place ? q.page - 1 : q.page;
  if (offset > 9) return { ok: true, hosts: [], more: false };
  const r = await ask("web/search", { q: `${q.kind} ${q.place} contact`.replace(/\s+/g, " ").trim(), count: "20", offset: String(offset), country: "ALL", result_filter: "web" }, signal);
  if (!r.ok) return r;
  return { ok: true, hosts: businessesIn(r.data?.web?.results ?? [], { places: false }), more: offset < 9 && r.data?.query?.more_results_available !== false };
}
