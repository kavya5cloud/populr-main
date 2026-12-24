import type { VideoSpec } from "@/lib/content/types";
import { MVP_REQUEST, estimateCostUsd } from "@/lib/creative/config";
import { specHashOf } from "@/lib/creative/jobs";
import { clipShots } from "./engine";
import type { UgcBrief, UgcVersion } from "./types";

// A UGC script's AI-made clip: what the provider is asked to draw.
//
// Product, place and hands. Never a person talking, and never a customer. An invented customer
// recommending a real business is a fake testimonial: the US bans them outright (16 CFR 465),
// and a shopper in Pune is misled exactly as much as one in Ohio. So the clip shows the thing,
// the owner adds their own voice, and the words with a person behind them get filmed by one.

/** Long enough for three shots, and what the plans are priced on. See COSTS in lib/billing/plans.ts. */
export const CLIP_SECONDS = 8;
const MAX_SHOTS = 4;
const MAX_SHOT_CHARS = 240;

/** Shots that would put a made-up person, brand mark or screen in the video. */
const NOT_ALLOWED = /\b(faces?|smil\w*|selfie|testimonial\w*|customers?|spokes\w*|influencer\w*|creator|presenter|talk\w*|speak\w*|says?|saying|interview\w*|reaction|celebrit\w*|logos?|captions?|subtitles?|on-screen text|text overlay|screens?|screenshot\w*|dashboards?|phone display|typing|urls?|websites?|web pages?|browsers?|buttons?|input fields?|laptops?|tablets?|cursor|notifications?|apps?)\b/i;

/** "No faces" is a shot that obeys the rule, not one that breaks it. */
const RULED_OUT = /\b(?:no|without|never|not)\s+(?:[\w-]+\s+){0,2}?(?:faces?|customers?|logos?|(?:(?:phone|laptop|tablet)\s+)?screens?|laptops?|captions?|on-screen text)\b/gi;

/** The shots a clip may use, in order. Drops anything that isn't a sentence about a thing. */
export function cleanClip(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.replace(/\s+/g, " ").trim().slice(0, MAX_SHOT_CHARS))
    .filter((s) => s.length >= 8 && !NOT_ALLOWED.test(s.replace(RULED_OUT, "")))
    .slice(0, MAX_SHOTS);
}

export type ClipShot = { n: number; startSec: number; durationSec: number; shot: string };
export type ClipPlan = { shots: ClipShot[]; spec: VideoSpec; specHash: string; costEstimate: number | null };

/** Whole seconds for each of `n` shots, adding up to `total`. The first shots get the spare ones. */
export function fitSeconds(n: number, total: number): number[] {
  if (n <= 0) return [];
  const each = Math.floor(total / n);
  const spare = total - each * n;
  return Array.from({ length: n }, (_, i) => each + (i < spare ? 1 : 0));
}

/** The shots as they will be filmed: the version's own, or the brief's when none survive. */
export function shotsFor(brief: UgcBrief, version: UgcVersion, seconds = CLIP_SECONDS): ClipShot[] {
  const own = cleanClip(version.clip);
  const shots = own.length ? own : clipShots(brief);
  let at = 0;
  return fitSeconds(shots.length, seconds).map((sec, i) => {
    const s = { n: i + 1, startSec: at, durationSec: sec, shot: shots[i] };
    at += sec;
    return s;
  });
}

export function planClip(brief: UgcBrief, version: UgcVersion): ClipPlan {
  const shots = shotsFor(brief, version);
  const prompt = [
    // The order the model's own guide asks for: subject, action, place, light, camera, look,
    // then limits. It also says shots are followed in order but exact seconds are not, and that
    // two camera moves in one shot make the picture swim. So: no timings, one move, small actions.
    `Subject: ${brief.product}. The same item, the same hands and the same place in every shot.`,
    ``,
    ...shots.map((s) => `Shot ${s.n}: ${s.shot.replace(/[.\s]+$/, "")}.`),
    ``,
    `Light and colour: daylight from a window, natural colours, soft shadows, no colour grade.`,
    `Camera: a phone held by someone who works there. Each shot is either fixed or one slow push-in. Every movement is small, slow and finished before the cut.`,
    `Look: real surfaces with crumbs, scratches and steam. Hands keep their shape, and nothing melts, floats or changes size.`,
    ``,
    `Constraints: nobody speaks and no face is visible; hands only. No customers, reviews or testimonials. No logo or brand mark. No readable text, signs, labels, numbers or screens.`,
  ].join("\n");
  const spec: VideoSpec = {
    modality: "video", kind: "ugc_video", prompt,
    durationSec: CLIP_SECONDS, aspectRatio: MVP_REQUEST.ratio,
    scenes: shots.map((s) => ({ description: s.shot, durationSec: s.durationSec })),
  };
  return {
    shots, spec,
    specHash: specHashOf({ prompt, durationSec: CLIP_SECONDS, aspectRatio: MVP_REQUEST.ratio, resolution: MVP_REQUEST.resolution }),
    costEstimate: estimateCostUsd(CLIP_SECONDS),
  };
}

/** Goes on the caption of anything posted with an AI clip. India's ad code asks for this wording. */
export const AI_LABEL = "Video created using AI";

export const withAiLabel = (caption: string) => (caption.includes(AI_LABEL) ? caption : `${caption.trimEnd()}\n\n${AI_LABEL}`);
