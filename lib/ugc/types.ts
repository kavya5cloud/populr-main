import type { LanguageCode } from "@/lib/i18n/languages";

// UGC workflow contracts.
//
// UGC is the one content type Populr could describe but not produce: the studio had a UGC
// section with a "Soon" badge. This layer makes it real — hooks, scripts, testimonials,
// demo scripts, creator and voice styles, CTAs, versions — and hands the result to the
// existing Draft Manager and Publishing Engine rather than growing its own.

export const UGC_FORMATS = [
  "testimonial", "product_demo", "unboxing", "day_in_life", "problem_solution", "comparison",
  "wall_of_text", "slideshow", "chat", "reasons", "reply",
] as const;
export type UgcFormat = (typeof UGC_FORMATS)[number];

/** How a format is put on screen. */
export type Look = "talk" | "note" | "slides" | "chat" | "poster" | "reply" | "headline" | "split";

export type FormatMeta = {
  label: string; blurb: string; seconds: number; look: Look;
  /** Someone on camera, words that do the work on their own, or a picture. */
  group: "camera" | "text" | "image";
  /** What this format needs from the writer, over and above the rules for all of them. */
  shape: string;
};

const SPOKEN = `4 to 6 scenes, each a line said out loud. scenes[0].line is the hook, word for word.`;

export const FORMAT_META: Record<UgcFormat, FormatMeta> = {
  testimonial: { label: "Customer story", blurb: "A real customer, in their own words.", seconds: 30, look: "talk", group: "camera", shape: SPOKEN },
  product_demo: { label: "Product demo", blurb: "Show the thing working, in one take.", seconds: 45, look: "talk", group: "camera", shape: SPOKEN },
  unboxing: { label: "First impression", blurb: "Opening it, and what they think.", seconds: 40, look: "talk", group: "camera", shape: SPOKEN },
  day_in_life: { label: "Day in the life", blurb: "The product inside a real working day.", seconds: 50, look: "talk", group: "camera", shape: SPOKEN },
  problem_solution: {
    label: "Problem, then fix", blurb: "Name the pain big, then answer it.", seconds: 15, look: "headline", group: "text",
    shape: `Words on screen, nobody speaks. hook names the problem in under 8 words. Then exactly 3 scenes under 14 words each: what goes wrong, what this does about it, what to do now. Don't repeat the hook in the scenes.`,
  },
  comparison: {
    label: "Before and after", blurb: "The usual way on top, yours below.", seconds: 14, look: "split", group: "text",
    shape: `Words on screen, nobody speaks. hook under 8 words. Then exactly 3 scenes under 14 words each: the usual way, this way, the difference. Never name a competitor. Don't repeat the hook in the scenes.`,
  },
  wall_of_text: {
    label: "Wall of text", blurb: "One honest note over quiet footage.", seconds: 10, look: "note", group: "text",
    shape: `One note that sits still on screen, nobody speaks. 30 to 55 words in all, split into 3 scenes. Typed the way a person types: lowercase, no greeting, no sign-off, no exclamation marks.`,
  },
  slideshow: {
    label: "Slideshow", blurb: "One idea a slide, swiped through.", seconds: 15, look: "slides", group: "text",
    shape: `5 slides, nobody speaks. hook is the first slide, under 9 words. Then 4 scenes, each the words on one slide, under 14 words, one idea each.`,
  },
  chat: {
    label: "Chat thread", blurb: "The questions buyers send, answered.", seconds: 14, look: "chat", group: "text",
    shape: `A message thread between someone asking and the business answering, nobody speaks. 6 scenes, alternating, the asker first. Under 16 words each. The asker asks what buyers really ask before they buy. The business answers with facts from the page. The asker never praises anything and never says they bought it. hook is the first question.`,
  },
  reasons: {
    label: "Reasons why", blurb: "A picture with a few good reasons.", seconds: 6, look: "poster", group: "image",
    shape: `A picture, not a video. hook is the headline, under 8 words, naming the product and how many reasons there are. Then exactly that many scenes, 3 or 4, each one reason under 10 words that is a fact from the page.`,
  },
  reply: {
    label: "Answer a question", blurb: "One real question, answered straight.", seconds: 12, look: "reply", group: "text",
    shape: `hook is one question buyers really ask, the way they'd type it, under 12 words. Then 3 scenes that answer it, on screen, under 14 words each. The first gives the straight answer: yes, no, or the number.`,
  },
};

/** How the creator comes across. Changes the writing, not just a label. */
export const CREATOR_STYLES = ["founder", "power_user", "skeptic", "expert", "newcomer"] as const;
export type CreatorStyle = (typeof CREATOR_STYLES)[number];

export const CREATOR_STYLE_META: Record<CreatorStyle, { label: string; stance: string }> = {
  founder: { label: "The owner", stance: "Speaks from having built it — direct, specific, no marketing gloss." },
  power_user: { label: "Power user", stance: "Deep in the workflow; leads with the trick nobody else knows." },
  skeptic: { label: "Won-over skeptic", stance: "Opens with the objection, then shows what changed their mind." },
  expert: { label: "Practitioner", stance: "Frames it against how the job is normally done." },
  newcomer: { label: "First-timer", stance: "Relatable confusion resolved on camera — good for wide reach." },
};

export const VOICE_STYLES = ["calm", "energetic", "conversational", "authoritative", "warm"] as const;
export type VoiceStyle = (typeof VOICE_STYLES)[number];

export const VOICE_STYLE_META: Record<VoiceStyle, { label: string; direction: string }> = {
  calm: { label: "Calm", direction: "Even pace, no hype. Let the product carry it." },
  energetic: { label: "Energetic", direction: "Fast cuts, rising delivery. Best for short vertical formats." },
  conversational: { label: "Conversational", direction: "Like explaining it to a friend. Contractions, pauses, imperfection." },
  authoritative: { label: "Authoritative", direction: "Measured and precise. Earns trust on substance." },
  warm: { label: "Warm", direction: "Personal and unhurried. Good for testimonial and story formats." },
};

/** What's different when the thing being marketed is an AI agent: it has a screen, not a shop. */
const AGENT: Partial<Record<UgcFormat, Partial<FormatMeta>>> = {
  product_demo: { label: "One task, start to finish", blurb: "Your screen, one job, no cuts." },
  chat: {
    label: "Prompt and answer", blurb: "Someone asks. Your agent does it.",
    shape: `A thread between a person and the agent, nobody speaks. 6 scenes, alternating, the person first. Under 16 words each. The person asks for one real task the page says it does. The agent says what it did or needs to know. It only does things the page says it can do. The person never praises it. hook is the first request.`,
  },
  reasons: { label: "What it can do", blurb: "The jobs it takes, on one picture." },
  comparison: { label: "By hand, then by agent", blurb: "The slow way on top, yours below." },
  reply: { blurb: "Is it safe? What does it cost? Answered." },
  testimonial: { label: "A user's story", blurb: "Someone who uses it, in their own words." },
  unboxing: { label: "First run", blurb: "Opening it for the first time, unedited." },
};
export const metaFor = (format: UgcFormat, kind?: string): FormatMeta =>
  kind === "agent" ? { ...FORMAT_META[format], ...AGENT[format] } : FORMAT_META[format];

export type UgcBrief = {
  /** An AI agent rather than a shop, a service or a product. */
  kind?: "agent";
  product: string;
  audience: string;
  /** The change the product creates — what the video is actually about. */
  outcome: string;
  format: UgcFormat;
  creatorStyle: CreatorStyle;
  voiceStyle: VoiceStyle;
  /** What they asked for, in their own words. */
  idea?: string;
  /** Optional objection to address head-on. */
  objection?: string;
  platform?: string;
  /** The business's own site. Scripts are written from what it says. */
  site?: string;
  /** What the lines are spoken in. Absent means English. */
  language?: LanguageCode;
};

export type Hook = {
  id: string;
  text: string;
  /** Why this hook should stop a scroll — stated, so it can be argued with. */
  rationale: string;
  /** 0..1 — derived from format fit and specificity, not a flourish. */
  strength: number;
};

export type ScriptScene = {
  index: number;
  /** Seconds from the start of the video. */
  at: number;
  /** What is said. */
  line: string;
  /** What is on screen. */
  visual: string;
};

export type Cta = { id: string; text: string; kind: "soft" | "direct" | "curiosity" };

export type UgcVersion = {
  id: string;
  label: string;
  hook: Hook;
  scenes: ScriptScene[];
  cta: Cta;
  creatorStyle: CreatorStyle;
  voiceStyle: VoiceStyle;
  /** Direction for whoever (or whatever) shoots it. */
  voiceDirection: string;
  durationSeconds: number;
  wordCount: number;
  /** Body copy for the post that carries the video. */
  caption: string;
  hashtags: string[];
  status: "draft" | "approved" | "rejected";
  /** Shots for an AI-made clip of this script: the product, the place, hands. Never a face. */
  clip?: string[];
  /** Figures in the script that the site doesn't mention, for the owner to check. */
  checks?: string[];
  /** The latest AI clip asked for from this version (creative_jobs.id). */
  videoJobId?: string;
};

export type UgcPackage = {
  id: string;
  tenant: string;
  brief: UgcBrief;
  versions: UgcVersion[];
  hooks: Hook[];
  ctas: Cta[];
  createdAt: number;
  updatedAt: number;
};

export type UgcRecord = UgcPackage;
