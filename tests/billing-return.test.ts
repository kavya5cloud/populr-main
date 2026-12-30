import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { safeNext } from "@/lib/auth-next";

// Clicking Subscribe either reaches Polar or says why not. In December 2026 Polar started
// refusing our key, and the click ended on a Settings page that said nothing about it.

const st = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  polar: "ok" as "ok" | "refused" | "down",
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
const polar = () => async () => {
  if (st.polar === "down") throw new Error("network");
  if (st.polar === "refused") return Response.json({ error: "invalid_token" }, { status: 401 });
  return new Response(null, { status: 302, headers: { location: "https://polar.test/pay" } });
};
vi.mock("@polar-sh/nextjs", () => ({ Checkout: polar, CustomerPortal: polar }));

const { GET: checkout } = await import("@/app/api/billing/checkout/route");
const { GET: portal } = await import("@/app/api/billing/portal/route");
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const land = async (go: typeof checkout, path: string) => new URL((await go(new NextRequest(`https://x.test${path}`))).headers.get("location")!);

let n = 0;
beforeEach(() => {
  st.session = { userId: `u${n++}`, email: "a@b.c" }; st.polar = "ok";
  for (const [k, v] of Object.entries({ POLAR_ACCESS_TOKEN: "t", POLAR_PRODUCT_ID: "main", POLAR_PRODUCT_ID_YEARLY: "year", POLAR_PRODUCT_ID_UGC: "ugc", ARK_API_KEY: "k" })) vi.stubEnv(k, v);
  vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("Subscribe", () => {
  it("goes to Polar when signed in", async () => {
    expect((await land(checkout, "/api/billing/checkout")).href).toBe("https://polar.test/pay");
  });

  it.each([["", ""], ["?plan=yearly", "?plan=yearly"], ["?plan=ugc", "?plan=ugc"], ["?plan=nonsense&customerExternalId=other", ""]])(
    "signed out with %j, logs in and carries on with the same plan", async (asked, kept) => {
      st.session = null;
      const to = await land(checkout, `/api/billing/checkout${asked}`);
      expect(to.pathname).toBe("/app"); expect(to.searchParams.has("signin")).toBe(true);
      expect(to.searchParams.get("next")).toBe(`/api/billing/checkout${kept}`);
      // The dashboard passes `next` through this before following it.
      expect(safeNext(to.searchParams.get("next"))).toBe(`/api/billing/checkout${kept}`);
    });
});

describe("when Polar won't open", () => {
  it.each(["refused", "down"] as const)("(%s) the person lands where the reason is on screen", async (how) => {
    st.polar = how;
    for (const [go, path, reason] of [[checkout, "/api/billing/checkout", "checkout_failed"], [portal, "/api/billing/portal", "portal_unavailable"]] as const) {
      const to = await land(go, path);
      expect(to.pathname).toBe("/account"); expect(to.searchParams.get("billing")).toBe(reason);
    }
  });

  it("because the account page always shows the plan panel, not behind a tab", () => {
    expect(read("app/account/page.tsx")).toMatch(/<div className="acct-label">Plan<\/div>\s*<Billing \/>/);
  });
});

describe("a price nobody can pay", () => {
  it("isn't advertised: yearly shows only once there is a yearly product", async () => {
    const { yearlyOffered } = await import("@/lib/billing/config");
    expect(yearlyOffered()).toBe(true);
    vi.stubEnv("POLAR_PRODUCT_ID_YEARLY", ""); expect(yearlyOffered()).toBe(false);
    expect(read("app/page.tsx")).toMatch(/\{yearly \? `or \$\$\{PRICE\.yearly\} a year/);
    expect(read("app/components/JsonLd.tsx")).toMatch(/yearlyOffered\(\) \? \[\{\s*"@type": "Offer",\s*name: "Yearly"/);
    expect(read("app/terms/page.tsx")).toContain('{yearlyOffered() ? ` or $${PRICE.yearly}/year` : ""}');
  });
});
