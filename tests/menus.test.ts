import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The same few places have to be reachable from every menu: videos, creators, billing, and the
// way in. Each was missing from at least one of them.
const read = (p: string) => readFileSync(p, "utf8");
const home = read("app/components/home/Site.tsx") + read("app/components/home/HomeNav.tsx");
const studio = read("app/studio/StudioNav.tsx");
const dash = read("app/app/page.tsx");

describe("menus", () => {
  it.each([["home", home, "/creators"], ["studio", studio, "/studio/creators"], ["dashboard", dash, "/studio/creators"]])("%s links to UGC, creators and billing", (_n, src, creators) => {
    for (const href of ["/studio/ugc", creators, "/account"]) expect(src).toContain(`"${href}"`);
  });
  it("keep what a new customer came for in view, and the rest one press away", () => {
    const more = studio.slice(studio.indexOf("const MORE"), studio.indexOf("const GROUPS"));
    for (const href of ["/tomorrow", "/studio/launch", "/studio/intelligence", "/app/team", "/studio/preferences"]) expect(more).toContain(`href: "${href}"`);
    for (const href of ["/studio/ugc", "/studio/creators", "/studio/social", "/studio/outreach", "/account"]) expect(more).not.toContain(`href: "${href}"`);
  });
  it("offer logging in and signing up", () => {
    for (const src of [home, studio]) { expect(src).toContain("/app?signin=1"); expect(src).toContain("/app?signup=1"); }
    expect(dash).toContain('openAuth("login")'); expect(dash).toContain('openAuth("signup")');
  });
  it("leave the translated pages alone, whose account screens are in English", () => expect(read("app/[locale]/page.tsx")).not.toMatch(/<HomeNav[^>]*account/));
});

describe("links that ask for an account", () => {
  it("are answered by the dashboard, which used to ignore them", () => {
    expect(dash).toContain('q.has("signin")'); expect(dash).toContain('q.has("signup")');
    // `next` comes from the address, so it goes through the check that keeps it on this site.
    expect(dash).toContain('safeNext(q.get("next"))');
  });
  it("bring someone back to billing after the billing buttons send them to log in", () => {
    // Subscribe goes further than that, on to Polar: see tests/billing-return.test.ts.
    expect(read("app/api/billing/portal/route.ts")).toContain("/app?signin=1&next=/account");
  });
});

describe("the UGC price on the home page", () => {
  const page = read("app/page.tsx");
  // Dodo Payments refuses a shop that sells what isn't ready, and so would a customer.
  it("shows only once it can be bought, like Pro and the video pack", () => {
    expect(page).toMatch(/\{ugcPlan && \(\s*<Price name="UGC only"/); expect(page).toContain('href="/api/billing/checkout?plan=ugc"');
    expect(page).toMatch(/\{pro && \(\s*<Price name="Pro"/); expect(page).toMatch(/\{pack && \(\s*<div className="hm-pack">/);
    for (const p of ["app/page.tsx", "app/components/Billing.tsx"]) expect(read(p)).not.toMatch(/(opening|coming) soon/i);
  });
  it("isn't given to search engines as an offer until then", () => expect(read("app/components/JsonLd.tsx")).toContain("ugcPlanOffered() ? [{"));
});
