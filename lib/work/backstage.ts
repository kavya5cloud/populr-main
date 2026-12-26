import { without } from "./facts";

// Our side of the conversation, showing up in theirs.
//
// A finished Hacker News post had this in it: "What it does not do yet if the site says so: the
// site does not say…". The form asked for a limit "if the site says so", the site had none, and
// the model answered the condition where the reader could see it. The form no longer asks that
// way (see write.ts). This takes out a line like it from any draft, whatever put it there.

const SITE = String.raw`(?:the|their|our|this) (?:own )?(?:web ?)?site`;
const TOLD = String.raw`(?:say|said|state|stated|mention|mentioned|specify|specified|list|listed|give|given|provide|provided|describe|described|explain|explained|detail|detailed|disclose|disclosed|indicate|indicated)`;

/** What only the writer, and never a reader, would have a reason to say. */
const BACKSTAGE = [
  // "if the site says so", "unless the site mentions it"
  new RegExp(String.raw`\b(?:if|unless|where|when) ${SITE} (?:says|states|mentions|gives|lists|tells) (?:so|it|one|any|them|this|that)\b`, "gi"),
  // "the site does not say", "the site never mentions"
  new RegExp(String.raw`\b${SITE} (?:(?:does|did)(?: not|n['’]t)|never|has(?: not|n['’]t)) (?:\w+ly )?${TOLD}s?\b`, "gi"),
  // "not stated on the site", "isn't listed anywhere on the site"
  new RegExp(String.raw`(?:\bnot|n['’]t|\bnever) (?:\w+ly )?${TOLD} (?:anywhere )?(?:on|in|by) ${SITE}\b`, "gi"),
  // "aren't detailed on the page", "not listed on the pricing page"
  new RegExp(String.raw`(?:\bnot|n['’]t|\bnever) (?:\w+ly )?${TOLD} (?:here|(?:on|in) (?:(?:the|this|our|their) (?:\w+ )?pages?|\p{L}+['’]s (?:web ?)?(?:site|pages?)))\b`, "giu"),
  // "there is no mention of hidden fees", "no numeric limits are published"
  /\bthere(?: is|['’]s) no mention of\b|\bno (?:[\w-]+ ){1,4}(?:is|are) (?:published|listed|stated|specified)\b/gi,
  // "the site gives no date", "no mention of it on the site"
  new RegExp(String.raw`\b${SITE} (?:gives?|has|makes?|provides?|contains?) no (?:mention|details?|information|info|figures?|limits?|word)\b|\bno (?:mention|details?|information|info) (?:\w+ ){0,4}(?:on|in) ${SITE}\b`, "gi"),
];

const words = (t: string) => t.toLowerCase().replace(/n['’]t\b| not\b/g, "nt").replace(/['’]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
/** Seven words in a row is copying. Fewer is two people writing English. */
const RUN = 7;
const runs = (t: string) => { const w = words(t); return w.slice(0, Math.max(0, w.length - RUN + 1)).map((_, i) => w.slice(i, i + RUN).join(" ")); };

/**
 * The draft without lines about the brief: talk of what the site does or doesn't say, and lines
 * copied out of the instructions.
 *
 * `told` is the site itself. A business can sell something that checks websites, so words that
 * are on its own pages are its own.
 */
export function withoutBackstage(text: string, opts: { brief: string; told: string; gaps?: boolean }): string {
  const site = opts.told.toLowerCase().replace(/’/g, "'"), own = new Set(runs(opts.told));
  const copied = new Set(opts.brief.split("\n").flatMap(runs).filter((r) => !own.has(r)));
  const leaks = (s: string) => {
    // An article may leave a gap for its owner to fill: "[add the areas you deliver to]".
    const t = opts.gaps ? s.replace(/\[[^\]]*\]/g, " ") : s;
    return BACKSTAGE.some((r) => [...t.matchAll(r)].some((m) => !site.includes(m[0].toLowerCase().replace(/’/g, "'")))) || runs(t).some((r) => copied.has(r));
  };

  let changed = false;
  const lines = text.split("\n").map((line) => {
    if (!leaks(line)) return line;
    changed = true;
    const [, mark, rest] = line.match(/^(\s*(?:(?:#+|[-*•]|\d+[.)])\s+)?)([\s\S]*)$/)!;
    // "One technical decision and what it costs: we keep…" is a real line wearing our label.
    const label = rest.match(/^([^:.!?]{8,120}):\s+(\S[\s\S]*)$/);
    const labelled = Boolean(label && leaks(label[1]));
    const said = labelled ? label![2] : rest;
    const parts = said.match(/.+?(?:[.!?]["”’)]*(?=\s+["“‘(]?[\p{Lu}₹$€£])|$)/gu) ?? [];
    // Under our label, a line that opens by answering us is all answer.
    if (labelled && leaks(parts[0] ?? "")) return "";
    const kept = parts.filter((p) => !leaks(p)).join("").trim();
    return kept ? mark + (labelled ? kept[0].toUpperCase() + kept.slice(1) : kept) : "";
  });
  // Also tidies away a heading left standing over nothing.
  return changed ? without(lines.join("\n"), []) : text;
}
