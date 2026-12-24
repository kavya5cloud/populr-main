import { generateText, configuredProviderNames, siteText } from "@/lib/services/llm";
import { extractJson, LlmJsonError } from "@/lib/llm-json";
import { assembleGenerationContext, contextToPrompt, type GenerationContext } from "@/lib/content/generation-context";
import { isEnglish, language, languageCode } from "@/lib/i18n/languages";
import { dayKey } from "@/lib/content/generation-log";
import { generateUgc } from "./engine";
import { plain, slopIn } from "./slop";
import { inventsExperience, ownWords, unsupportedFigures } from "./claims";
import { cleanClip } from "./video";
import {
  CREATOR_STYLE_META, FORMAT_META, VOICE_STYLE_META, metaFor,
  type Cta, type Hook, type ScriptScene, type UgcBrief, type UgcPackage, type UgcVersion,
} from "./types";

// LLM-backed UGC generation, through the same lib/services/llm orchestration as everything
// else. The deterministic engine remains the floor: no key, a failing provider, or output
// that doesn't parse still produces a usable package, marked as such.

/**
 * Which AI writes first. Someone is watching the button while this runs, and Groq answers in
 * about two seconds where Gemini can hold the request for 45 before it gives up. Gemini still
 * takes over when Groq is out of its allowance. Other languages keep the usual order.
 */
export const writesFirst = (lang: string | undefined) => (isEnglish(languageCode(lang)) ? ("groq" as const) : undefined);

export type UgcResult = {
  package: UgcPackage;
  source: "llm" | "deterministic";
  provider: string | null;
  model: string | null;
  confidence: number;
  reasoning: string;
  degradedReason?: string;
};

type LlmUgc = {
  hooks?: { text?: string; rationale?: string; strength?: number }[];
  talkingPoints?: string[];
  versions?: {
    label?: string;
    hook?: string;
    scenes?: { at?: number; line?: string; visual?: string }[];
    caption?: string;
    hashtags?: string[];
    cta?: string;
    voiceDirection?: string;
    clip?: string[];
  }[];
  ctas?: string[];
  reasoning?: string;
  confidence?: number;
};

export function buildPrompt(brief: UgcBrief, count: number, ctx: GenerationContext): string {
  const f = metaFor(brief.format, brief.kind);
  const camera = f.group === "camera";
  const lang = languageCode(brief.language);
  return [
    camera
      ? `Write short vertical video scripts that a real person will film on a phone: the owner, their staff, a customer or a hired creator. Not an ad read.`
      : `Write the words that appear on screen in a short vertical post for a real business. Not an ad.`,
    ``,
    brief.kind === "agent" ? `THIS IS AN AI AGENT. The footage is a recording of its screen. Say what you give it, what it does and what you get back, for one task at a time. Say what it won't do if the page says so. Never claim it thinks, never say "AI-powered", and never promise results or speed. Name a button, screen, file type or feature only if the page or their own words name it; otherwise say only what goes in and what comes out. "visual" is what the screen recording shows: no hands, no people, no paper.` : ``,
    brief.idea ? `WHAT THEY ASKED FOR, in their words: ${brief.idea}` : ``,
    `PRODUCT: ${brief.product}`,
    `AUDIENCE: ${brief.audience}`,
    `THE CHANGE IT CREATES: ${brief.outcome}`,
    brief.objection ? `OBJECTION TO ADDRESS HEAD-ON: ${brief.objection}` : ``,
    `FORMAT: ${f.label}. ${f.blurb} About ${f.seconds} seconds.`,
    `SHAPE: ${f.shape}`,
    camera ? `CREATOR STANCE: ${CREATOR_STYLE_META[brief.creatorStyle].stance}` : ``,
    camera ? `DELIVERY: ${VOICE_STYLE_META[brief.voiceStyle].direction}` : ``,
    ``,
    `CONTEXT YOU MUST USE:`,
    contextToPrompt(ctx),
    ``,
    `RULES`,
    ...(isEnglish(lang) ? [] : [
      `- Write every hook, spoken line, caption and cta in ${language(lang).native} (${language(lang).name}), the way people there really talk, not translated from English. Product names and words they'd say in English stay in English. Keep "visual", "clip", "label", "reasoning" and "voiceDirection" in English.`,
    ]),
    `- Write how people actually talk on camera. Contractions, short sentences, no marketing voice.`,
    `- Be exact. Every version uses at least one concrete detail from the page above: a product by name, a place, a price, an ingredient, a step in how it's made. If a line would still be true with a competitor's name in it, rewrite it.`,
    `- If the page gives you nothing concrete, say in "reasoning" which detail you needed.`,
    `- Every scene needs the spoken line AND what is on screen.`,
    `- ${count} versions, each a genuinely different read — different opening, different angle. Never the same script relabelled.`,
    `- A hook is one exact thing from the page said plainly, or a question buyers really ask. Never a rhetorical question, never a promise.`,
    `- Every line tells the viewer something they could check. For a knife sharpener: "most kitchen knives are dull in 3 months", "we sharpen at 15 degrees, on a wet stone", "drop it off by 11, pick it up by 5". Not "quality you can trust", "from our hands to yours", "delivered with care": those say nothing. Those are examples of the style; never reuse their facts.`,
    `- "line" is only the words said or shown. What the camera sees goes in "visual".`,
    `- Write like someone texting a friend about it, not like a brand. No "ever wonder", "what if", "imagine", "game changer", "say goodbye to", "made with love", "the best part?", "here's the thing", "not just X but Y". No emoji. No dashes between clauses. No line that could be about any other business.`,
    `- Do not invent testimonials, numbers, prices, awards or named customers.`,
    !camera ? `- These are the business's own words, as "we", or plain facts with nobody speaking.`
      : brief.creatorStyle === "founder"
      ? `- The speaker owns ${brief.product} and says "we". They talk about what they make and how. They are not a customer and never pretend to be one.`
      : `- The speaker is a real person we haven't met. You know nothing about their life, their business or what happened to them.`,
    !camera
      ? `- Never write what a customer did, felt or gained, and never say people love it. That is a made-up review. No square brackets: every line must be finished.`
      : `- Never write what the speaker did, felt, tried, noticed or gained ("I tried it", "it saved me hours", "my orders went up"). That is a made-up review. Where a line needs it, write a gap in square brackets telling them what to say: "[Say how you found us.]". A line can be part gap: "This is the sourdough. [Say what it tastes like to you.]"`,
    `- Example businesses, demo names and sample screens on the page are illustrations, not customers. Never use them.`,
    `- What isn't a gap is about the thing itself: what it is, how it's made, what it costs, what happens when you use it.`,
    `- "clip" is for a separate version made by AI, with no person talking: exactly 3 shots of the product, the place or hands at work. Each is one sentence that says, in this order: close-up or medium shot, and either a fixed camera or ONE slow move; what the hands do to which exact item, a small unhurried action; what it's sitting on and where the daylight comes from. No faces, no customers, no logos, no writing. Never a phone, laptop, app or website, even when the product is software: show the work it's for instead.`,
    `- confidence: 0..1, honest about the evidence you had.`,
    ``,
    `Return ONLY valid JSON, no markdown fences:`,
    `{`,
    `  "hooks": [{ "text": string, "strength": number }], (2 of them)`,
    `  "versions": [{ "label": string, "hook": string, "scenes": [{ "at": number, "line": string, "visual": string }], "caption": string, "hashtags": [string], "cta": string, "voiceDirection": string, "clip": [string] }],`,
    `  "ctas": [string],`,
    `  "reasoning": string (one sentence: which details from the page you used),`,
    `  "confidence": number`,
    `}`,
  ].filter(Boolean).join("\n");
}

const clamp01 = (n: unknown, fallback: number): number => {
  const v = typeof n === "number" && Number.isFinite(n) ? n : fallback;
  return Math.max(0, Math.min(1, Number(v.toFixed(3))));
};

/** Looser than analysis for the same reason as compose: two scripts from one brief should differ. */
const UGC_TEMPERATURE = 0.7;

/** Someone is watching a button say "Writing…". After this long, gaps now beat a better answer later. */
const SECOND_TRY_MS = 20_000;

/** Lines that make something up about the speaker, or that only a machine would write. */
function inventedLines(raw: string, brief: UgcBrief): string[] {
  try {
    const p = extractJson<LlmUgc>(raw);
    // Unreadable counts as worst: a second answer that can't be parsed must not win.
    if (!p.versions?.length) return Array(99).fill("");
    return p.versions.flatMap((v) => [v.hook ?? "", ...(v.scenes ?? []).map((s) => s.line ?? "")]).filter((l) => inventsExperience(l, brief) || slopIn(l));
  } catch { return Array(99).fill(""); }
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function deterministic(tenant: string, brief: UgcBrief, count: number, reason: string): UgcResult {
  return {
    package: generateUgc(tenant, brief, { versions: count }),
    source: "deterministic",
    provider: null,
    model: null,
    confidence: 0.35,
    reasoning: "Scripted by the built-in engine from your brief and the format's structure.",
    degradedReason: reason,
  };
}

export async function generateUgcWithAi(
  tenant: string,
  brief: UgcBrief,
  opts: { versions?: number; signal?: AbortSignal; /** Bumped to ask for different scripts from the same brief. */ attempt?: number } = {},
): Promise<UgcResult> {
  const count = Math.max(1, Math.min(5, opts.versions ?? 3));

  if (configuredProviderNames().length === 0) {
    return deterministic(tenant, brief, count, "No AI provider is configured — set GROQ_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY for model-written scripts.");
  }

  const ctx = await assembleGenerationContext({
    tenant, audience: brief.audience, terms: [brief.product, brief.outcome],
  });
  if (opts.signal?.aborted) return deterministic(tenant, brief, count, "Cancelled before generation started.");

  const ask = (again = "") =>
    generateText({
      prompt: buildPrompt(brief, count, ctx) + again,
      // The page itself, not a summary of it from last month: this is where the exact names,
      // prices and places come from.
      url: brief.site ?? null,
      // Writing, so today's request may not return yesterday's answer.
      cacheSalt: `ugc:${dayKey(Date.now())}:${languageCode(brief.language)}:${opts.attempt ?? 0}`,
      temperature: UGC_TEMPERATURE,
      maxTokens: 1200 + count * 800,
      preferProvider: writesFirst(brief.language),
      signal: opts.signal,
    });
  const began = Date.now();
  const [first, page] = await Promise.all([ask(), brief.site ? siteText(brief.site) : null]);
  // Mostly invented experience means it wrote a review. Worth asking once more: swapping line
  // after line for gaps would be honest and useless.
  const invented = first.ok && isEnglish(languageCode(brief.language)) ? inventedLines(first.text, brief) : [];
  const second = invented.length >= 2 && Date.now() - began < SECOND_TRY_MS && !opts.signal?.aborted
    ? await ask(`\n\nSome lines in your last answer can't be used, because they invent an experience or use a stock advertising phrase:\n${invented.slice(0, 6).map((l) => `- ${l}${slopIn(l) ? ` ("${slopIn(l)}")` : ""}`).join("\n")}\nWrite it again without either. Say exact, checkable things about the product itself.`)
    : null;
  const result = first.ok && second?.ok && inventedLines(second.text, brief).length < invented.length ? second : first;
  if (!result.ok) {
    return deterministic(tenant, brief, count, `Every AI provider failed (${result.error}). These scripts are from the built-in engine.`);
  }
  if (opts.signal?.aborted) return deterministic(tenant, brief, count, "Cancelled while the model was writing.");

  let parsed: LlmUgc;
  try {
    parsed = extractJson<LlmUgc>(result.text);
  } catch (e) {
    const why = e instanceof LlmJsonError ? e.reason : "unparseable";
    console.warn(JSON.stringify({ event: "ugc_parse_failed", reason: why, provider: result.provider, model: result.model }));
    return deterministic(tenant, brief, count, `The model's response could not be parsed (${why}). These scripts are from the built-in engine.`);
  }

  const rawVersions = (parsed.versions ?? []).filter((v) => Array.isArray(v.scenes) && v.scenes.length > 0);
  if (rawVersions.length === 0) {
    return deterministic(tenant, brief, count, "The model returned no usable scripts. These are from the built-in engine.");
  }

  // The deterministic package supplies ids and any field the model omitted, so a partial
  // response degrades field by field instead of failing the whole request.
  const skeleton = generateUgc(tenant, brief, { versions: count });

  const hooks: Hook[] = (parsed.hooks ?? [])
    .filter((h) => typeof h.text === "string" && h.text.trim())
    .slice(0, 5)
    .map((h, i) => ({
      id: skeleton.hooks[i]?.id ?? `hook_llm_${i}`,
      text: plain(h.text!),
      rationale: h.rationale?.trim() || "No rationale returned for this hook.",
      strength: clamp01(h.strength, 0.6),
    }));

  const ctas: Cta[] = (parsed.ctas ?? []).filter((c) => typeof c === "string" && c.trim()).slice(0, 3)
    .map((c, i) => ({ id: skeleton.ctas[i]?.id ?? `cta_llm_${i}`, text: c.trim(), kind: (["soft", "direct", "curiosity"] as const)[i] ?? "direct" }));

  const versions: UgcVersion[] = rawVersions.slice(0, count).map((v, i) => {
    const base = skeleton.versions[i] ?? skeleton.versions[0];
    const scenes: ScriptScene[] = v.scenes!
      .filter((s) => typeof s.line === "string" && s.line.trim())
      .map((s, idx) => ({
        index: idx,
        at: typeof s.at === "number" && Number.isFinite(s.at) ? Math.max(0, Math.round(s.at)) : Math.round((idx * FORMAT_META[brief.format].seconds) / Math.max(1, v.scenes!.length)),
        line: plain(s.line!),
        visual: s.visual?.trim() || "No visual direction returned for this beat.",
      }));
    const usable = hooks.filter((h) => !slopIn(h.text) && !inventsExperience(h.text, brief));
    const own = plain(v.hook ?? "");
    const hookText = (own && !slopIn(own) ? own : "") || usable[i % Math.max(1, usable.length)]?.text || base.hook.text;
    const clip = cleanClip(v.clip);
    const written: UgcVersion = {
      ...base,
      label: v.label?.trim() || base.label,
      hook: hooks.find((h) => h.text === hookText) ?? { ...base.hook, text: hookText },
      scenes: scenes.length ? scenes : base.scenes,
      cta: ctas[i % Math.max(1, ctas.length)] ?? base.cta,
      caption: plain(v.caption ?? "").replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "") || base.caption,
      hashtags: (v.hashtags ?? base.hashtags).filter((h) => typeof h === "string")
        .map((h) => (h.startsWith("#") ? h : `#${h}`)).slice(0, 8),
      voiceDirection: v.voiceDirection?.trim() || base.voiceDirection,
      wordCount: words((scenes.length ? scenes : base.scenes).map((s) => s.line).join(" ")),
      clip: clip.length ? clip : base.clip,
      status: "draft" as const,
    };
    const { version } = ownWords(written, base, brief);
    const checks = unsupportedFigures(version, brief, page ?? "");
    return checks.length ? { ...version, checks } : version;
  });
  const shownHooks = hooks.filter((h) => !inventsExperience(h.text, brief) && !slopIn(h.text));

  return {
    package: {
      ...skeleton,
      hooks: shownHooks.length ? shownHooks : skeleton.hooks,
      ctas: ctas.length ? ctas : skeleton.ctas,
      versions,
      updatedAt: Date.now(),
    },
    source: "llm",
    provider: result.provider,
    model: result.model ?? null,
    confidence: clamp01(parsed.confidence, 0.6) * (ctx.missing.length ? 0.8 : 1),
    reasoning: parsed.reasoning?.trim()
      || (parsed.talkingPoints?.length ? `Talking points: ${parsed.talkingPoints.slice(0, 3).join("; ")}` : "Scripted from the brief and this workspace's market context."),
    degradedReason: ctx.missing.length ? `Written without: ${ctx.missing.join(", ")}. Confidence is reduced accordingly.` : undefined,
  };
}
