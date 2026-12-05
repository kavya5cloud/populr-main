import { afterEach, describe, expect, it, vi } from "vitest";

// "Fix my site" — the dashboard's one click (POST /api/seo/autopilot/turn-on). Clicking it is
// the owner's approval, as turning Populr on from an editor is, so these pin down the rest:
// the site and the confirmed business details are saved, automatic mode and the snippet go on,
// only broken pages get fixes, and the answer carries the line to paste and what was done.

const SITE = "https://shop.example";
const BODY = `<h1>Shop A</h1><p>${"Fresh groceries delivered across Pune every morning. ".repeat(4)}</p>`;
const PAGES: Record<string, string> = {
  "/": `<html><head><title>Shop</title><meta name="description" content="Order fresh fruit, vegetables and staples from Shop A in Pune, delivered to your door every morning before nine."></head><body>${BODY}<a href="/about">About</a></body></html>`,
  "/about": `<html><head><title>About Shop A, fresh groceries delivered in Pune</title><meta name="description" content="Shop A has delivered fresh fruit, vegetables and staples to homes across Pune every morning since it opened its first store."></head><body>${BODY}</body></html>`,
};
const suggest = vi.fn(async () => ({
  ok: true as const,
  fix: { title: "Shop A — fresh groceries delivered in Pune", description: "Order fresh groceries from Shop A in Pune.", status: "suggested" as const, before: { title: "Shop", description: null }, at: 0 },
}));

async function load(workspace: string) {
  vi.resetModules();
  vi.doMock("@/lib/auth", () => ({ getSession: async () => null }));
  vi.doMock("@/lib/intel", () => ({ workspaceKey: async () => workspace }));
  vi.doMock("@/lib/net/safe-fetch", () => ({
    safeFetchText: async (url: string) => {
      const html = PAGES[new URL(url).pathname];
      return html ? { url, status: 200, text: html } : { url, status: 404, text: "" };
    },
  }));
  vi.doMock("@/lib/seo/autopilot-suggest", async (orig) => ({ ...(await orig<typeof import("@/lib/seo/autopilot-suggest")>()), suggestFix: suggest }));
  const { POST } = await import("@/app/api/seo/autopilot/turn-on/route");
  const { autopilotStore } = await import("@/lib/seo/autopilot-store");
  const { NextRequest } = await import("next/server");
  const post = (body: object) => POST(new NextRequest("https://x/api/seo/autopilot/turn-on", { method: "POST", body: JSON.stringify({ wsid: "w", ...body }), headers: { "x-forwarded-for": "10.7.7.7" } }));
  return { post, store: autopilotStore() };
}

afterEach(() => {
  for (const m of ["@/lib/auth", "@/lib/intel", "@/lib/net/safe-fetch", "@/lib/seo/autopilot-suggest"]) vi.doUnmock(m);
  suggest.mockClear();
});

describe("Fix my site", () => {
  it("sets the site up in automatic mode, fixes only the broken page, and says what it did", async () => {
    const { post, store } = await load("ws-fix-1");
    const r = await post({ site: SITE, business: { name: "Shop A", type: "Store", description: "Fresh groceries in Pune." } });
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d).toMatchObject({ configured: true, site: SITE, enabled: true, auto: true });
    expect(d.tag).toMatch(/<script src="https:\/\/[^"]+\/s\/[\w-]+\.js" async><\/script>/);
    expect(d.checked).toEqual(expect.arrayContaining([
      { path: "/", outcome: "fixed", reasons: ["title too short"] },
      { path: "/about", outcome: "fine" },
    ]));

    const saved = (await store.get("ws-fix-1"))!;
    expect(saved.business).toMatchObject({ name: "Shop A", type: "Store" });
    // The broken part only: the home page's description was already fine.
    expect(saved.pages["/"]).toMatchObject({ title: "Shop A — fresh groceries delivered in Pune", status: "approved", by: "auto" });
    expect(saved.pages["/"].description).toBeUndefined();
    expect(saved.pages["/about"]).toBeUndefined();
  });

  it("works without business details, and keeps ones saved before", async () => {
    const { post, store } = await load("ws-fix-2");
    await store.save({ workspace: "ws-fix-2", site: SITE, enabled: false, business: { type: "Store", name: "Shop A" }, faq: [], pages: {} });
    const r = await post({});
    expect(r.status).toBe(200);
    expect((await store.get("ws-fix-2"))!).toMatchObject({ auto: true, enabled: true, business: { name: "Shop A" } });
  });

  it("refuses a bad address, and a site other than the one set up", async () => {
    const { post, store } = await load("ws-fix-3");
    expect((await post({ site: "not a site" })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    await store.save({ workspace: "ws-fix-3", site: "https://other.example", enabled: false, business: null, faq: [], pages: {} });
    const r = await post({ site: SITE });
    expect(r.status).toBe(409);
    expect((await r.json()).detail).toContain("other.example");
    expect(suggest).not.toHaveBeenCalled();
  });
});
