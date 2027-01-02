import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { holdLogin } from "@/lib/social/page-choice";

// Somebody with several Facebook Pages picks one. Their login waits ten minutes in a locked
// cookie, and it opens only for them.

const st = vi.hoisted(() => ({ session: { userId: "u1" } as { userId: string } | null, denied: null as unknown, asked: [] as string[], connected: [] as unknown[] }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/billing/gate", async (load) => ({ ...(await load<typeof import("@/lib/billing/gate")>()), requirePlan: async () => st.denied }));
vi.mock("@/lib/social/meta", () => ({ pagesFor: async (t: string) => { st.asked.push(t); return [{ id: "1", name: "Latewren" }, { id: "2", name: "Paper Kite" }]; }, asPage: async (_t: string, id: string) => (id === "2" ? { accessToken: "page-token", externalId: "2", handle: "Paper Kite" } : null) }));
vi.mock("@/lib/social/shared", () => ({ socialEngine: () => ({ connectAccountWithToken: async (...a: unknown[]) => { st.connected.push(a); return { handle: "Paper Kite" }; } }) }));
const route = await import("@/app/api/social/pages/route");

const cookie = (who = "u1", now = Date.now()) => holdLogin(NextResponse.json({}), who, "their-login", now).headers.get("set-cookie")!.split(";")[0];
const req = (c: string, body?: unknown) => new NextRequest("https://x.test/api/social/pages", { headers: { cookie: c }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
beforeEach(() => Object.assign(st, { session: { userId: "u1" }, denied: null, asked: [], connected: [] }));

it("shows their Pages and connects the one they choose", async () => {
  const c = cookie();
  expect(c).not.toContain("their-login");
  const text = await (await route.GET(req(c))).text();
  expect(JSON.parse(text).pages).toHaveLength(2); expect(text).not.toContain("their-login");
  const r = await route.POST(req(c, { id: "2" }));
  expect(await r.json()).toEqual({ ok: true, handle: "Paper Kite" }); expect(st.connected).toEqual([["user:u1", "facebook_pages", expect.objectContaining({ externalId: "2" })]]);
  expect(r.headers.get("set-cookie")).toContain("Max-Age=0");
});
it("won't open for somebody else, or after ten minutes, or for a Page that isn't theirs", async () => {
  expect((await route.GET(req(cookie("u2")))).status).toBe(410);
  expect((await route.GET(req(cookie("u1", Date.now() - 601_000)))).status).toBe(410);
  expect((await route.GET(req("populr_fb_pages=abc"))).status).toBe(410);
  expect((await route.POST(req(cookie(), { id: "9" }))).status).toBe(404);
  st.session = null; expect((await route.GET(req(cookie()))).status).toBe(401);
  expect(st.connected).toEqual([]);
});
