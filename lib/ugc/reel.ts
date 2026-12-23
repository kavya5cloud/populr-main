import { FORMAT_META, type Look, type UgcFormat, type UgcVersion } from "./types";

// A script laid out in time: which words are on screen, and when.
//
// Pure, so the small preview, the big player and the downloaded file are the same video. The
// drawing is app/studio/ugc/draw.ts; nothing in here knows what a pixel is.

export type Beat = { text: string; visual: string; at: number; sec: number };
export type Reel = {
  look: Look;
  /** The hook, for looks that set it apart from the rest. */
  title: string;
  /** The business, as it signs itself. */
  name: string;
  beats: Beat[];
  /** Running time. A picture has one too: how long its preview is held. */
  seconds: number;
  still: boolean;
};

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Seconds a line needs: spoken aloud, or read off the screen by someone who has never seen it. */
function secondsFor(look: Look, text: string): number {
  const n = wordCount(text);
  if (look === "talk") return Math.max(1.4, n / 2.6);
  if (look === "chat") return Math.max(1.5, 0.9 + n * 0.17);
  return Math.max(1.8, 0.9 + n * 0.28);
}

export function reelFor(v: Pick<UgcVersion, "hook" | "scenes">, format: UgcFormat, name: string): Reel {
  const look = FORMAT_META[format].look;
  const title = v.hook.text;
  const lines = v.scenes.filter((s) => s.line.trim());
  // Looks with a headline already show the hook; saying it again as the first line repeats it.
  const apart = look === "poster" || look === "reply" || look === "headline" || look === "split";
  let from = apart ? lines.filter((s) => !same(s.line, title)) : lines;
  if (look === "slides" && lines[0] && !same(lines[0].line, title)) from = [{ index: -1, at: 0, line: title, visual: lines[0].visual }, ...lines];
  if (look === "poster") from = from.slice(0, 4);
  let at = apart && look !== "poster" ? 1.6 : 0;
  const beats = from.map((s) => {
    const sec = secondsFor(look, s.line);
    const beat = { text: s.line, visual: s.visual, at, sec };
    at += sec;
    return beat;
  });
  const words = beats.reduce((n, b) => n + wordCount(b.text), 0);
  const seconds = look === "note" ? Math.min(20, Math.max(6, 1.5 + words * 0.28)) : look === "poster" ? 6 : at + (look === "chat" ? 1.4 : 0.6);
  return { look, title, name, beats, seconds: Math.round(seconds * 10) / 10, still: look === "poster" };
}

/** The same words over a clip of a set length: the captions are spread evenly along it. */
export function fitTo(reel: Reel, seconds: number): Reel {
  if (!(seconds > 0) || reel.still) return reel;
  const k = seconds / reel.seconds;
  return { ...reel, seconds, beats: reel.beats.map((b) => ({ ...b, at: b.at * k, sec: b.sec * k })) };
}

/** The line on screen at `t`, and how far through it we are. */
export function beatAt(reel: Reel, t: number): { i: number; into: number } {
  let i = -1;
  reel.beats.forEach((b, n) => { if (t >= b.at) i = n; });
  return { i, into: i < 0 ? 0 : t - reel.beats[i].at };
}

export type Cue = { kind: "words" | "cue"; words: string[]; start: number; sec: number };

/** A spoken line as the few words shown at a time. A gap in brackets is one cue, not a caption. */
export function captionTrack(beat: Beat): Cue[] {
  const parts = beat.text.split(/(\[[^\]]+\])/).map((p) => p.trim()).filter(Boolean);
  const cues: Omit<Cue, "start" | "sec">[] = parts.flatMap((p) => {
    if (p.startsWith("[")) return [{ kind: "cue" as const, words: [p.slice(1, -1)] }];
    const out: Omit<Cue, "start" | "sec">[] = [];
    let run: string[] = [];
    const flush = () => { if (run.length) out.push({ kind: "words", words: run }); run = []; };
    for (const w of p.split(/\s+/)) {
      if (run.length && (run.length >= 4 || run.join(" ").length + w.length > 18)) flush();
      run.push(w);
      if (/[.?!,।॥:;]$/.test(w)) flush();
    }
    flush();
    return out;
  });
  const weight = (c: Omit<Cue, "start" | "sec">) => (c.kind === "cue" ? 4 : Math.max(1, c.words.length));
  const total = cues.reduce((n, c) => n + weight(c), 0) || 1;
  let start = 0;
  return cues.map((c) => {
    const sec = (weight(c) / total) * beat.sec;
    const cue = { ...c, start, sec };
    start += sec;
    return cue;
  });
}

/** Parts still waiting for the person filming. A file can't be made with these in it. */
export const gapsIn = (reel: Reel): string[] =>
  [reel.look === "talk" || reel.look === "note" || reel.look === "chat" ? "" : reel.title, ...reel.beats.map((b) => b.text)].flatMap((s) => s.match(/\[[^\]]+\]/g) ?? []);
