import { describe, expect, it } from "vitest";
import { SHOTS, timing } from "@/app/components/home/agent-shots";
import { WORK_AGENTS } from "@/lib/work/types";

describe("the agents at work on the home page", () => {
  it("shows every agent the product has, once, and no agent it doesn't", () => {
    // These two are only on the wall (/app/live), which the home page doesn't show yet.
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
