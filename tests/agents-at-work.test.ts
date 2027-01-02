import { describe, expect, it } from "vitest";
import { SHOTS, timing } from "@/app/components/home/agent-shots";
import { beats, MADE } from "@/app/components/home/hero-wall";
import { APPS } from "@/lib/live/types";
import { WORK_AGENTS } from "@/lib/work/types";

describe("the agents at work on the home page", () => {
  it("shows every agent the product has, once, and no agent it doesn't", () => {
    // These two are in the wall at the top of the page instead.
    const onTheWall = ["instagram", "facebook"];
    expect(SHOTS.map((s) => s.id).sort()).toEqual(WORK_AGENTS.filter((a) => !onTheWall.includes(a)).sort());
  });

  it("starts each one from a line that is on the page it opened", () => {
    for (const s of SHOTS) expect(s.page.lines.some((l) => l.includes(s.page.from)), s.id).toBe(true);
  });

  it("says why whenever the check took a line out or marked one", () => {
    for (const s of SHOTS) expect(Boolean(s.note), s.id).toBe(s.bits.some((b) => b.mark));
  });

  it("never drags, and leaves time to read the finished piece", () => {
    for (const s of SHOTS) {
      const t = timing(s);
      expect(t.total, s.id).toBeLessThan(10_500);
      expect(t.total - t.done, s.id).toBeGreaterThanOrEqual(2_500);
    }
  });
});

describe("the wall at the top of the home page", () => {
  it("has the eight the headline promises, each once", () => {
    expect(MADE.map((m) => m.app).sort()).toEqual([...APPS].sort());
    expect(MADE).toHaveLength(8);
  });
  it("shows two already writing within three seconds, and all of them done in eight", () => {
    const t = MADE.map(beats);
    expect(t.filter((b) => b.write < 2_500).length).toBeGreaterThanOrEqual(2);
    for (const [i, b] of t.entries()) { expect(b.done, MADE[i].app).toBeLessThan(8_000); expect(b.write, MADE[i].app).toBeGreaterThan(b.start + 1_000); }
  });
  it("crosses a line out in one of them, because that is what the check does", () => {
    expect(MADE.filter((m) => m.cut)).toHaveLength(1);
  });
});
