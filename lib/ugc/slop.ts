// The phrases that tell a viewer a machine wrote this.
//
// Asking a model to "sound human" does little: it reaches for the same thirty openers every
// time. Naming them works, and so does checking, because it uses them anyway. A line that
// matches is sent back once to be rewritten; a hook that still matches is not used.

const SLOP = [
  /\bever wonder(?:ed)?\b/i, /\bwhat if (?:you|your|i told)\b/i, /^\s*(?:just )?imagine\b/i, /\bpicture this\b/i,
  /\bstop scrolling\b/i, /\byou (?:won['’]t|wouldn['’]t) believe\b/i, /\blook no further\b/i, /\bsay (?:goodbye|hello) to\b/i,
  /\bgame[- ]?chang\w*/i, /\bnext[- ]level\b/i, /\bhits? different\b/i, /\bhidden gem\b/i, /\bmust[- ]have\b/i,
  /\b(?:pinch|dash|touch|sprinkle|dose) of (?:love|magic|joy)\b/i, /\bwith (?:love|care|passion|a smile)\b/i, /\byou can trust\b/i, /\bfrom chaos\b/i, /\bchaos (?:in)?to (?:clarity|order|calm)\b/i, /\bin (?:mere |just )?seconds\b/i, /\bhands to yours\b/i,
  /\bfresh love\b/i, /\blove[- ]made\b/i, /\blittle (?:celebration|piece of heaven|moment of joy)\b/i,
  /\b(?:elevate|unlock|unleash|supercharge|revolutioni[sz]e|streamline|empower)\b/i, /\btransform (?:your|the way)\b/i,
  /\b(?:seamless|effortless|cutting[- ]edge|world[- ]class|curated)(?:ly)?\b/i, /\bmouth[- ]?watering\b/i, /\bindulge\b/i, /\btreat yourself\b/i,
  /\bthe best part\?/i, /\bhere['’]s the (?:thing|kicker|deal)\b/i, /\bplot twist\b/i, /\bspoiler\b/i, /\bsimple as that\b/i,
  /\bin today['’]s\b/i, /\bwe['’]?ve got you covered\b/i, /\bnot just\b[^.?!]{1,60}\bbut\b/i, /\bisn['’]t just\b/i, /\bno (?:fuss|stress), (?:no|just)\b/i,
  /\btake (?:your|it)\b[^.?!]{0,30}\bto the next\b/i, /\bmarketing engine\b/i, /\bcommitment to quality\b/i,
  /\bfuel(?:s|led|ling)? (?:our|the|your) \w+/i, /\balign(?:s|ed)? with (?:our|your)\b/i, /\bour (?:mission|vision|journey|passion) (?:is|to|of|for)\b/i,
];

/** The stock phrase in this text, or null. */
export function slopIn(text: string): string | null {
  for (const r of SLOP) { const m = r.exec(text); if (m) return m[0].trim(); }
  return null;
}

/** Emoji and spaced dashes, which nobody types into a caption by the dozen. */
export function plain(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]+/gu, "")
    .replace(/\s+–\s+|\s*—\s*/g, ", ")
    .replace(/[‐‑]/g, "-")
    .replace(/[^\S\n]{2,}/g, " ").replace(/\s+([,.!?])/g, "$1").replace(/,\s*([.!?])/g, "$1")
    .trim();
}
