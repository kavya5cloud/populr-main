import { createHash } from "node:crypto";

// An article, the way WordPress's own editor stores one.
//
// Each paragraph, heading and list becomes its own block, so the owner can edit it like anything
// they wrote there. It reads the same marks as app/app/_components/Prose.tsx, which is what they
// saw on screen before sending it. Everything is escaped: the text can't bring markup with it.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The headline and what is under it. Without one of its own, the article gets the job's name. */
export function splitTitle(text: string, fallback: string): { title: string; body: string } {
  const m = text.match(/^\s*#\s+(.+)\n?/);
  return m ? { title: m[1].trim(), body: text.slice(m[0].length).trim() } : { title: fallback.trim(), body: text.trim() };
}

export function toBlocks(text: string): string {
  const out: string[] = [];
  let list: string[] = [], para: string[] = [];
  const flush = () => {
    if (list.length) out.push(`<!-- wp:list -->\n<ul class="wp-block-list">${list.map((l) => `<!-- wp:list-item -->\n<li>${esc(l)}</li>\n<!-- /wp:list-item -->`).join("\n")}</ul>\n<!-- /wp:list -->`);
    if (para.length) out.push(`<!-- wp:paragraph -->\n<p>${para.map(esc).join("<br>")}</p>\n<!-- /wp:paragraph -->`);
    list = []; para = [];
  };
  for (const line of text.split("\n")) {
    const head = line.match(/^(#{1,4})\s+(.+)/), item = line.match(/^\s*[-*•]\s+(.+)/);
    if (head) {
      flush();
      // The post's title is the page's one H1, so nothing in the body may be another.
      const level = Math.max(2, head[1].length);
      out.push(`<!-- wp:heading${level === 2 ? "" : ` {"level":${level}}`} -->\n<h${level} class="wp-block-heading">${esc(head[2].trim())}</h${level}>\n<!-- /wp:heading -->`);
    } else if (item) { if (para.length) flush(); list.push(item[1].trim()); }
    else if (!line.trim()) flush();
    else { if (list.length) flush(); para.push(line.trim()); }
  }
  flush();
  return out.join("\n\n");
}

/** Which piece this is, so sending it twice doesn't make two posts. */
export const pieceKey = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 32);
