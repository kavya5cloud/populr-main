import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The post box opened with "Big news for founders — Populr is live." in it, one click from a
// customer's followers. It opens empty now, and empty can't be sent from the page, the API or
// the queue.

vi.mock("@/lib/auth", () => ({ getSession: async () => null }));
vi.mock("@/lib/billing/gate", () => ({ requirePlan: async () => null }));
import Page from "@/app/studio/social/page";
import { POST as publish } from "@/app/api/social/publish/route";
import { POST as schedule } from "@/app/api/social/schedule/route";
import { createAdapterRegistry } from "@/lib/social/registry";
import { socialEngine } from "@/lib/social/shared";

const engine = socialEngine();
const publishNow = vi.spyOn(engine, "publishNow").mockResolvedValue({ state: "published" } as never);
const scheduled = vi.spyOn(engine, "schedule").mockResolvedValue({ state: "scheduled" } as never);
let n = 0;
const send = (route: typeof publish, content: object, extra: object = {}) => route(new NextRequest("http://localhost/api/social", {
  method: "POST", headers: { "x-forwarded-for": `10.2.0.${n++}` },
  body: JSON.stringify({ wsid: "55555555-5555-4555-8555-555555555555", accountId: "a", platform: "x", at: "2030-01-01T09:00", timezone: "UTC", content, ...extra }),
}));
beforeEach(() => { publishNow.mockClear(); scheduled.mockClear(); });

describe("the post box", () => {
  const html = renderToStaticMarkup(createElement(Page));
  it("opens empty, with a hint that can't be posted", () => {
    expect(html).toMatch(/<textarea[^>]*placeholder="Write your post here[^"]*"[^>]*><\/textarea>/);
    expect(html).not.toMatch(/Populr is live|Big news/);
  });
  it("keeps every button that sends or saves it switched off", () => {
    for (const label of ["Publish now", "Schedule", "Save draft"]) expect(html, label).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`));
  });
});

describe("an empty post", () => {
  it.each([["publish", publish], ["schedule", schedule]] as const)("is refused by %s", async (_, route) => {
    for (const content of [{ text: "" }, { text: " \n\t " }, {}]) {
      const r = await send(route, content);
      expect(r.status).toBe(422);
      expect((await r.json()).error).toBe("empty_post");
    }
    expect(publishNow).not.toHaveBeenCalled(); expect(scheduled).not.toHaveBeenCalled();
  });
  it("is not the same as a picture with no words", async () => {
    expect((await send(publish, { text: "" }, { assets: [{ kind: "image", uri: "https://x.example/a.png" }] })).status).toBe(200);
    expect((await send(schedule, { text: "We fixed the export today." })).status).toBe(200);
    expect(publishNow).toHaveBeenCalledTimes(1); expect(scheduled).toHaveBeenCalledTimes(1);
  });
  it("is refused at the last step too, however it got there", async () => {
    const r = await createAdapterRegistry().get("linkedin")!.publish({ tenant: "t", accountId: "a", platform: "linkedin", content: { text: "  ", assetIds: [] }, assets: [] }, { accessToken: "test" } as never);
    expect(r).toMatchObject({ ok: false, error: "nothing to post" });
  });
});
