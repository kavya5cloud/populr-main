// Where signups come from — by channel, never by person.
//
// On a visitor's first page view, a small first-party cookie notes the channel that brought
// them: a utm_source (or ?ref=) when the link carried one, otherwise the referring site, and
// the kind of page they landed on. Nothing that identifies anyone — no ID, no IP, no full URL.
// When they sign up or run a check, the server adds one to that channel's count for the day.
//
// That is what says which LinkedIn post or which free tool actually brings accounts. Shared
// by the browser (which sets the cookie) and the server (which reads it back and checks it).

export const SOURCE_COOKIE = "pop_src";
export const SOURCE_MAX_AGE = 30 * 24 * 60 * 60;

export type Touch = { source: string; campaign: string; landing: string };
export const UNKNOWN: Touch = { source: "unknown", campaign: "", landing: "" };

// Referrers that are a channel worth naming. Order matters: Gemini before Google.
const REFERRERS: [RegExp, string][] = [
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, "linkedin"],
  [/(^|\.)(x|twitter)\.com$|^t\.co$/, "x"],
  [/^gemini\.google\.com$/, "gemini"],
  [/(^|\.)google\.[a-z.]+$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo"],
  [/(^|\.)(chatgpt\.com|openai\.com)$/, "chatgpt"],
  [/(^|\.)perplexity\.ai$/, "perplexity"],
  [/(^|\.)claude\.ai$/, "claude"],
  [/(^|\.)github\.com$/, "github"],
  [/^marketplace\.visualstudio\.com$/, "vscode-marketplace"],
  [/(^|\.)open-vsx\.org$/, "open-vsx"],
  [/(^|\.)cursor\.directory$/, "cursor-directory"],
  [/(^|\.)smithery\.ai$/, "smithery"],
  [/(^|\.)producthunt\.com$/, "producthunt"],
  [/^news\.ycombinator\.com$/, "hackernews"],
  [/(^|\.)reddit\.com$/, "reddit"],
  [/(^|\.)(facebook\.com|fb\.com)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)whatsapp\.com$|^wa\.me$/, "whatsapp"],
  [/(^|\.)youtube\.com$|^youtu\.be$/, "youtube"],
];

const token = (v: string | null | undefined, max: number) =>
  (v ?? "").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max);

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");

/** The page they landed on, as a kind of page: "/tools/serp-preview" stays, "/check/foo.in" becomes "/check/*". */
export function landingKey(pathname: string): string {
  const segs = pathname.split(/[?#]/)[0].split("/").filter(Boolean).map((s) => token(s, 40)).filter(Boolean);
  if (!segs.length) return "/";
  if (["tools", "guides", "research", "developers"].includes(segs[0])) return "/" + segs.slice(0, 2).join("/");
  return "/" + segs[0] + (segs.length > 1 ? "/*" : "");
}

/**
 * The channel behind a first visit, or null when it isn't one — navigation within the site.
 * A link's own utm_source wins over the referrer: it's how a post says which post it is.
 */
export function classify(v: { utmSource?: string | null; utmCampaign?: string | null; referrer?: string | null; landing: string; ownHost: string }): Touch | null {
  const campaign = token(v.utmCampaign, 40);
  const landing = landingKey(v.landing);
  const tagged = token(v.utmSource, 30);
  if (tagged) return { source: tagged, campaign, landing };

  let host = "";
  try { host = v.referrer ? bare(new URL(v.referrer).hostname) : ""; } catch { host = ""; }
  if (host && host === bare(v.ownHost)) return null;
  if (!host) return { source: "direct", campaign, landing };
  const named = REFERRERS.find(([re]) => re.test(host))?.[1];
  return { source: named ?? `ref:${host.slice(0, 40)}`, campaign, landing };
}

export const serializeTouch = (t: Touch) => [t.source, t.campaign, t.landing].map(encodeURIComponent).join("|");

/** The cookie as the server gets it — anyone can send anything, so only well-formed values count. */
export function parseTouch(raw: string | null | undefined): Touch {
  if (!raw || raw.length > 200) return UNKNOWN;
  const parts = raw.split("|");
  if (parts.length !== 3) return UNKNOWN;
  let source: string, campaign: string, landing: string;
  try { [source, campaign, landing] = parts.map((p) => decodeURIComponent(p)); } catch { return UNKNOWN; }
  if (!/^(ref:[a-z0-9.-]{1,40}|[a-z0-9._-]{1,30})$/.test(source)) return UNKNOWN;
  if (!/^[a-z0-9._-]{0,40}$/.test(campaign)) return UNKNOWN;
  if (!/^\/[a-z0-9._/*-]{0,82}$/.test(landing)) return UNKNOWN;
  return { source, campaign, landing };
}
