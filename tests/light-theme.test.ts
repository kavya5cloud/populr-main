import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// One palette, declared once.
//
// There used to be a dark set at :root and five light scopes that each redefined it, and the
// failure was always the same: a colour picked against one theme rendered invisibly on the
// other and nothing errored. Now every page reads the same tokens, so what has to hold is
// that nobody starts a second set, and that every ink clears AA on every surface it can meet.

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const css = read("../app/globals.css");
const root = /:root\s*\{[\s\S]*?\}/.exec(css)?.[0] ?? "";
const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{3,6})\\s*[;}]`, "i").exec(root)?.[1] ?? "";

const lum = (hex: string) => {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const ratio = (a: string, b: string) =>
  (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const SURFACES = ["--bg", "--panel", "--panel2"];
const INKS = ["--fg", "--dim", "--faint", "--acc-ink", "--acc-text", "--green-ink", "--amberr", "--redd"];

describe("one palette for the whole product", () => {
  it("declares each colour token once, at :root", () => {
    // Token by token, because a scope that redefines even one is a second theme starting.
    for (const name of [...SURFACES, ...INKS, "--acc", "--line"]) {
      const all = css.match(new RegExp(`(?<![\\w-])${name}:`, "g")) ?? [];
      expect(all, `${name} is declared ${all.length} times`).toHaveLength(1);
      expect(root, `${name} is not at :root`).toMatch(new RegExp(`(?<![\\w-])${name}:`));
    }
  });

  it("every ink clears AA on every surface", () => {
    // Black on white is the easy case. The raised control is the one that decides a muted grey.
    for (const ink of INKS) for (const surface of SURFACES) {
      expect(token(ink), `${ink} must be a literal`).toBeTruthy();
      expect(ratio(token(ink), token(surface)), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the video studio's dark room sets the whole palette again, and every ink clears AA there too", () => {
    const dark = /\.studio-dark\{[\s\S]*?\}/.exec(read("../app/studio/dark.css"))?.[0] ?? "";
    const at = (name: string) => new RegExp(`${name}:(#[0-9a-f]{6})`, "i").exec(dark)?.[1] ?? "";
    for (const ink of INKS) for (const surface of SURFACES) {
      expect(at(ink) && at(surface), `${ink} or ${surface} is missing`).toBeTruthy();
      expect(ratio(at(ink), at(surface)), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    // And it stays in that room.
    const shell = read("../app/studio/StudioShell.tsx");
    expect(shell).toContain('path.startsWith("/studio/ugc")');
    expect(css).not.toContain("studio-dark");
  });

  it("white clears AA on the two fills it is set on", () => {
    for (const fill of ["--fg", "--acc"]) expect(ratio("#ffffff", token(fill)), fill).toBeGreaterThanOrEqual(4.5);
  });

  it("the console stays dark, and its own colours are readable on it", () => {
    // It is the one place in the product that is literally a terminal.
    const strip = /\.appui \.termstrip\{background:(#[0-9a-f]{6})/i.exec(css)?.[1] ?? "";
    expect(strip).toBeTruthy();
    for (const ink of ["#c9d1c8", "#8fd0ab"]) {
      expect(css).toContain(ink);
      expect(ratio(ink, strip), `${ink} on ${strip}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the old lime and lavender are gone from the page styles and the app", () => {
    // Lime on white measures about 1.14:1: not dim, gone.
    for (const file of ["../app/globals.css", "../app/app/page.tsx", "../app/app/_lib/catalog.tsx",
      "../app/app/_components/Chart.tsx", "../app/tools/tools.css", "../app/research/research.css"]) {
      expect(read(file), file).not.toMatch(/#d5ff72|#cda6f2|213,\s*255,\s*114|205,\s*166,\s*242/i);
    }
  });

  it("text never takes the raw accent or the raw green", () => {
    // They are fills. Text goes through --acc-text and --green-ink, so either can move alone.
    const raw = css.match(/(?<![-a-zA-Z])color:\s*var\(--(acc|green)\)/gi) ?? [];
    expect(raw, `${raw.length} rule(s) colour text with a fill`).toHaveLength(0);
  });
});

describe("the shell decides which routes are studio pages", () => {
  it("covers the whole studio rather than a hand-kept list", () => {
    const src = readFileSync(new URL("../app/studio/StudioShell.tsx", import.meta.url), "utf8");
    expect(src).toContain('path.startsWith("/studio/")');
    // A list of literal routes is what went stale last time a page was added.
    expect(src).not.toMatch(/LIGHT_ROUTES/);
  });
});

describe("the frosted surfaces are actually frosted", () => {
  it("declares backdrop-filter unprefixed only", () => {
    // The minifier treats `backdrop-filter` and `-webkit-backdrop-filter` as duplicates and
    // keeps the last one declared. With the prefixed form written second it kept that and
    // dropped the standard property — and Chrome ignores -webkit-backdrop-filter, so every
    // frosted surface silently became a flat translucent panel. The landing nav was the
    // visible one: page content scrolled straight through it, slicing headings in half.
    //
    // Modern Chrome and Safari both support the unprefixed property, so the prefix buys
    // nothing and costs the declaration it was meant to support.
    expect(css).not.toContain("-webkit-backdrop-filter");
    expect(css).toMatch(/[^-]backdrop-filter:\s*blur\(/);
  });
});

describe("the signed-in pages outside /app belong to the app", () => {
  // /app/assistant and /worked are reached from the dashboard topbar but sit outside the
  // /app shell, so nothing gave them `.appui` and they rendered black between two white
  // pages. The class carries the layout and controls those pages share with the dashboard.
  for (const page of ["../app/app/assistant/Assistant.tsx", "../app/worked/page.tsx"]) {
    it(`${page.split("/").slice(-2).join("/")} opts into the app shell`, () => {
      const src = readFileSync(new URL(page, import.meta.url), "utf8");
      expect(src).toMatch(/className="appui"/);
    });
  }

  it("the early-access banner stays off the signed-in surfaces", () => {
    // It is a marketing bar. Showing it to someone already inside their own account reads
    // as an ad; /app was already excluded and these two were missed for the same reason
    // they missed `.appui` — they do not live under /app.
    const src = readFileSync(new URL("../app/components/EarlyAccessBanner.tsx", import.meta.url), "utf8");
    for (const route of ["/app", "/worked", "/account"]) {
      expect(src, `${route} still shows the banner`).toContain(`startsWith("${route}")`);
    }
  });
});
