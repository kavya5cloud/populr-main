import { afterEach, describe, expect, it, vi } from "vitest";

// The Launch page drew the customer's plan and its APIs answered with ours, so the first
// response renamed the page "Launch Populr, the AI CMO". These hold the two together.

const profiles: Record<string, unknown> = {};
let connected = true;
vi.mock("@/lib/db", () => ({ db: () => (connected ? async () => [] : null) }));
vi.mock("@/lib/services/cmo-context", () => ({ loadCanonicalProfile: async (_: unknown, key: string) => profiles[key] ?? null }));

import { createLaunch } from "@/lib/launch/engine";
import { DEFAULT_LAUNCH, launchInputFor, planFor, resolvePlan } from "@/lib/launch/shared";
import { LAUNCH_TEMPLATE_IDS } from "@/lib/launch/templates";
import { nameOf, roleOf, rowsOf, tabFor, weekTitle } from "@/app/studio/launch/words";

afterEach(() => { for (const k of Object.keys(profiles)) delete profiles[k]; connected = true; });

describe("whose plan the page and its buttons use", () => {
  it("is the customer's own, and the same one for both", async () => {
    profiles["user:1"] = { name: "Acme", oneLiner: "invoices for freelancers" };
    const page = await planFor("user:1");
    expect(page.isExample).toBe(false);
    expect(page.plan.mission).toBe("Grow Acme");
    expect((await resolvePlan("user:1", page.plan.launchId)).launchId).toBe(page.plan.launchId);
    // The daily brief and the agents ask without naming a launch.
    expect((await resolvePlan("user:1", null)).launchId).toBe(page.plan.launchId);
    expect(JSON.stringify(page.plan)).not.toContain(DEFAULT_LAUNCH.business.name);
  });

  it("never gives one business another's", async () => {
    profiles["user:1"] = { name: "Acme" }; profiles["anon:2"] = { name: "Birch" };
    expect((await resolvePlan("user:1")).mission).toBe("Grow Acme");
    expect((await resolvePlan("anon:2")).mission).toBe("Grow Birch");
  });

  it("is the example, and says so, when we don't know the business", async () => {
    expect((await planFor("user:3")).isExample).toBe(true);
    expect((await planFor(null)).isExample).toBe(true);
    connected = false;
    expect((await planFor("user:1")).isExample).toBe(true);
  });
});

describe("how the plan reads", () => {
  const plan = createLaunch(launchInputFor({ name: "Rao's Bakery" })!);

  it("lists a thing you make once only once, and a tick on it settles every copy", () => {
    const rows = rowsOf(plan, 0), video = rows.filter((r) => r.item.kind === "hero_video");
    expect(video).toHaveLength(1);
    expect(video[0].keys.length).toBeGreaterThan(1);
  });

  it("drops nothing", () => {
    for (const [n, w] of plan.weeks.entries()) expect(rowsOf(plan, n).flatMap((r) => r.keys).sort()).toEqual(w.items.map((i) => i.assetKey).sort());
  });

  it("names every item in every kind of plan in ordinary words", () => {
    for (const launchType of LAUNCH_TEMPLATE_IDS) {
      const p = createLaunch({ ...DEFAULT_LAUNCH, launchType });
      for (const [n, w] of p.weeks.entries()) {
        expect(weekTitle(p, n)).toBeTruthy();
        for (const i of w.items) expect(nameOf(i), `${launchType}: ${i.kind}`).not.toMatch(/UGC|Hero|undefined|_/);
      }
    }
  });

  it("says what a piece is for without repeating the business's name", () => {
    for (const c of plan.campaigns) expect(roleOf(c)).not.toContain("Rao");
    expect(roleOf({ title: "No dash here" })).toBe("No dash here");
  });

  it("still opens the right place from links to the old sections", () => {
    expect(["#goals", "#mission", "#automation", "#team"].map(tabFor)).toEqual(["goals", "goals", "goals", "goals"]);
    expect(["", "#campaigns", "#execution", "#anything"].map(tabFor)).toEqual(["plan", "plan", "plan", "plan"]);
  });
});

describe("a campaign's name is never posted as if it were a post", () => {
  it("not by the publishing agent, even with an account connected", async () => {
    const { publishingAgent } = await import("@/lib/agents/agents");
    const { socialEngine } = await import("@/lib/social/shared");
    const schedule = vi.spyOn(socialEngine(), "schedule");
    const out = await publishingAgent.run({ tenant: "user:1", connectedPlatforms: [{ platform: "linkedin", status: "connected" }], campaign: { title: "Acme — Community" }, brand: { oneLiner: "invoices" }, now: 0 } as never, "publishing");
    expect(out.ok).toBe(false);
    expect(schedule).not.toHaveBeenCalled();
  });

  it("not by an automation that draws on the plan", async () => {
    const { resolveContent } = await import("@/lib/automation/sources");
    profiles["user:1"] = { name: "Acme" };
    const got = await resolveContent({ tenant: "user:1", source: "campaigns", platform: "linkedin" } as never, { generate: async () => null } as never).catch(() => null);
    expect(got?.text ?? "").not.toMatch(/Acme — /);
  });
});
