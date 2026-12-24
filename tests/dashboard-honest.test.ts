import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

// The dashboard once showed a bakery 1,850,000 impressions that a model had made up, a count of
// 39 articles nobody had written, and a terminal typing out work that wasn't happening. Each
// was labelled, or small, or temporary. None of them comes back.

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync("app/app/page.tsx", "utf8")), today = strip(readFileSync("app/app/_components/Today.tsx", "utf8"));

describe("the dashboard shows what was measured, or says it wasn't", () => {
  it("has no estimated traffic and no sample chart", () => {
    expect(page).not.toMatch(/estTraffic|estimated|buildEstData|sample/i);
    expect(existsSync("app/app/_lib/chart-data.ts")).toBe(false);
    // The chart only ever draws Search Console.
    expect(page.match(/<Chart /g)).toHaveLength(1);
    expect(page).toMatch(/<Chart labels=\{gscData\.series\.labels\}/);
  });
  it("has no terminal pretending to work, and no invented counts", () => {
    expect(page).not.toMatch(/termstrip|buildTermLines|Highest expected impact/);
    expect(readFileSync("app/app/_lib/catalog.tsx", "utf8")).not.toMatch(/\(39\)|tag: "new"/);
  });
  it("when the AI is busy it says so, and fills the gap with nothing", () => {
    expect(today).toMatch(/board\.ideasMissing/);
    expect(existsSync("lib/agent-feed.ts")).toBe(false);
  });
  it("every suggestion shows the line it came from", () => {
    expect(today).toMatch(/job\.quote\.text/);
    expect(today).toMatch(/href=\{job\.quote\.url\}/);
  });
  it("a finished draft says what to check before it's used", () => {
    const back = readFileSync("app/app/_components/ReadBack.tsx", "utf8");
    expect(page).toMatch(/<ReadBack work=\{doc\.checked\}/);
    for (const said of ["Check before you use it.", "Not checked yet.", "We took out"]) expect(back).toContain(said);
  });
});
