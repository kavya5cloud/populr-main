// How an llms.txt is laid out, following llmstxt.org: an H1 with the site's name, a one-line
// summary as a blockquote, then H2 sections of links. Shared by the generator on the site and
// the one in the editor extension, so it imports nothing.

export type PageInfo = { url: string; title: string | null; description: string | null };

export const SEPARATORS = /\s+[|–—·•:-]\s+/;

/** A page's title without the " | Brand" every page repeats. */
export function cleanTitle(title: string | null, brand: string): string | null {
  if (!title) return null;
  const parts = title.split(SEPARATORS).map((p) => p.trim()).filter(Boolean);
  const kept = parts.filter((p) => p.toLowerCase() !== brand.toLowerCase());
  return (kept.length ? kept.join(" — ") : title).trim() || null;
}

/** What a part of an address says in words: "birthday-cakes" is "Birthday cakes". */
const sectionName = (segment: string) => {
  let plain = segment;
  try { plain = decodeURIComponent(segment); } catch { /* a stray % is left as it is */ }
  const words = plain.replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Pages";
};

export function buildLlmsTxt(site: { name: string; summary: string | null }, pages: PageInfo[]): string {
  const lines = [`# ${site.name}`, ""];
  if (site.summary) lines.push(`> ${site.summary}`, "");

  // A section per top-level folder with more than one page (Blog, Products…); the rest
  // are the site's main pages.
  const bySegment = new Map<string, PageInfo[]>();
  for (const p of pages) {
    const seg = new URL(p.url).pathname.split("/").filter(Boolean);
    const key = seg.length > 1 ? seg[0] : "";
    bySegment.set(key, [...(bySegment.get(key) ?? []), p]);
  }
  const main = [...(bySegment.get("") ?? [])];
  const sections: [string, PageInfo[]][] = [];
  for (const [seg, list] of bySegment) {
    if (!seg) continue;
    if (list.length > 1) sections.push([sectionName(seg), list]);
    else main.push(...list);
  }
  const entry = (p: PageInfo) => {
    const cleaned = cleanTitle(p.title, site.name);
    // A page titled only with the brand says nothing here: its address says more.
    const own = cleaned?.toLowerCase() === site.name.toLowerCase() ? null : cleaned;
    const last = new URL(p.url).pathname.split("/").filter(Boolean).pop();
    const label = own ?? (last ? sectionName(last) : cleaned ?? p.url);
    return `- [${label.replace(/[[\]]/g, "")}](${p.url})${p.description ? `: ${p.description}` : ""}`;
  };
  if (main.length) lines.push("## Pages", "", ...main.map(entry), "");
  for (const [name, list] of sections.sort((a, b) => b[1].length - a[1].length)) lines.push(`## ${name}`, "", ...list.map(entry), "");
  return lines.join("\n").trimEnd() + "\n";
}
