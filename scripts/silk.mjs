// Draws the soft light behind the home page: node scripts/silk.mjs
//
// The hero moves (app/components/home/LightField.tsx draws it live, with this same formula).
// Everywhere else the light holds still, so it is drawn once here and shipped as small WebP
// files: one per colour, plus the hero's own first frame, which shows before the live one
// starts, and instead of it when someone has asked for less motion.

import sharp from "sharp";
import { mkdirSync } from "node:fs";

const OUT = "public/home";

/** Deep, mid, soft, light. */
const PALETTES = {
  hero:   ["#0e2a22", "#2b6450", "#7fae93", "#f3f0d2"],
  moss:   ["#1f3416", "#4a6f2c", "#86a857", "#dce8ae"],
  teal:   ["#0d2a2b", "#1d5454", "#5a938c", "#cbe3d6"],
  indigo: ["#1b1f5c", "#39439b", "#7c89cf", "#d7dcf3"],
  clay:   ["#4a2414", "#8a4a2c", "#bf8763", "#f1dcc7"],
  rose:   ["#541d2a", "#9c4658", "#cf8b94", "#f5d9d6"],
  ochre:  ["#5a3a0c", "#a5711e", "#d8ac54", "#f7e6b4"],
  plum:   ["#31204a", "#624885", "#a28cbe", "#e5daf0"],
  sky:    ["#1a3b5e", "#3b6f9e", "#88b1cf", "#e1eef3"],
};

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), ux), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux), uy);
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.03 + 7.1, y * 2.03 + 3.7) * 0.3 + noise(x * 4.1 + 1.3, y * 4.1 + 9.2) * 0.15;

/** Brightness at a point. Long, slightly tilted folds, bent by a slower noise. */
function silk(u, v, seed, tilt, threads) {
  const x = u * Math.cos(tilt) + v * Math.sin(tilt), y = -u * Math.sin(tilt) + v * Math.cos(tilt);
  const bend = noise(x * 0.9 + seed, y * 1.2 + seed * 1.7);
  const fold = fbm(x * 0.55 + seed * 2.3, y * 3.1 + bend * 1.5 + seed);
  const thread = noise(x * 1.6 + seed, y * 26 + bend * 9) - 0.5;
  return fold + thread * threads;
}

async function draw(name, w, h, { seed, tilt, threads, low, high, quality }) {
  const stops = PALETTES[name].map(rgb);
  const px = Buffer.alloc(w * h * 3);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const t = smooth(low, high, silk((i / h), j / h, seed, tilt, threads)) * 3;
    const k = Math.min(2, Math.floor(t)), f = t - k;
    // A little grain, so a long gradient doesn't band.
    const g = (hash(i * 0.71, j * 0.93) - 0.5) * 3;
    for (let c = 0; c < 3; c++) px[(j * w + i) * 3 + c] = Math.max(0, Math.min(255, mix(stops[k][c], stops[k + 1][c], f) + g));
  }
  const info = await sharp(px, { raw: { width: w, height: h, channels: 3 } }).webp({ quality }).toFile(`${OUT}/${name}.webp`);
  console.log(name, `${w}x${h}`, `${(info.size / 1024).toFixed(1)} KB`);
}

mkdirSync(OUT, { recursive: true });
await draw("hero", 1600, 1000, { seed: 4.2, tilt: 0.12, threads: 0.02, low: 0.24, high: 0.86, quality: 86 });
let seed = 11;
for (const name of Object.keys(PALETTES).filter((n) => n !== "hero")) {
  await draw(name, 800, 600, { seed: (seed += 3.7), tilt: -0.5, threads: 0.09, low: 0.2, high: 0.92, quality: 86 });
}
