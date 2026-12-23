// Creators a business can ask to film for it.
//
// Two kinds, kept apart. People who joined through /creators and were approved, and anyone the
// business finds and saves for itself. Nobody is listed on Populr because we found their
// profile: being findable isn't the same as asking to be contacted by strangers.

export const NICHES = ["Food", "Local places", "Fashion", "Beauty", "Home", "Fitness", "Travel", "Tech", "Education", "Parenting", "Health", "Business"] as const;
export type Niche = (typeof NICHES)[number];
export const isNiche = (v: unknown): v is Niche => (NICHES as readonly unknown[]).includes(v);

export const STAGES = ["saved", "messaged", "agreed", "filmed"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { saved: "Saved", messaged: "Messaged", agreed: "Agreed", filmed: "Filmed" };
export const isStage = (v: unknown): v is Stage => (STAGES as readonly unknown[]).includes(v);

export type ProfileLink = { platform: "instagram" | "youtube"; handle: string; url: string };

/** What a business sees. There is no email in this type, so there is none to leak. */
export type ListedCreator = {
  id: string; name: string; platform: ProfileLink["platform"]; handle: string; url: string;
  city: string; languages: string; niches: Niche[]; rate: string | null;
};
export type CreatorStatus = "new" | "approved" | "rejected";
/** What the person approving sees. */
export type CreatorRow = ListedCreator & { email: string; status: CreatorStatus; createdAt: number };

export type Saved = { id: string; name: string; platform: ProfileLink["platform"]; url: string; stage: Stage; updatedAt: number };

const NOT_PROFILES = new Set(["p", "reel", "reels", "explore", "stories", "tv", "accounts", "watch", "shorts", "results", "feed", "playlist", "about", "legal"]);

/**
 * A profile address on Instagram or YouTube, tidied, or null.
 *
 * Only those two hosts, and rebuilt from the parts rather than passed through: these links are
 * typed by strangers and shown to customers.
 */
export function profileLink(raw: unknown): ProfileLink | null {
  if (typeof raw !== "string" || raw.length > 300) return null;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const first = parts[0] ?? "";
  if (host === "instagram.com") {
    if (!/^[\w.]{1,30}$/.test(first) || NOT_PROFILES.has(first.toLowerCase())) return null;
    return { platform: "instagram", handle: `@${first}`, url: `https://www.instagram.com/${first}/` };
  }
  if (host === "youtube.com") {
    if (/^@[\w.\-·]{2,60}$/u.test(first)) return { platform: "youtube", handle: first, url: `https://www.youtube.com/${first}` };
    if (["channel", "c", "user"].includes(first) && /^[\w-]{2,60}$/.test(parts[1] ?? "")) {
      return { platform: "youtube", handle: parts[1], url: `https://www.youtube.com/${first}/${parts[1]}` };
    }
  }
  return null;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export type JoinInput = { name: string; email: string; link: ProfileLink; city: string; languages: string; niches: Niche[]; rate: string | null };

/** What someone sent to join, or which parts of it need fixing. */
export function readJoin(raw: Record<string, unknown>): { ok: true; value: JoinInput } | { ok: false; hint: string } {
  const name = text(raw.name, 80), email = text(raw.email, 200).toLowerCase(), city = text(raw.city, 80), languages = text(raw.languages, 120);
  const link = profileLink(raw.profile);
  const niches = [...new Set((Array.isArray(raw.niches) ? raw.niches : []).filter(isNiche))].slice(0, 4);
  const no = (hint: string) => ({ ok: false as const, hint });
  if (!name) return no("Add your name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no("Check your email address.");
  if (!link) return no("Paste the link to your Instagram or YouTube profile.");
  if (!city) return no("Add your city, so businesses near you can find you.");
  if (!niches.length) return no("Pick at least one thing you film.");
  if (raw.consent !== true) return no("Tick the box to say you're 18 or over and happy to be shown.");
  return { ok: true, value: { name, email, link, city, languages, niches, rate: text(raw.rate, 60) || null } };
}
