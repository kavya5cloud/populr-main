import { describe, expect, it } from "vitest";
import { AI_ACTIONS, COSTS, leftOver, withOwnKey, PLAN_VIDEOS, PRICE, PRO_PLAN, TRIAL_VIDEOS, UGC_PLAN, VIDEO_PACK } from "@/lib/billing/plans";
import { CLIP_SECONDS } from "@/lib/ugc/video";
import { OTHER } from "@/lib/compare";

// Every plan has to leave money over even when somebody uses all of it. If one of these fails,
// a price, a limit or a cost changed and we would be paying people to use Populr.

const populr = { monthly: PRICE.monthly, videos: PLAN_VIDEOS, actions: AI_ACTIONS.populr };
const plans = {
  populr,
  yearly: { ...populr, monthly: PRICE.yearly / 12 },
  pro: { ...PRO_PLAN, actions: AI_ACTIONS.pro },
  ugc: { ...UGC_PLAN, actions: AI_ACTIONS.ugc },
  pack: { monthly: VIDEO_PACK.price, videos: VIDEO_PACK.videos, actions: AI_ACTIONS.pack },
};

describe("a plan used to its last action and video", () => {
  for (const [name, plan] of Object.entries(plans)) {
    it(`${name} keeps at least a quarter of what it charges`, () => {
      expect(leftOver(plan) / plan.monthly).toBeGreaterThan(0.25);
    });
  }
  // Counted as if their key never answered once and we paid for all of it, which is the worst case.
  for (const name of ["populr", "yearly", "pro"] as const) {
    it(`${name} does too at the price for people with their own AI key`, () => {
      const plan = { ...plans[name], monthly: withOwnKey(plans[name].monthly) };
      expect(leftOver(plan) / plan.monthly).toBeGreaterThan(0.25);
    });
  }
  it("is priced on the length of clip we really make", () => {
    expect(COSTS.video).toBeGreaterThanOrEqual(CLIP_SECONDS * 0.076);
  });
});

it("a video costs less on the plan than in the pack, so staying is the better deal", () => {
  expect(UGC_PLAN.monthly / UGC_PLAN.videos).toBeLessThan(VIDEO_PACK.price / VIDEO_PACK.videos);
});

describe("what people get without paying", () => {
  it("has no AI videos in it, because each one costs us money", () => {
    expect([TRIAL_VIDEOS, PLAN_VIDEOS]).toEqual([0, 0]);
  });
  it("one paying customer covers twelve people using the whole trial", () => {
    expect(AI_ACTIONS.trial * COSTS.aiAction * 12).toBeLessThanOrEqual(leftOver(populr));
  });
});

describe("against the others", () => {
  it("every plan of ours is under their cheapest", () => {
    for (const p of [PRICE.monthly, PRO_PLAN.monthly, UGC_PLAN.monthly]) expect(p).toBeLessThan(OTHER.lite / 2);
  });
});
