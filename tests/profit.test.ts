import { describe, expect, it } from "vitest";
import { AI_ACTIONS, COSTS, leftOver, PLAN_VIDEOS, PRICE, PRO_PLAN, TRIAL_VIDEOS, UGC_PLAN } from "@/lib/billing/plans";
import { CLIP_SECONDS } from "@/lib/ugc/video";
import { OKARA } from "@/lib/compare";

// Every plan has to leave money over even when somebody uses all of it. If one of these fails,
// a price, a limit or a cost changed and we would be paying people to use Populr.

const populr = { monthly: PRICE.monthly, videos: PLAN_VIDEOS, actions: AI_ACTIONS.populr };
const plans = {
  populr,
  yearly: { ...populr, monthly: PRICE.yearly / 12 },
  pro: { ...PRO_PLAN, actions: AI_ACTIONS.pro },
  ugc: { ...UGC_PLAN, actions: AI_ACTIONS.ugc },
};

describe("a plan used to its last action and video", () => {
  for (const [name, plan] of Object.entries(plans)) {
    it(`${name} keeps at least a quarter of what it charges`, () => {
      expect(leftOver(plan) / plan.monthly).toBeGreaterThan(0.25);
    });
  }
  it("is priced on the length of clip we really make", () => {
    expect(COSTS.video).toBeGreaterThanOrEqual(CLIP_SECONDS * 0.076);
  });
});

describe("what people get without paying", () => {
  it("has no AI videos in it, because each one costs us money", () => {
    expect([TRIAL_VIDEOS, PLAN_VIDEOS]).toEqual([0, 0]);
  });
  it("one paying customer covers twelve people using the whole trial", () => {
    expect(AI_ACTIONS.trial * COSTS.aiAction * 12).toBeLessThanOrEqual(leftOver(populr));
  });
});

describe("against Okara", () => {
  it("every plan of ours is under their cheapest", () => {
    for (const p of [PRICE.monthly, PRO_PLAN.monthly, UGC_PLAN.monthly]) expect(p).toBeLessThan(OKARA.lite / 2);
  });
});
