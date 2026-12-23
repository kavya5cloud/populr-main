import { beatAt, captionTrack, type Reel } from "@/lib/ugc/reel";

// Draws one frame of a post.
//
// The card in the gallery, the player and the file you download all come through here, so what
// you see is what you get. Everything is laid out on a 1080 × 1920 page and scaled to fit.

export const W = 1080;
export const H = 1920;

export type Media = { kind: "image" | "video"; el: HTMLImageElement | HTMLVideoElement; w: number; h: number };
export type Stage = {
  /** The picture behind the words when they've given us nothing of their own. */
  back: HTMLImageElement | null;
  media: Media | null;
  /** Show a wide picture whole, floating over the back. For screens, where the edges matter. */
  frame: boolean;
  font: string;
  /** Viewfinder marks and shot notes, for a script nobody has filmed yet. Never in a file. */
  guides: boolean;
};

type Ctx = CanvasRenderingContext2D;
type Word = { s: string; gap: boolean; w: number };
type Line = { words: Word[]; w: number };

const INK = "#141513", PAPER = "#f4f1e8", MARK = "#ffdf5a", GREEN = "#2f6a4c", GAP = "#ffcf70";
const ease = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);
const font = (c: Ctx, st: Stage, weight: number, size: number) => { c.font = `${weight} ${size}px ${st.font}`; c.textBaseline = "middle"; c.textAlign = "left"; };

/** The moment that says what this format is, for a card that isn't playing. */
export function posterTime(r: Reel): number {
  if (r.look === "note" || r.look === "chat") return r.seconds - 0.1;
  if (r.look === "poster") return 3;
  if (r.look === "slides") return 1;
  if (r.look === "talk") return 0.45;
  return r.beats[0] ? r.beats[0].at + r.beats[0].sec * 0.7 : 1;
}

const usable = (m: Media | null) => (m && (m.kind === "image" ? (m.el as HTMLImageElement).complete : (m.el as HTMLVideoElement).readyState >= 2) ? m : null);
const framed = (st: Stage, m: Media) => m.w > m.h * 1.1 && (st.frame || m.kind === "video");
const loaded = (el: HTMLImageElement | null) => (el?.complete && el.naturalWidth ? el : null);

function box(c: Ctx, x: number, y: number, w: number, h: number, r: number) { c.beginPath(); c.roundRect(x, y, w, h, r); }

function cover(c: Ctx, el: CanvasImageSource, iw: number, ih: number, x: number, y: number, w: number, h: number, zoom = 1, px = 0.5, py = 0.5) {
  const s = Math.max(w / iw, h / ih) * zoom, dw = iw * s, dh = ih * s;
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.drawImage(el, x + (w - dw) * px, y + (h - dh) * py, dw, dh);
  c.restore();
}

/** Their picture filling the frame, or a screen recording floating over one. */
function backdrop(c: Ctx, st: Stage, k: number, o: { px?: number; dim?: number; y?: number; h?: number; frame?: boolean } = {}) {
  const y = o.y ?? 0, h = o.h ?? H, m = usable(st.media);
  c.fillStyle = "#12251d"; c.fillRect(0, y, W, h);
  const b = loaded(st.back), float = m && framed(st, m);
  if (m && !float) cover(c, m.el, m.w, m.h, 0, y, W, h, m.kind === "video" ? 1 : 1.03 + 0.07 * k, o.px ?? 0.5, 0.5);
  else if (b) cover(c, b, b.naturalWidth, b.naturalHeight, 0, y, W, h, 1.03 + 0.07 * k, o.px ?? 0.5, 0.5);
  if (o.dim) { c.fillStyle = `rgba(6,10,8,${o.dim})`; c.fillRect(0, y, W, h); }
  if (m && float && o.frame !== false) {
    const w = 984, mh = Math.min((w * m.h) / m.w, 860), x = (W - w) / 2, top = y + h * 0.4 - mh / 2;
    c.save(); c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 70; c.shadowOffsetY = 34; c.fillStyle = "#0c0f0d"; box(c, x, top, w, mh, 30); c.fill(); c.restore();
    c.save(); box(c, x, top, w, mh, 30); c.clip(); cover(c, m.el, m.w, m.h, x, top, w, mh); c.restore();
    c.strokeStyle = "rgba(255,255,255,.22)"; c.lineWidth = 2; box(c, x, top, w, mh, 30); c.stroke();
  }
}

function wrap(c: Ctx, text: string, max: number): Line[] {
  const words: Word[] = text.split(/(\[[^\]]+\])/).flatMap((p) => {
    const gap = p.startsWith("[");
    return (gap ? p.slice(1, -1) : p).split(/\s+/).filter(Boolean).map((s) => ({ s, gap, w: c.measureText(s).width }));
  });
  const space = c.measureText(" ").width, lines: Line[] = [];
  let cur: Line = { words: [], w: 0 };
  for (const w of words) {
    const next = cur.words.length ? cur.w + space + w.w : w.w;
    if (cur.words.length && next > max) { lines.push(cur); cur = { words: [w], w: w.w }; }
    else { cur.words.push(w); cur.w = next; }
  }
  if (cur.words.length) lines.push(cur);
  // One word alone on the last line reads as a mistake: give it company.
  const last = lines[lines.length - 1], prev = lines[lines.length - 2];
  if (prev && last.words.length === 1 && prev.words.length > 2) {
    const w = prev.words.pop()!;
    prev.w -= w.w + space; last.words.unshift(w); last.w += w.w + space;
  }
  return lines;
}

/** Largest size at which the text fits the space. */
function fit(c: Ctx, st: Stage, weight: number, text: string, max: number, size: number, maxLines: number): { lines: Line[]; size: number } {
  for (let s = size; ; s -= 4) {
    font(c, st, weight, s);
    const lines = wrap(c, text, max);
    if (s <= 34 || (lines.length <= maxLines && lines.every((l) => l.w <= max))) return { lines, size: s };
  }
}

function eachWord(c: Ctx, l: Line, x: number, fn: (w: Word, x: number, i: number) => void) {
  const space = c.measureText(" ").width;
  l.words.forEach((w, i) => { fn(w, x, i); x += w.w + space; });
}

/** White words with a dark edge, readable on anything. */
function outlined(c: Ctx, lines: Line[], y: number, size: number, lh: number, active = -1) {
  c.lineJoin = "round"; c.miterLimit = 2; c.lineWidth = size * 0.17; c.strokeStyle = "rgba(8,10,9,.88)";
  let n = 0;
  const place = (paint: (w: Word, x: number, y: number, n: number) => void) => { n = 0; lines.forEach((l, i) => eachWord(c, l, (W - l.w) / 2, (w, x) => paint(w, x, y + i * lh, n++))); };
  place((w, x, yy) => c.strokeText(w.s, x, yy));
  place((w, x, yy, i) => { c.fillStyle = w.gap ? GAP : i === active ? MARK : "#fff"; c.fillText(w.s, x, yy); });
}

/** Words on hugging white labels. Returns the height used. */
function labels(c: Ctx, lines: Line[], y: number, size: number, o: { bg?: string; ink?: string; r?: number; x?: number } = {}) {
  const lh = size * 1.36, pad = size * 0.42;
  c.fillStyle = o.bg ?? "#fff";
  const left = (l: Line) => (o.x === undefined ? (W - l.w) / 2 : o.x + pad);
  lines.forEach((l, i) => { box(c, left(l) - pad, y + i * lh - 1, l.w + pad * 2, lh + 2, o.r ?? size * 0.28); c.fill(); });
  lines.forEach((l, i) => eachWord(c, l, left(l), (w, x) => { c.fillStyle = w.gap ? "#8a5a12" : o.ink ?? INK; c.fillText(w.s, x, y + (i + 0.53) * lh); }));
  return lines.length * lh;
}

function pop(c: Ctx, k: number, cx: number, cy: number, paint: () => void) {
  const e = ease(k), s = 0.92 + 0.08 * e;
  c.save(); c.globalAlpha *= e; c.translate(cx, cy + (1 - e) * 26); c.scale(s, s); c.translate(-cx, -cy); paint(); c.restore();
}

function shade(c: Ctx, from: number, to: number, a: number) {
  const g = c.createLinearGradient(0, from, 0, to);
  g.addColorStop(0, "rgba(6,10,8,0)"); g.addColorStop(1, `rgba(6,10,8,${a})`);
  c.fillStyle = g; c.fillRect(0, Math.min(from, to), W, Math.abs(to - from));
}

function viewfinder(c: Ctx, st: Stage, n: number, note: string) {
  const a = 70, l = 74; c.strokeStyle = "rgba(255,255,255,.75)"; c.lineWidth = 5; c.lineCap = "round";
  for (const [x, y, sx, sy] of [[a, 250, 1, 1], [W - a, 250, -1, 1], [a, H - 250, 1, -1], [W - a, H - 250, -1, -1]]) {
    c.beginPath(); c.moveTo(x, y + sy * l); c.lineTo(x, y); c.lineTo(x + sx * l, y); c.stroke();
  }
  if (!note) return;
  font(c, st, 600, 34); c.fillStyle = MARK; c.fillText(`Shot ${n}`, 118, 330);
  const { lines, size } = fit(c, st, 500, note, W - 236, 44, 4);
  c.fillStyle = "#fff"; lines.forEach((ln, i) => eachWord(c, ln, 118, (w, x) => c.fillText(w.s, x, 394 + i * size * 1.3)));
}

function talk(c: Ctx, r: Reel, t: number, st: Stage) {
  backdrop(c, st, t / r.seconds);
  shade(c, 1000, H, 0.62);
  const { i, into } = beatAt(r, t), b = r.beats[i];
  if (!b) return;
  if (st.guides && st.media?.kind !== "video") { shade(c, 760, 0, 0.45); viewfinder(c, st, i + 1, b.visual); }
  const cue = captionTrack(b).find((q) => into < q.start + q.sec) ?? captionTrack(b).at(-1);
  if (!cue) return;
  const k = (into - cue.start) / 0.14;
  if (cue.kind === "cue") {
    const { lines, size } = fit(c, st, 600, cue.words[0], 800, 54, 4);
    pop(c, k, W / 2, 1380, () => { font(c, st, 600, 36); const w = c.measureText("Your words").width; c.fillStyle = GAP; c.fillText("Your words", (W - w) / 2, 1286); font(c, st, 600, size); labels(c, lines, 1326, size, { bg: GAP, ink: "#3d2705" }); });
    return;
  }
  const { lines, size } = fit(c, st, 700, cue.words.join(" "), 940, 104, 2);
  const active = Math.min(cue.words.length - 1, Math.floor(((into - cue.start) / cue.sec) * cue.words.length));
  pop(c, k, W / 2, 1380, () => { font(c, st, 700, size); outlined(c, lines, 1380 - ((lines.length - 1) * size * 1.12) / 2, size, size * 1.12, active); });
}

function note(c: Ctx, r: Reel, t: number, st: Stage) {
  backdrop(c, st, t / r.seconds, { dim: 0.44, frame: false });
  let size = 58, blocks: Line[][] = [];
  for (; size > 34; size -= 3) {
    font(c, st, 600, size); blocks = r.beats.map((b) => wrap(c, b.text, 850));
    if (blocks.reduce((n, b) => n + b.length * size * 1.3 + size * 0.9, 0) < 1180) break;
  }
  font(c, st, 600, size);
  const lh = size * 1.3, total = blocks.reduce((n, b) => n + b.length * lh, 0) + (blocks.length - 1) * size * 0.9;
  let y = H / 2 - total / 2 + lh / 2;
  blocks.forEach((b, i) => { pop(c, (t - 0.1 - i * 0.45) / 0.5, W / 2, y, () => outlined(c, b, y, size, lh)); y += b.length * lh + size * 0.9; });
}

function slides(c: Ctx, r: Reel, t: number, st: Stage) {
  const { i, into } = beatAt(r, t), n = Math.max(0, i), b = r.beats[n];
  if (!b) return;
  // Each slide is a different part of the same picture, so one photo is enough for five.
  const crops = [0.5, 0.12, 0.88, 0.32, 0.7], turn = ease(into / 0.32);
  const slide = (j: number, x: number) => { c.save(); c.translate(x, 0); backdrop(c, st, 0.4 + 0.5 * ((j * 7) % 5) / 5, { px: crops[j % 5], dim: 0.16 }); 
    const { lines, size } = fit(c, st, 700, r.beats[j].text, 880, j ? 66 : 84, 6), m = usable(st.media);
    labels(c, lines, (m && framed(st, m) ? 1330 : 900) - (lines.length * size * 1.36) / 2, size); c.restore(); };
  if (n > 0 && turn < 1) slide(n - 1, -W * turn);
  slide(n, n > 0 ? W * (1 - turn) : 0);
  const gap = 30, x0 = W / 2 - ((r.beats.length - 1) * gap) / 2;
  r.beats.forEach((_, j) => { c.fillStyle = j === n ? "#fff" : "rgba(255,255,255,.42)"; c.beginPath(); c.arc(x0 + j * gap, 1690, j === n ? 9 : 7, 0, 7); c.fill(); });
}

function chat(c: Ctx, r: Reel, t: number, st: Stage) {
  c.fillStyle = "#fcfcfa"; c.fillRect(0, 0, W, H);
  const size = 47, lh = 62, max = 700, padX = 38, padY = 27;
  font(c, st, 450, size);
  const rows = r.beats.map((b, i) => { const lines = wrap(c, b.text, max); return { b, i, lines, h: lines.length * lh + padY * 2, w: Math.max(...lines.map((l) => l.w), 40) + padX * 2, ours: i % 2 === 1 }; });
  const shown = rows.filter((q) => t >= q.b.at);
  const bottom = shown.reduce((y, q) => y + q.h * ease((t - q.b.at) / 0.3) + 26, 0);
  let y = 330 - Math.max(0, bottom - 1290);
  c.save(); c.beginPath(); c.rect(0, 270, W, H - 270 - 250); c.clip();
  for (const q of shown) {
    const x = q.ours ? W - 56 - q.w : 56, k = (t - q.b.at) / 0.3, top = y;
    pop(c, k, q.ours ? W - 56 : 56, top + q.h, () => {
      c.fillStyle = q.ours ? GREEN : "#e9eae4"; box(c, x, top, q.w, q.h, 44); c.fill();
      font(c, st, 450, size);
      q.lines.forEach((l, j) => eachWord(c, l, x + padX, (w, wx) => { c.fillStyle = w.gap ? (q.ours ? GAP : "#8a5a12") : q.ours ? "#fff" : INK; c.fillText(w.s, wx, top + padY + (j + 0.52) * lh); }));
    });
    y += q.h * ease(k) + 26;
  }
  const next = rows[shown.length];
  if (next && next.b.at - t < 0.7) {
    const x = next.ours ? W - 56 - 150 : 56; c.fillStyle = next.ours ? GREEN : "#e9eae4"; box(c, x, y, 150, 88, 44); c.fill();
    [0, 1, 2].forEach((d) => { c.fillStyle = next.ours ? "rgba(255,255,255,.9)" : "#85887d"; c.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(t * 6 - d * 0.7)); c.beginPath(); c.arc(x + 45 + d * 30, y + 44, 9, 0, 7); c.fill(); c.globalAlpha = 1; });
  }
  c.restore();
  c.fillStyle = "#f3f4ee"; c.fillRect(0, 0, W, 270); c.fillStyle = "#dfe1d8"; c.fillRect(0, 268, W, 2);
  c.fillStyle = GREEN; c.beginPath(); c.arc(W / 2, 128, 52, 0, 7); c.fill();
  font(c, st, 600, 50); c.fillStyle = "#fff"; const ini = [...(r.name || "?")][0].toUpperCase(); c.fillText(ini, W / 2 - c.measureText(ini).width / 2, 131);
  font(c, st, 500, 34); c.fillStyle = INK; const nm = r.name.length > 34 ? `${r.name.slice(0, 33)}…` : r.name; c.fillText(nm, W / 2 - c.measureText(nm).width / 2, 218);
  c.strokeStyle = "#cfd2c6"; c.lineWidth = 3; box(c, 56, H - 200, W - 112, 104, 52); c.stroke();
  font(c, st, 400, 42); c.fillStyle = "#7a7d72"; c.fillText("Message", 104, H - 147);
}

function poster(c: Ctx, r: Reel, st: Stage) {
  c.fillStyle = PAPER; c.fillRect(0, 0, W, H);
  const m = usable(st.media);
  c.save(); box(c, 48, 48, W - 96, 760, 44); c.clip();
  if (m) cover(c, m.el, m.w, m.h, 48, 48, W - 96, 760); else { const b = loaded(st.back); if (b) cover(c, b, b.naturalWidth, b.naturalHeight, 48, 48, W - 96, 760); }
  c.restore();
  const head = fit(c, st, 700, r.title, 940, 112, 3), lh = head.size * 1.04;
  let y = 910 + head.size * 0.4;
  head.lines.forEach((l, i) => {
    // A marker stroke under the last line, drawn by hand rather than ruled.
    if (i === head.lines.length - 1) { c.save(); c.translate(70, y); c.rotate(-0.012); c.fillStyle = MARK; box(c, -14, -head.size * 0.1, l.w + 34, head.size * 0.52, 10); c.fill(); c.restore(); }
    eachWord(c, l, 70, (w, x) => { c.fillStyle = w.gap ? "#8a5a12" : INK; c.fillText(w.s, x, y); }); y += lh;
  });
  y += 24;
  const room = (H - 120 - y) / Math.max(1, r.beats.length), step = Math.min(room, 178);
  r.beats.forEach((b, i) => {
    c.fillStyle = "#d9d5c6"; c.fillRect(70, y, W - 140, 2);
    font(c, st, 600, 46); c.fillStyle = GREEN; c.fillText(String(i + 1), 74, y + step / 2);
    const row = fit(c, st, 500, b.text, 830, 50, 2);
    row.lines.forEach((l, j) => eachWord(c, l, 160, (w, x) => { c.fillStyle = w.gap ? "#8a5a12" : INK; c.fillText(w.s, x, y + step / 2 + (j - (row.lines.length - 1) / 2) * row.size * 1.18); }));
    y += step;
  });
  font(c, st, 500, 34); c.fillStyle = "#6b6a5e"; c.fillText(r.name.slice(0, 44), 70, H - 74);
}

function reply(c: Ctx, r: Reel, t: number, st: Stage) {
  backdrop(c, st, t / r.seconds, { dim: 0.2 });
  const q = fit(c, st, 650, r.title, 740, 62, 4), h = q.lines.length * q.size * 1.2 + 150;
  pop(c, t / 0.35, W / 2, 360, () => {
    c.save(); c.shadowColor = "rgba(0,0,0,.28)"; c.shadowBlur = 40; c.shadowOffsetY = 14; c.fillStyle = "#fff"; box(c, 120, 240, 840, h, 40); c.fill();
    c.beginPath(); c.moveTo(200, 240 + h - 4); c.lineTo(200, 240 + h + 44); c.lineTo(262, 240 + h - 4); c.fill(); c.restore();
    font(c, st, 500, 34); c.fillStyle = "#6b6e64"; c.fillText("A question we get", 170, 300);
    font(c, st, 650, q.size); q.lines.forEach((l, i) => eachWord(c, l, 170, (w, x) => { c.fillStyle = INK; c.fillText(w.s, x, 340 + (i + 0.55) * q.size * 1.2); }));
  });
  const { i, into } = beatAt(r, t), b = r.beats[i];
  if (b) { const a = fit(c, st, 700, b.text, 860, 70, 5); pop(c, into / 0.25, W / 2, 1300, () => labels(c, a.lines, 1300 - (a.lines.length * a.size * 1.36) / 2, a.size)); }
}

function headline(c: Ctx, r: Reel, t: number, st: Stage) {
  backdrop(c, st, t / r.seconds, { dim: 0.18 });
  const h = fit(c, st, 750, r.title, 860, 108, 4);
  pop(c, t / 0.35, W / 2, 480, () => { c.translate(W / 2, 480); c.rotate(-0.026); c.translate(-W / 2, -480); labels(c, h.lines, 480 - (h.lines.length * h.size * 1.2) / 2 - 40, h.size, { bg: MARK, r: 14 }); });
  const { i, into } = beatAt(r, t), b = r.beats[i];
  if (b) { const a = fit(c, st, 650, b.text, 840, 64, 5), last = i === r.beats.length - 1; pop(c, into / 0.25, W / 2, 1380, () => labels(c, a.lines, 1380 - (a.lines.length * a.size * 1.36) / 2, a.size, last ? { bg: INK, ink: "#fff" } : {})); }
}

function split(c: Ctx, r: Reel, t: number, st: Stage) {
  const k = t / r.seconds, half = H / 2, { i, into } = beatAt(r, t);
  backdrop(c, st, k, { y: 0, h: half, px: 0.15, frame: false }); c.fillStyle = "rgba(38,40,38,.66)"; c.fillRect(0, 0, W, half);
  backdrop(c, st, 1 - k, { y: half, h: half, px: 0.8, frame: false });
  c.fillStyle = "#fff"; c.fillRect(0, half - 5, W, 10);
  const tag = (s: string, y: number, bg: string, ink: string) => { font(c, st, 600, 40); const w = c.measureText(s).width; c.fillStyle = bg; box(c, 56, y, w + 52, 76, 20); c.fill(); c.fillStyle = ink; c.fillText(s, 82, y + 40); };
  tag("The usual way", 212, "rgba(255,255,255,.9)", INK); tag(r.name.slice(0, 30), half + 56, GREEN, "#fff");
  const line = (n: number, y: number) => { const b = r.beats[n]; if (!b || i < n) return; const a = fit(c, st, 650, b.text, 860, 62, 4); pop(c, (t - b.at) / 0.25, W / 2, y, () => labels(c, a.lines, y - (a.lines.length * a.size * 1.36) / 2, a.size)); };
  if (i >= 2) { line(0, 560); const b = r.beats[Math.min(i, r.beats.length - 1)], a = fit(c, st, 700, b.text, 880, 68, 5); pop(c, into / 0.25, W / 2, 1460, () => labels(c, a.lines, 1460 - (a.lines.length * a.size * 1.36) / 2, a.size, { bg: MARK })); }
  else { line(0, 560); line(1, 1460); }
  if (t < 1.6 + 0.3) { const h = fit(c, st, 750, r.title, 860, 96, 3), a = c.globalAlpha; c.globalAlpha = 1 - ease((t - 1.6) / 0.3); pop(c, t / 0.3, W / 2, half, () => labels(c, h.lines, half - (h.lines.length * h.size * 1.36) / 2, h.size, { bg: MARK })); c.globalAlpha = a; }
}

export function draw(c: Ctx, r: Reel, t: number, st: Stage, scale: number) {
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.globalAlpha = 1; c.imageSmoothingQuality = "high";
  switch (r.look) {
    case "talk": return talk(c, r, t, st);
    case "note": return note(c, r, t, st);
    case "slides": return slides(c, r, t, st);
    case "chat": return chat(c, r, t, st);
    case "poster": return poster(c, r, st);
    case "reply": return reply(c, r, t, st);
    case "headline": return headline(c, r, t, st);
    case "split": return split(c, r, t, st);
  }
}
