import { usageRepo } from "@/lib/billing/usage-store";
import { creatorRepo } from "./store";
import { profileLink } from "./types";

// Real people who film this, from YouTube's own search.
//
// A search for videos, not for channels: a channel search matches names, and "Bangalore Food"
// in a channel's name says nothing about whether anyone there films. Then the channels behind
// those videos, with the numbers YouTube reports. No score of ours is added, because we would
// be making it up.
//
// Google allows 100 searches a day on a free key and asks that what it returns isn't kept
// more than 30 days. Both are held to here.

const API = "https://www.googleapis.com/youtube/v3";
const KEEP_MS = 29 * 86_400_000;
const SEARCHES_PER_DAY = 95;

export type FoundCreator = {
  name: string; url: string;
  /** Null when the channel hides it. */
  subscribers: number | null;
  /** The video that matched, so you can see how they film. */
  video: { title: string; url: string };
  /** How many of the results were theirs. */
  matches: number;
};
export type YouTubeSearch = { ok: true; found: FoundCreator[] } | { ok: false; reason: "off" | "busy" | "failed" };

export const youtubeConfigured = () => Boolean(process.env.YOUTUBE_API_KEY);

type SearchItem = { id?: { videoId?: string }; snippet?: { channelId?: string; title?: string } };
type ChannelItem = { id?: string; snippet?: { title?: string; customUrl?: string }; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } };

// YouTube returns titles with HTML entities in them.
const plain = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Smaller first, within reason: they answer, and their followers live nearby. */
const reach = (n: number | null) => (n === null ? 3 : n < 500 ? 2 : n <= 100_000 ? 0 : 1);

export function shape(search: SearchItem[], channels: ChannelItem[]): FoundCreator[] {
  const by = new Map<string, { video: { title: string; url: string }; matches: number }>();
  for (const v of search) {
    const ch = v.snippet?.channelId, id = v.id?.videoId;
    if (!ch || !id || !/^[\w-]{6,20}$/.test(id)) continue;
    const seen = by.get(ch);
    if (seen) seen.matches++;
    else by.set(ch, { video: { title: plain(v.snippet?.title ?? "").slice(0, 140), url: `https://www.youtube.com/watch?v=${id}` }, matches: 1 });
  }
  return channels
    .flatMap((c) => {
      const hit = c.id ? by.get(c.id) : undefined;
      const link = profileLink(`https://www.youtube.com/${c.snippet?.customUrl ?? ""}`) ?? profileLink(`https://www.youtube.com/channel/${c.id ?? ""}`);
      if (!hit || !link) return [];
      const n = Number(c.statistics?.subscriberCount);
      return [{ name: plain(c.snippet?.title ?? link.handle).slice(0, 80), url: link.url, subscribers: c.statistics?.hiddenSubscriberCount || !Number.isFinite(n) ? null : n, ...hit }];
    })
    .sort((a, b) => reach(a.subscribers) - reach(b.subscribers) || b.matches - a.matches)
    .slice(0, 12);
}

async function get<T>(path: string, params: Record<string, string>): Promise<{ items?: T[] }> {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  // In a header, so the key is never in an address that ends up in a log.
  const r = await fetch(u, { headers: { "X-goog-api-key": process.env.YOUTUBE_API_KEY! }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`youtube_${r.status}`);
  return r.json();
}

export async function searchYouTube(query: string, now: number = Date.now()): Promise<YouTubeSearch> {
  if (!youtubeConfigured()) return { ok: false, reason: "off" };
  const q = query.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 120);
  if (!q) return { ok: true, found: [] };
  const repo = creatorRepo();
  const hit = (await repo.cached(q, KEEP_MS).catch(() => null)) as FoundCreator[] | null;
  if (hit) return { ok: true, found: hit };

  const used = await usageRepo().add("youtube:search", new Date(now).toISOString().slice(0, 10), 1).catch(() => 0);
  if (used > SEARCHES_PER_DAY) return { ok: false, reason: "busy" };
  try {
    const search = await get<SearchItem>("search", { part: "snippet", type: "video", maxResults: "40", safeSearch: "moderate", regionCode: "IN", q });
    const ids = [...new Set((search.items ?? []).map((v) => v.snippet?.channelId).filter((v): v is string => !!v))].slice(0, 40);
    const channels = ids.length ? await get<ChannelItem>("channels", { part: "snippet,statistics", maxResults: "50", id: ids.join(",") }) : { items: [] };
    const found = shape(search.items ?? [], channels.items ?? []);
    await repo.cache(q, found).catch(() => undefined);
    return { ok: true, found };
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    console.error(JSON.stringify({ event: "youtube_search_failed", code: code.slice(0, 40) }));
    return { ok: false, reason: code === "youtube_403" || code === "youtube_429" ? "busy" : "failed" };
  }
}
