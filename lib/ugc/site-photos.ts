import { safeFetchPrefix, safeFetchText } from "@/lib/net/safe-fetch";
import { imageSize } from "@/lib/tools/image-size";

// The photos already on a business's own site, to put behind its words.
//
// A real photo of the real place beats any stock picture, and it's usually sitting on their home
// page. We read the page once, take the few that are big enough and are photographs, and hand
// them straight to the browser. Nothing is stored.

const MAX_PHOTOS = 6, MAX_EACH = 700_000, MAX_ALL = 2_600_000;
const NOT_A_PHOTO = /logo|icon|sprite|badge|favicon|avatar|payment|visa|flag|placeholder|loader|pixel|captcha|qr[-_]?code|app-?store|google-?play|\.svg|\.gif/i;

const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").trim();
const attr = (tag: string, name: string) => unescape(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(1).find((x) => x !== undefined) ?? "");

/** The version closest to a phone's width: big enough to look sharp, small enough to send. */
function fromSet(set: string): string | null {
  const all = set.split(/,\s+/).map((c) => /^(\S+)\s+(\d+)w$/.exec(c.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => ({ url: m[1], w: Number(m[2]) }));
  const big = all.filter((c) => c.w >= 800).sort((a, b) => a.w - b.w)[0] ?? all.sort((a, b) => b.w - a.w)[0];
  return big?.url ?? null;
}

/** Image addresses on a page, the page's own share image last because it often has words on it. */
export function photoUrls(html: string, pageUrl: string): string[] {
  const body = html.replace(/<(script|style|header|footer|nav)\b[\s\S]*?<\/\1>/gi, "");
  const found: string[] = [];
  for (const [tag] of body.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const set = attr(tag, "srcset") || attr(tag, "data-srcset");
    const src = (set && fromSet(set)) || attr(tag, "data-src") || attr(tag, "src");
    if (src && !NOT_A_PHOTO.test(`${src} ${attr(tag, "alt")} ${attr(tag, "class")}`)) found.push(src);
  }
  const og = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([t]) => t).find((t) => /property\s*=\s*["']og:image["']/i.test(t));
  if (og && !NOT_A_PHOTO.test(attr(og, "content"))) found.push(attr(og, "content"));
  const out = new Set<string>();
  for (const f of found) {
    if (f.startsWith("data:")) continue;
    try { const u = new URL(f, pageUrl); if (/^https?:$/.test(u.protocol)) out.add(u.toString()); } catch { /* Not an address. */ }
  }
  return [...out];
}

/** A photograph, by its own bytes: not a cut-out with a see-through background, not a strip. */
export function looksLikePhoto(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const s = imageSize(b);
  if (!s || s.format === "gif") return null;
  if (Math.min(s.width, s.height) < 420 || s.width / s.height > 2.4 || s.height / s.width > 2.4) return null;
  if (s.format === "png" && b[25] !== 2) return null;
  if (s.format === "webp" && String.fromCharCode(...b.subarray(12, 16)) === "VP8X" && b[20] & 0x10) return null;
  return `image/${s.format}` as "image/jpeg";
}

export async function sitePhotos(site: string): Promise<string[]> {
  const page = await safeFetchText(site, { timeoutMs: 7_000, maxBytes: 3_000_000 });
  if (page.status >= 400) return [];
  const got = await Promise.all(photoUrls(page.text, page.url).slice(0, 12).map(async (u) => {
    try {
      const r = await safeFetchPrefix(u, { timeoutMs: 7_000, prefixBytes: MAX_EACH, headers: { Accept: "image/webp,image/jpeg,image/png" } });
      // At the limit means there was more of it: half a photo is not a photo.
      if (r.status !== 200 || r.bytes.length >= MAX_EACH) return null;
      const type = looksLikePhoto(r.bytes);
      return type ? { type, bytes: r.bytes } : null;
    } catch { return null; }
  }));
  const out: string[] = [];
  let total = 0;
  for (const g of got) {
    if (!g || out.length >= MAX_PHOTOS || total + g.bytes.length > MAX_ALL) continue;
    total += g.bytes.length;
    out.push(`data:${g.type};base64,${Buffer.from(g.bytes).toString("base64")}`);
  }
  return out;
}
