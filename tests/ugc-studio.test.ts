import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { beatAt, captionTrack, fitTo, gapsIn, reelFor } from "@/lib/ugc/reel";
import { readIdeas } from "@/lib/ugc/ideas";
import { SAMPLES } from "@/lib/ugc/samples";
import { looksLikePhoto, photoUrls } from "@/lib/ugc/site-photos";
import { plain, slopIn } from "@/lib/ugc/slop";
import { STOCK, stockFor, stockSrc } from "@/lib/ugc/stock";
import { buildPrompt } from "@/lib/ugc/ai";
import { FORMAT_META, UGC_FORMATS, metaFor, type UgcBrief, type UgcFormat } from "@/lib/ugc/types";

// The studio: a script laid out as a video, the words that never get into one, and the pictures
// that go behind it.

const v = (hook: string, lines: string[]) => ({ hook: { id: "h", text: hook, rationale: "", strength: 1 }, scenes: lines.map((line, index) => ({ index, at: 0, line, visual: "" })) });
const brief: UgcBrief = { product: "Asha's Bakery", audience: "families", outcome: "fresh bread by 8", format: "slideshow", creatorStyle: "founder", voiceStyle: "conversational", language: "en-IN" };

describe("a script as a video", () => {
  it("gives every line its own time, in order, inside the running time", () => {
    for (const f of UGC_FORMATS) {
      const r = reelFor(v(SAMPLES[f].hook, SAMPLES[f].lines), f, "Asha's");
      expect(r.beats.length, f).toBeGreaterThan(1);
      r.beats.forEach((b, i) => { if (i) expect(b.at, f).toBeGreaterThanOrEqual(r.beats[i - 1].at); });
      if (!r.still && r.look !== "note") expect(r.beats.at(-1)!.at + r.beats.at(-1)!.sec, f).toBeLessThanOrEqual(r.seconds + 0.06);
      expect(r.seconds, f).toBeLessThan(61);
    }
  });

  it("doesn't say the hook twice where the look already shows it", () => {
    expect(reelFor(v("Is it eggless?", ["Is it eggless?", "Yes, all of it."]), "reply", "A").beats.map((b) => b.text)).toEqual(["Yes, all of it."]);
    // A slideshow opens on it, so there it's added when it's missing.
    expect(reelFor(v("3 loaves", ["rye", "white"]), "slideshow", "A").beats[0].text).toBe("3 loaves");
  });

  it("stretches to a clip and still ends with it", () => {
    const r = fitTo(reelFor(v("a", ["one two three", "four five"]), "product_demo", "A"), 20);
    expect(r.seconds).toBe(20);
    expect(beatAt(r, 19.9).i).toBe(1);
    expect(r.beats[1].at + r.beats[1].sec).toBeLessThanOrEqual(20);
  });

  it("captions a few words at a time and loses none", () => {
    const [b] = reelFor(v("a", ["This is the sourdough. [Say what it tastes like.] We bake it at five.", "x"]), "product_demo", "A").beats;
    const cues = captionTrack(b);
    expect(cues.filter((c) => c.kind === "words").every((c) => c.words.length <= 4)).toBe(true);
    expect(cues.flatMap((c) => (c.kind === "words" ? c.words : [])).join(" ")).toBe("This is the sourdough. We bake it at five.");
    expect(cues.find((c) => c.kind === "cue")!.words).toEqual(["Say what it tastes like."]);
    expect(cues.reduce((n, c) => n + c.sec, 0)).toBeCloseTo(b.sec, 5);
  });

  it("knows what still has to be filled in before a file can be made", () => {
    expect(gapsIn(reelFor(v("a", ["Hello. [Say how you found us.]", "x"]), "testimonial", "A"))).toEqual(["[Say how you found us.]"]);
    expect(gapsIn(reelFor(v("a", ["Hello.", "x"]), "testimonial", "A"))).toEqual([]);
  });
});

describe("words nobody would write", () => {
  it("catches stock phrases and leaves plain ones", () => {
    for (const s of ["Ever wonder why?", "Baked with love", "A total game-changer", "Quality you can trust", "Not just bread, but a story"]) expect(slopIn(s), s).toBeTruthy();
    for (const s of ["We bake at five.", "Order by nine for the same day.", "Do you deliver to Andheri?", "Eggless brownies, 6 to a box."]) expect(slopIn(s), s).toBeNull();
  });
  it("takes out emoji and the dashes", () => {
    expect(plain("Fresh bread 🍞 — by eight")).toBe("Fresh bread, by eight");
    expect(plain("cakes—same day")).toBe("cakes, same day");
    expect(plain("7–9 am")).toBe("7–9 am");
  });
  it("the samples pass their own check", () => {
    for (const f of UGC_FORMATS) for (const l of [SAMPLES[f].hook, ...SAMPLES[f].lines]) expect(slopIn(l), l).toBeNull();
  });
});

describe("ideas about their business", () => {
  const idea = (format: string, hook: string, lines: string[], ask = "Show the bread") => ({ format, idea: ask, hook, lines });
  const read = (...ideas: unknown[]) => readIdeas({ ideas }, brief, "Asha's Bakery. Sourdough 180 rupees. Baked by 7 am.").map((i) => i.format);
  it("keeps the ones that hold up", () => {
    expect(read(idea("slideshow", "how we bake", ["mixed the night before", "in the oven at five"]))).toEqual(["slideshow"]);
  });
  it("drops made-up customers, stock phrases, invented figures, talk about buyers, and repeats", () => {
    expect(read(
      idea("reply", "is it good?", ["my family loved it so much", "I order every week"]),
      idea("chat", "ever wonder why?", ["ever wonder why?", "because"]),
      idea("reasons", "3 reasons", ["over 12,000 happy homes", "fresh"]),
      idea("problem_solution", "what do buyers ask?", ["one", "two"]),
      idea("nonsense", "a", ["one", "two"]),
      idea("slideshow", "a", ["one", "two"]), idea("slideshow", "b", ["one", "two"]),
    )).toEqual(["slideshow"]);
  });
  it("survives anything that isn't a list of ideas", () => { for (const x of [null, {}, { ideas: "x" }, { ideas: [null, 4] }]) expect(readIdeas(x, brief, "")).toEqual([]); });
});

describe("marketing an agent", () => {
  const nothing = { tenant: "t", brand: { name: "Populr", voice: ["tone: direct"] }, audience: "seed-stage founders", market: { headline: "h", trends: ["ai cmo (80% confidence)"], competitors: ["Okara: daily"], opportunities: ["own the term → publish"], keywords: ["ai cmo"] }, memory: ["trend/ai cmo: rising"], learned: { patterns: ["hook: question performs 80%"], insights: [] }, platforms: [{ platform: "x", maxText: 280, maxAssets: 4, requiresAsset: false, allowsVideo: true }], previousCampaigns: [], references: [], missing: [] } as never;
  it("asks for its screen and one task, and renames the formats that don't fit", () => {
    const p = buildPrompt({ ...brief, kind: "agent", format: "product_demo" }, 1, nothing);
    expect(p).toContain("THIS IS AN AI AGENT");
    // It once invented a filter button and an export for an agent it knew nothing about.
    expect(p).toContain("only if the page or their own words name it");
    expect(buildPrompt({ ...brief, format: "product_demo" }, 1, nothing)).not.toContain("AI AGENT");
    expect(metaFor("product_demo", "agent").label).not.toBe(FORMAT_META.product_demo.label);
    for (const f of UGC_FORMATS) expect(metaFor(f, "agent").look, f).toBe(FORMAT_META[f].look);
  });
});

describe("the picture behind the words", () => {
  it("every free photo is there in both sizes, with the page its licence is on", () => {
    expect(new Set(STOCK.map((p) => p.id)).size).toBe(STOCK.length);
    for (const p of STOCK) {
      for (const small of [false, true]) expect(existsSync(`public${stockSrc(p.id, small)}`), p.id).toBe(true);
      expect(p.from).toMatch(/^https:\/\/(www\.rawpixel\.com|stocksnap\.io)\//);
    }
  });
  it("puts their own trade first, and never a laptop behind a bakery unasked", () => {
    const bakery = stockFor("Freshly baked brownies and bread");
    const trade = (id: string) => STOCK.find((p) => p.id === id)!.trade;
    expect(new Set(bakery.ids.slice(0, bakery.fit).map(trade))).toEqual(new Set(["food"]));
    expect(trade(stockFor("bread", "agent").ids[0])).toBe("desk");
    expect(stockFor("something else entirely").fit).toBe(STOCK.length);
    expect(bakery.ids).toHaveLength(STOCK.length);
  });

  it("finds the photos on a page and leaves its logos, icons and menus", () => {
    const html = `<header><img src="/h.jpg"></header><img src="/logo.png"><img alt="Visa payment" src="/p.jpg">
      <img srcset="/a-400.jpg 400w, /a-900.jpg 900w, /a-2000.jpg 2000w" src="/a.jpg"><img data-src="//cdn.x.com/b.jpg?w=1&amp;h=2" src="data:image/gif;base64,R0">
      <img src="javascript:alert(1)"><meta property="og:image" content="/share.jpg">`;
    expect(photoUrls(html, "https://x.com/shop/")).toEqual(["https://x.com/a-900.jpg", "https://cdn.x.com/b.jpg?w=1&h=2", "https://x.com/share.jpg"]);
  });
  it("takes a photograph, not a cut-out, a strip or a thumbnail", () => {
    const png = (w: number, h: number, colour: number) => { const b = new Uint8Array(40); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); b[24] = 8; b[25] = colour; return b; };
    expect(looksLikePhoto(png(1000, 1200, 2))).toBe("image/png");
    expect(looksLikePhoto(png(1000, 1200, 6))).toBeNull();
    expect(looksLikePhoto(png(3000, 500, 2))).toBeNull();
    expect(looksLikePhoto(png(200, 200, 2))).toBeNull();
    expect(looksLikePhoto(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
  });
});

describe("the studio keeps its promises", () => {
  const ui = readFileSync("app/studio/ugc/Ugc.tsx", "utf8"), media = readFileSync("app/studio/ugc/media.ts", "utf8");
  it("says so when the words are a template", () => { expect(ui).toContain('d.source !== "llm"'); expect(ui).toContain("plain templates"); });
  it("says so when the photo is a stock one", () => expect(ui).toContain("free stock photo"));
  it("never sends their photo or clip anywhere", () => {
    // The only request media.ts makes asks for the photos already on their public site.
    expect(media.match(/fetch\(/g)).toHaveLength(1);
    expect(media).toContain('fetch("/api/ugc/photos"');
  });
  it("leaves the shot notes out of the file", () => expect(media).toContain("guides: false"));
  it("names every format in the gallery", () => {
    for (const list of ["const ORDER", "const AGENT_ORDER"]) {
      const row = ui.slice(ui.indexOf(list), ui.indexOf("];", ui.indexOf(list)));
      for (const f of UGC_FORMATS as readonly UgcFormat[]) expect(row, `${list} ${f}`).toContain(`"${f}"`);
    }
  });
});
