import { createHash } from "node:crypto";
import {
  CREATOR_STYLE_META, FORMAT_META, VOICE_STYLE_META,
  type CreatorStyle, type Cta, type Hook, type ScriptScene,
  type UgcBrief, type UgcPackage, type UgcVersion, type VoiceStyle,
} from "./types";

// The UGC engine. Deterministic: the same brief always produces the same package, so a
// version a founder approved is the version that ships, and the whole thing is testable
// without a model call.
//
// The writing is assembled from the brief's own words — product, audience, outcome,
// objection — rather than from stock marketing lines. A script that doesn't mention what
// the product actually does is worthless, however fluent it sounds.

function id(prefix: string, ...parts: unknown[]): string {
  return prefix + "_" + createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 12);
}

const clamp = (n: number) => Math.max(0, Math.min(1, Number(n.toFixed(3))));
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Trim a phrase to something sayable on camera. */
function sayable(s: string, max = 14): string {
  const w = s.trim().split(/\s+/).filter(Boolean);
  return w.length <= max ? w.join(" ") : w.slice(0, max).join(" ") + "…";
}

// ---- Hooks ----

type HookTemplate = { build: (b: UgcBrief) => string; why: string; base: number; needsObjection?: boolean };

const HOOK_TEMPLATES: HookTemplate[] = [
  {
    build: (b) => `The part of ${sayable(b.product, 5)} nobody sees.`,
    why: "Promises something the viewer can't see elsewhere, so they wait for it instead of scrolling.",
    base: 0.72,
  },
  {
    build: (b) => `If you're ${sayable(b.audience, 6)}, this is the part nobody tells you.`,
    why: "Names the audience out loud in the first second, so the right people stay and the wrong ones scroll.",
    base: 0.68,
  },
  {
    build: (b) => `${sayable(b.objection ?? "", 10)} — fair question. Here's the answer.`,
    why: "Opens on the objection itself, which disarms the viewer already thinking it.",
    base: 0.78,
    needsObjection: true,
  },
  {
    build: (b) => `Here's what ${sayable(b.product, 5)} actually does in thirty seconds.`,
    why: "Promises a specific, bounded payoff. Works when the product is hard to explain in text.",
    base: 0.62,
  },
  {
    build: (b) => `The difference between doing this manually and ${sayable(b.outcome, 8)}.`,
    why: "Frames the video as a comparison, which sets up the before/after the script then delivers.",
    base: 0.65,
  },
];

/** Format changes which hooks land, so the ranking is format-aware, not universal. */
const FORMAT_HOOK_BONUS: Partial<Record<UgcBrief["format"], number[]>> = {
  testimonial: [0.08, 0.04, 0.1, 0, 0.02],
  problem_solution: [0.06, 0.02, 0.12, 0.02, 0.08],
  comparison: [0.02, 0, 0.04, 0.04, 0.14],
  product_demo: [0, 0.02, 0.02, 0.14, 0.06],
};

export function generateHooks(brief: UgcBrief, limit = 5): Hook[] {
  const bonus = FORMAT_HOOK_BONUS[brief.format] ?? [];
  return HOOK_TEMPLATES
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => !t.needsObjection || Boolean(brief.objection?.trim()))
    .map(({ t, i }) => {
      const text = t.build(brief);
      // Specificity earns confidence: a hook carrying real nouns from the brief beats a
      // generic one, and that is measurable rather than asserted.
      const specific = /[A-Za-z]{4,}/.test(brief.outcome) && words(text) >= 6 ? 0.06 : 0;
      return {
        id: id("hook", brief.product, brief.format, i, text),
        text,
        rationale: t.why,
        strength: clamp(t.base + (bonus[i] ?? 0) + specific),
      };
    })
    .sort((a, b) => b.strength - a.strength)
    .slice(0, limit);
}

// ---- CTAs ----

export function generateCtas(brief: UgcBrief): Cta[] {
  const product = sayable(brief.product, 4);
  return [
    { id: id("cta", product, "soft"), text: `Link's in the bio if you want to try ${product}.`, kind: "soft" as const },
    { id: id("cta", product, "direct"), text: `Look up ${product} and see for yourself.`, kind: "direct" as const },
    { id: id("cta", product, "curiosity"), text: `Ask what you want to see next, and we'll film it.`, kind: "curiosity" as const },
  ];
}

// ---- Scripts ----

/** Scene beats per format. Each returns lines built from the brief, not filler. */
const SCENE_PLANS: Record<UgcBrief["format"], (b: UgcBrief, hook: Hook) => { line: string; visual: string }[]> = {
  testimonial: (b, h) => [
    { line: h.text, visual: "Face to camera, handheld, no intro card." },
    { line: `[Say who you are, and what you did before you found ${sayable(b.product, 5)}.]`, visual: "Where you actually are: shop, kitchen, desk. Natural light." },
    { line: `I went with ${sayable(b.product, 5)}. It's for ${sayable(b.audience, 8)}.`, visual: "The product in your hands, or in use." },
    { line: `What I got: ${sayable(b.outcome, 12)}. [Say what that changed for you.]`, visual: "Hold on the result, close up." },
  ],
  product_demo: (b, h) => [
    { line: h.text, visual: "Straight into the screen recording — no talking head." },
    { line: `This is ${sayable(b.product, 5)}, as it is.`, visual: "The real product, no props." },
    { line: `${sayable(b.outcome, 12)}.`, visual: "One unbroken take of it being made or used." },
    { line: `That's the whole flow.`, visual: "End on the finished output, full screen." },
  ],
  unboxing: (b, h) => [
    { line: h.text, visual: "The first moment: opening the box, the door or the page. Unedited." },
    { line: `First thing I noticed: [say it as you see it].`, visual: "Point at the one thing that stands out." },
    { line: `It promises ${sayable(b.outcome, 12)}.`, visual: "Close on the product doing that." },
    { line: `[Say whether it did.]`, visual: "Your honest reaction, then the result." },
  ],
  day_in_life: (b, h) => [
    { line: h.text, visual: "Morning, desk, real environment." },
    { line: `Most of my day as ${sayable(b.audience, 6)} is this.`, visual: "The repetitive work, sped up." },
    { line: `${sayable(b.product, 5)} takes that part.`, visual: "Hand off the task on screen." },
    { line: `Which is how ${sayable(b.outcome, 10)}.`, visual: "End of day, the thing finished." },
  ],
  problem_solution: (b, h) => [
    { line: h.text, visual: "Close on the frustrating moment." },
    { line: b.objection ? `People say ${sayable(b.objection, 10)}.` : `If you're one of ${sayable(b.audience, 8)}, you know this one: [say the problem].`, visual: "Show the problem clearly." },
    { line: `Here's the fix: ${sayable(b.product, 5)}.`, visual: "Cut to the product doing the one job." },
    { line: `Same task, ${sayable(b.outcome, 10)}.`, visual: "Before and after side by side." },
  ],
  comparison: (b, h) => [
    { line: h.text, visual: "Split screen set-up shot." },
    { line: `Left is the usual way.`, visual: "The usual way, in real time." },
    { line: `Right is ${sayable(b.product, 5)}.`, visual: "Same task in the product." },
    { line: `${sayable(b.outcome, 12)}.`, visual: "Both results on screen together." },
  ],
  wall_of_text: (b) => [
    { line: `${sayable(b.product, 6)} is for ${sayable(b.audience, 10)}.`, visual: "The place it happens, nobody posing." },
    { line: `${sayable(b.outcome, 16)}.`, visual: "The same shot, held." },
    { line: `that's the whole idea.`, visual: "The same shot, held." },
  ],
  slideshow: (b, h) => [
    { line: h.text, visual: "The product, close." },
    { line: `Who it's for: ${sayable(b.audience, 10)}.`, visual: "The place." },
    { line: `What you get: ${sayable(b.outcome, 12)}.`, visual: "The product in use." },
    { line: `${sayable(b.product, 6)}. Link in bio.`, visual: "The front door, or the page." },
  ],
  chat: (b) => [
    { line: `hi, what is ${sayable(b.product, 6)}?`, visual: "A message comes in." },
    { line: `${sayable(b.outcome, 14)}.`, visual: "The answer." },
    { line: `who's it for?`, visual: "A second question." },
    { line: `${sayable(b.audience, 12)}. The link's in our bio.`, visual: "The answer." },
  ],
  reasons: (b) => [
    { line: `${sayable(b.outcome, 9)}`, visual: "The product, well lit." },
    { line: `Made for ${sayable(b.audience, 8)}`, visual: "The product, well lit." },
  ],
  reply: (b) => [
    { line: `${sayable(b.outcome, 12)}.`, visual: "The product, close." },
    { line: `It's for ${sayable(b.audience, 10)}.`, visual: "The place." },
  ],
};

const WORDS_ONLY = (format: UgcBrief["format"]) => FORMAT_META[format].group !== "camera";

/** Style rewrites the opening line rather than tagging it — voice has to be audible. */
function applyCreatorStyle(line: string, style: CreatorStyle, brief: UgcBrief): string {
  switch (style) {
    // Prepend a whole sentence rather than splicing into the hook: lowercasing the first
    // character mangles acronyms ("AI" → "aI"), and the hook is the line that has to land.
    case "founder": return `I built ${sayable(brief.product, 4)}. ${line}`;
    // The rest are read by someone we have never met, so the line about them is a slot. A
    // script that says "I've done this for years" is a false testimonial the moment the
    // person reading it hasn't.
    case "skeptic": return `[Say what you doubted at first.] ${line}`;
    case "expert": return `[Say what you do, and for how long.] ${line}`;
    case "newcomer": return `First time here. ${line}`;
    case "power_user": return `${line} [Say how often you come back.]`;
  }
}

export function generateScript(brief: UgcBrief, hook: Hook): ScriptScene[] {
  const beats = SCENE_PLANS[brief.format](brief, hook);
  const total = FORMAT_META[brief.format].seconds;
  const per = total / beats.length;
  return beats.map((b, i) => ({
    index: i,
    at: Math.round(i * per),
    line: i === 0 && !WORDS_ONLY(brief.format) ? applyCreatorStyle(b.line, brief.creatorStyle, brief) : b.line,
    visual: b.visual,
  }));
}

// ---- Captions + hashtags ----

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim().split(/\s+/).slice(0, 2).join("");
}

export function generateHashtags(brief: UgcBrief, limit = 6): string[] {
  const from = [brief.product, brief.audience, brief.outcome, brief.format.replace(/_/g, " ")];
  const tags = from.flatMap((s) => s.split(/\s+/).filter((w) => w.length > 3).slice(0, 2)).map((w) => `#${slug(w)}`);
  return [...new Set(tags)].filter((t) => t.length > 2).slice(0, limit);
}

function caption(brief: UgcBrief, hook: Hook, cta: Cta): string {
  return `${hook.text}\n\n${brief.outcome} — for ${brief.audience}.\n\n${cta.text}`;
}

// ---- AI clip shots ----

/** Shots for an AI-made clip when no model wrote any: the product, the place, hands. */
export function clipShots(brief: UgcBrief): string[] {
  const product = sayable(brief.product, 6);
  return [
    `Close-up of hands at work on what ${product} offers: ${sayable(brief.outcome, 14)}`,
    `The place it happens, early light, nobody in frame`,
    `The finished result set down in front of the camera`,
  ];
}

// ---- Versions ----

/** Style pairs used to vary versions. Each is a genuinely different read, not a relabel. */
const VARIATION_MATRIX: { creator: CreatorStyle; voice: VoiceStyle }[] = [
  { creator: "founder", voice: "calm" },
  { creator: "skeptic", voice: "conversational" },
  { creator: "power_user", voice: "energetic" },
  { creator: "expert", voice: "authoritative" },
  { creator: "newcomer", voice: "warm" },
];

export function buildVersion(brief: UgcBrief, hook: Hook, cta: Cta, label: string): UgcVersion {
  const scenes = generateScript(brief, hook);
  const spoken = scenes.map((s) => s.line).join(" ");
  return {
    id: id("ugcv", brief.product, brief.format, hook.id, cta.id, label),
    label,
    hook,
    scenes,
    cta,
    creatorStyle: brief.creatorStyle,
    voiceStyle: brief.voiceStyle,
    voiceDirection: `${VOICE_STYLE_META[brief.voiceStyle].direction} ${CREATOR_STYLE_META[brief.creatorStyle].stance}`,
    durationSeconds: FORMAT_META[brief.format].seconds,
    wordCount: words(spoken),
    caption: caption(brief, hook, cta),
    hashtags: generateHashtags(brief),
    clip: clipShots(brief),
    status: "draft",
  };
}

/**
 * Generate a full UGC package: ranked hooks, CTA options, and N versions that differ in
 * creator and voice style — so a founder picks a read, not a synonym.
 */
export function generateUgc(tenant: string, brief: UgcBrief, opts: { versions?: number; now?: number } = {}): UgcPackage {
  const now = opts.now ?? Date.now();
  const count = Math.max(1, Math.min(5, opts.versions ?? 3));
  const hooks = generateHooks(brief);
  const ctas = generateCtas(brief);

  const versions: UgcVersion[] = [];
  for (let i = 0; i < count; i++) {
    const variation = VARIATION_MATRIX[i % VARIATION_MATRIX.length];
    // The first version keeps the brief's own styles — the founder asked for those.
    const v: UgcBrief = i === 0 ? brief : { ...brief, creatorStyle: variation.creator, voiceStyle: variation.voice };
    versions.push(buildVersion(
      v,
      hooks[i % hooks.length],
      ctas[i % ctas.length],
      i === 0 ? "As briefed" : `${CREATOR_STYLE_META[v.creatorStyle].label} · ${VOICE_STYLE_META[v.voiceStyle].label}`,
    ));
  }

  return {
    id: id("ugc", tenant, brief.product, brief.format, brief.audience, count),
    tenant, brief, versions, hooks, ctas, createdAt: now, updatedAt: now,
  };
}

/** Approve or reject one version. Pure — the package is versioned, never overwritten. */
export function decideVersion(pkg: UgcPackage, versionId: string, status: "approved" | "rejected", now = Date.now()): UgcPackage {
  return {
    ...pkg,
    versions: pkg.versions.map((v) => (v.id === versionId ? { ...v, status } : v)),
    updatedAt: now,
  };
}

/** Edit a version's caption or a script line. Pure. */
export function editVersion(
  pkg: UgcPackage,
  versionId: string,
  patch: { caption?: string; hook?: string; scenes?: { index: number; line?: string; visual?: string }[]; clip?: string[]; videoJobId?: string },
  now = Date.now(),
): UgcPackage {
  return {
    ...pkg,
    versions: pkg.versions.map((v) => {
      if (v.id !== versionId) return v;
      const scenes = patch.scenes
        ? v.scenes.map((s) => {
          const p = patch.scenes!.find((x) => x.index === s.index);
          return p ? { ...s, line: p.line ?? s.line, visual: p.visual ?? s.visual } : s;
        })
        : v.scenes;
      const next = { ...v, hook: patch.hook ? { ...v.hook, text: patch.hook } : v.hook, caption: patch.caption ?? v.caption, scenes, clip: patch.clip ?? v.clip, videoJobId: patch.videoJobId ?? v.videoJobId };
      return { ...next, wordCount: words(scenes.map((s) => s.line).join(" ")) };
    }),
    updatedAt: now,
  };
}
