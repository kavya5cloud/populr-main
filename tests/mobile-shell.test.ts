import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Three mobile faults reported from a phone, each of which typechecks and builds cleanly and
// can only be caught by looking at what the rules actually say. Asserted against the source
// because there is no DOM here — crude, and it still fails if someone removes the fix.

const css = readFileSync("app/globals.css", "utf8");
const skeleton = readFileSync("app/app/_components/DashboardSkeleton.tsx", "utf8");
const page = readFileSync("app/app/page.tsx", "utf8");

describe("a phone shows one part of the dashboard at a time", () => {
  const dash = readFileSync("app/app/dash.css", "utf8");
  it("every tab in the bar at the bottom has a view that opens for it", () => {
    // The columns used to be hidden by one class and shown by another, and the loading screen
    // forgot the second: four hidden columns under a progress log, which looked broken.
    for (const view of ["agents", "analytics", "company"]) {
      expect(page).toContain(`id="view-${view}"`);
      expect(dash).toContain(`[data-tab=${view}] .dv-${view}`);
    }
    // The chat is a page of its own, and the bar goes there.
    expect(page).toContain("<Link href={CHAT}>");
  });
  it("the loading screen opens on the same view the dashboard does", () => {
    expect(skeleton).toContain('data-tab="agents"');
    expect(page).toMatch(/useState<"company" \| "analytics" \| "agents">\("agents"\)/);
  });
});

describe("sideways rails do not draw a scrollbar across the screen", () => {
  it("hides the track on both scrolling navs", () => {
    for (const rail of [".settings .set-rail::-webkit-scrollbar", ".st-nav::-webkit-scrollbar"]) {
      expect(css, rail).toContain(rail);
    }
    // Hiding it alone would remove the only hint that there is more; the fade replaces it.
    expect(css).toMatch(/\.settings \.set-rail \{[\s\S]*?mask-image/);
  });
});

describe("a returning visitor is not shown the new-visitor screen first", () => {
  it("decides the branch from local state before awaiting the network", () => {
    // loadState() fetches /api/state; awaiting it meant every mount rendered the onboarding
    // screen until the network answered. loadLocal() is synchronous and holds the same thing.
    expect(page).toContain("const local = loadLocal();");
    expect(page).toContain("setHydrating(false);");
    // And nothing is rendered until that is known.
    expect(page).toMatch(/if \(hydrating\) return/);
  });

  it("still reconciles with the cloud copy afterwards", () => {
    expect(page).toContain("const { saved, cloud } = await loadState();");
  });
});
