import { SITE_URL } from "@/lib/seo";

// The badge a site can put in its footer: its score, and a link to what it is made of.
//
// Three pictures at one address. The first is the one already on people's sites, so its size
// stays as it was; the other two are asked for by name.

export const BADGES = {
  classic: { name: "Small", width: 210, height: 28 },
  light: { name: "Light", width: 196, height: 44 },
  dark: { name: "Dark", width: 196, height: 44 },
} as const;
export type BadgeStyle = keyof typeof BADGES;

export const badgeStyle = (v: string | null | undefined): BadgeStyle => (v === "light" || v === "dark" ? v : "classic");
/** "Ready" is a claim. A site that fails most of the checks gets the plain word. */
export const badgeLabel = (score: number | null) => (score !== null && score >= 75 ? "SEO & AI ready" : "SEO & AI check");
export const badgeSrc = (domain: string, style: BadgeStyle) => `/check/${domain}/badge.svg${style === "classic" ? "" : `?style=${style}`}`;

/** How old a score may get before someone looking at the badge has it checked again. */
export const BADGE_FRESH_MS = 7 * 86_400_000;

/**
 * What to paste. The link is nofollow because Google asks for that on badges handed out to other
 * sites: https://developers.google.com/search/docs/essentials/spam-policies#link-spam. It is there
 * for the people who press it.
 */
export function badgeCode(domain: string, style: BadgeStyle): string {
  const { width, height } = BADGES[style];
  return `<a href="${SITE_URL}/check/${domain}?utm_source=badge" rel="nofollow noopener" target="_blank"><img src="${SITE_URL}${badgeSrc(domain, style)}" alt="Website check by Populr" width="${width}" height="${height}" loading="lazy"></a>`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/[<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FONT = `font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif"`;

export function badgeSvg(style: BadgeStyle, result: { score: number; checkedAt: number } | null): string {
  const { width: w, height: h } = BADGES[style];
  const label = badgeLabel(result?.score ?? null), value = result ? `${result.score}/100` : "not checked";
  const when = result ? `, ${new Date(result.checkedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : "";
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`${label}: ${value}, checked by Populr`)}">
  <title>${esc(`${label}: ${value}. Checked by Populr${when}`)}</title>`;

  if (style === "classic") {
    const tone = !result ? "#55574f" : result.score >= 75 ? "#2f6a4c" : result.score >= 50 ? "#8a5a12" : "#a8341f";
    return `${open}
  <rect width="210" height="28" rx="6" fill="#141513"/>
  <rect x="118" width="92" height="28" rx="6" fill="${tone}"/>
  <rect x="118" width="10" height="28" fill="${tone}"/>
  <g ${FONT} font-size="12" font-weight="600">
    <text x="12" y="18" fill="#fafafa">${esc(label)}</text>
    <text x="164" y="18" fill="#ffffff" text-anchor="middle">${esc(value)}</text>
  </g>
</svg>`;
  }

  const dark = style === "dark";
  const c = dark ? { bg: "#141513", edge: "#33352f", ink: "#ffffff", dim: "#b9bcb3", tile: "#2f6a4c" } : { bg: "#ffffff", edge: "#d5d7cd", ink: "#141513", dim: "#5b5e56", tile: "#2f6a4c" };
  return `${open}
  <rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="10.5" fill="${c.bg}" stroke="${c.edge}"/>
  <rect x="7" y="7" width="30" height="30" rx="7" fill="${c.tile}"/>
  <svg x="13.5" y="13.5" width="17" height="17" viewBox="9 7 43 43"><path d="M13.5 27.5 L47 12 L31.5 45.5 L28 31 Z" fill="#fff" stroke="#fff" stroke-width="4.5" stroke-linejoin="round"/></svg>
  <g ${FONT}>
    <text x="46" y="19" font-size="10.5" fill="${c.dim}">${esc(label)}</text>
    <text x="46" y="33" font-size="13" font-weight="600" fill="${c.ink}">Populr</text>
    <text x="${w - 12}" y="${result ? 29 : 27}" font-size="${result ? 21 : 10.5}" font-weight="600" fill="${result ? c.ink : c.dim}" text-anchor="end">${result ? result.score : "not checked"}</text>
  </g>
</svg>`;
}
