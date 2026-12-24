import { extractJson } from "@/lib/llm-json";
import { language, languageCode, isEnglish } from "@/lib/i18n/languages";
import { generateText, siteText } from "@/lib/services/llm";
import { writesFirst } from "./ai";
import { inventsExperience, unsupportedFigures } from "./claims";
import { plain, slopIn } from "./slop";
import { FORMAT_META, UGC_FORMATS, metaFor, type UgcBrief, type UgcFormat } from "./types";

// One idea per format, about this business, so the gallery shows what they could post rather
// than what somebody else did.
//
// Everything a script is checked for, an idea is checked for: a line that invents a customer, a
// figure that isn't on the site or a stock phrase drops that idea, and the format falls back to
// describing itself.

/** The ones that need the business in them. Someone on camera describes itself well enough. */
const FOR = ["slideshow", "wall_of_text", "chat", "reply", "problem_solution", "product_demo", "reasons"] as const satisfies readonly UgcFormat[];
/** These are a head start, not something anyone is waiting on. Past this, the samples do. */
const LONG_ENOUGH_MS = 15_000;

export type Idea = { format: UgcFormat; idea: string; hook: string; lines: string[] };

const clean = (v: unknown, max: number) => (typeof v === "string" ? plain(v).slice(0, max) : "");

export function readIdeas(raw: unknown, brief: UgcBrief, page: string): Idea[] {
  const all = (raw as { ideas?: unknown })?.ideas;
  if (!Array.isArray(all)) return [];
  const seen = new Set<string>();
  return all.flatMap((r): Idea[] => {
    const format = (r as { format?: string })?.format as UgcFormat;
    if (!UGC_FORMATS.includes(format) || seen.has(format)) return [];
    const hook = clean((r as { hook?: string }).hook, 120), idea = clean((r as { idea?: string }).idea, 160);
    const lines = (Array.isArray((r as { lines?: unknown[] }).lines) ? (r as { lines: unknown[] }).lines : []).map((l) => clean(l, 260)).filter(Boolean).slice(0, 7);
    if (!hook || !idea || lines.length < 2) return [];
    const said = [hook, idea, ...lines];
    const as = { ...brief, format, creatorStyle: FORMAT_META[format].group === "camera" ? "newcomer" as const : "founder" as const };
    if ([hook, ...lines].some((l) => /\b(?:buyers?|viewers?|this post)\b/i.test(l))) return [];
    if (said.some((l) => slopIn(l) || inventsExperience(l, as))) return [];
    const scenes = lines.map((line, index) => ({ index, at: 0, line, visual: "" }));
    if (unsupportedFigures({ hook: { id: "", text: hook, rationale: "", strength: 0 }, scenes, caption: "", cta: { id: "", text: "", kind: "soft" } }, brief, page).length) return [];
    seen.add(format);
    return [{ format, idea, hook, lines }];
  });
}

export async function ideasFor(brief: UgcBrief, signal?: AbortSignal): Promise<Idea[]> {
  const lang = languageCode(brief.language);
  const prompt = [
    `Plan one short vertical post for this business in each format below. A person will look at these and pick the one to make, so each must be about something different: one product, one step in how it's made, one question buyers ask, one place, one price.`,
    ``,
    brief.kind === "agent" ? `This business is an AI agent. The footage is a recording of its screen. Each post shows one task it does, what you give it and what comes back.` : ``,
    `BUSINESS: ${brief.product}`, `FOR: ${brief.audience}`, `WHAT PEOPLE GET: ${brief.outcome}`,
    ``,
    `FORMATS`,
    ...FOR.map((f) => `- ${f}: ${metaFor(f, brief.kind).shape}`),
    ``,
    `RULES`,
    ...(isEnglish(lang) ? [] : [`- Write hook, idea and lines in ${language(lang).native} (${language(lang).name}), the way people there really talk.`]),
    `- Use only facts from the page above. No invented numbers, prices, times, customers or reviews. Example businesses on the page are illustrations, not customers: never use them.`,
    `- Viewers read these words, so write to them. Never mention buyers, customers, viewers, the post or its format. A question is the question itself: "do you deliver to Andheri?"`,
    `- Never write what a customer did or felt, and never say people love it. For the spoken formats, where the speaker must say something true about themselves, write a gap: "[Say what you noticed first.]"`,
    `- Write like someone texting a friend. No "ever wonder", "what if", "imagine", "game changer", "made with love", "not just X but Y". No emoji, no exclamation marks, no dashes between clauses.`,
    `- "idea" is one plain sentence, under 18 words, asking for that post, as the owner would say it: "Show how the sourdough is shaped, close up, before we open".`,
    ``,
    `Return ONLY valid JSON: { "ideas": [{ "format": string, "idea": string, "hook": string, "lines": [string] }] }`,
  ].join("\n");
  const [r, page] = await Promise.all([
    generateText({ prompt, url: brief.site ?? null, needPage: Boolean(brief.site), cacheSalt: `ugc-ideas:${lang}`, temperature: 0.6, maxTokens: 3000, preferProvider: writesFirst(brief.language), signal: AbortSignal.any([AbortSignal.timeout(LONG_ENOUGH_MS), ...(signal ? [signal] : [])]) }),
    brief.site ? siteText(brief.site) : null,
  ]);
  if (!r.ok) return [];
  try { return readIdeas(extractJson(r.text), brief, page ?? ""); } catch { return []; }
}
