import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { classify, landingKey, parseTouch, serializeTouch, UNKNOWN } from "@/lib/growth/attribution";
import { InMemoryGrowthStore, NeonGrowthStore, recordGrowth, summarizeGrowth } from "@/lib/growth/store";
import type { Sql } from "@/lib/db";

// Where signups come from: the channel a first visit came through, counted per day. Never
// anything about the person — these tests hold it to that, and to the cookie being a value
// anyone can forge.

afterEach(() => { vi.resetModules(); vi.doUnmock("@/lib/admin"); });

const visit = (o: { referrer?: string; utmSource?: string; utmCampaign?: string; landing?: string }) =>
  classify({ landing: "/", ownHost: "www.trypopulr.in", ...o });

describe("naming the channel of a first visit", () => {
  it("a link's own tag wins, so each post can say which post it is", () => {
    expect(visit({ utmSource: "LinkedIn", utmCampaign: "AI crawlers: Amazon!", referrer: "https://www.google.com/" }))
      .toEqual({ source: "linkedin", campaign: "ai-crawlers-amazon", landing: "/" });
  });

  it("names the channels that matter from the referrer", () => {
    const from = (r: string) => visit({ referrer: r })!.source;
    expect(from("https://www.linkedin.com/feed/")).toBe("linkedin");
    expect(from("https://lnkd.in/abc")).toBe("linkedin");
    expect(from("https://t.co/xyz")).toBe("x");
    expect(from("https://x.com/someone")).toBe("x");
    expect(from("https://gemini.google.com/app")).toBe("gemini");
    expect(from("https://www.google.co.in/")).toBe("google");
    expect(from("https://chatgpt.com/")).toBe("chatgpt");
    expect(from("https://marketplace.visualstudio.com/items?itemName=Populr.populr-seo")).toBe("vscode-marketplace");
    expect(from("https://news.ycombinator.com/item?id=1")).toBe("hackernews");
  });

  it("keeps an unknown referrer's domain only, and calls no referrer direct", () => {
    expect(visit({ referrer: "https://blog.someone.in/post/about-us?x=1" })!.source).toBe("ref:blog.someone.in");
    expect(visit({})!.source).toBe("direct");
    expect(visit({ referrer: "not a url" })!.source).toBe("direct");
  });

  it("a click within the site isn't a first visit", () => {
    expect(visit({ referrer: "https://trypopulr.in/tools" })).toBeNull();
    expect(visit({ referrer: "https://www.trypopulr.in/check" })).toBeNull();
  });

  it("records the kind of page landed on, not the page", () => {
    expect(landingKey("/")).toBe("/");
    expect(landingKey("/check/kiranaexpress.in")).toBe("/check/*");
    expect(landingKey("/tools/serp-preview")).toBe("/tools/serp-preview");
    expect(landingKey("/research/ai-crawlers-india?x=1")).toBe("/research/ai-crawlers-india");
    expect(landingKey("/join/ABC123")).toBe("/join/*");
  });
});

describe("the cookie, as the server reads it", () => {
  it("round-trips", () => {
    const t = { source: "linkedin", campaign: "post-1", landing: "/check" };
    expect(parseTouch(serializeTouch(t))).toEqual(t);
    expect(parseTouch(serializeTouch({ source: "ref:blog.someone.in", campaign: "", landing: "/check/*" }))).toEqual({ source: "ref:blog.someone.in", campaign: "", landing: "/check/*" });
  });

  it("counts anything malformed as unknown rather than storing it", () => {
    for (const raw of [undefined, "", "linkedin", "linkedin|a|/b|c", "LinkedIn|a|/b", "x|a b|/b", "x|a|no-slash", "x|%E0%A4%A|/", "x|a|/" + "a".repeat(200), "<script>|a|/"]) {
      expect(parseTouch(raw)).toEqual(UNKNOWN);
    }
  });
});

describe("counting", () => {
  it("adds one to the channel's count for the day, and keeps nothing else", async () => {
    const s = new InMemoryGrowthStore();
    const at = Date.UTC(2026, 10, 11, 9);
    await recordGrowth("check", serializeTouch({ source: "linkedin", campaign: "p1", landing: "/check" }), at, s);
    await recordGrowth("check", serializeTouch({ source: "linkedin", campaign: "p1", landing: "/check" }), at, s);
    await recordGrowth("signup", serializeTouch({ source: "linkedin", campaign: "p1", landing: "/check" }), at, s);
    await recordGrowth("signup", undefined, at, s);
    const rows = await s.rows("2026-11-01");
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(["campaign", "count", "day", "event", "landing", "source"]);

    const sum = summarizeGrowth(rows);
    expect(sum.bySource).toEqual([{ source: "linkedin", visits: 0, checks: 2, drafts: 0, signups: 1 }, { source: "unknown", visits: 0, checks: 0, drafts: 0, signups: 1 }]);
    expect(sum.byCampaign).toEqual([{ source: "linkedin", campaign: "p1", visits: 0, checks: 2, drafts: 0, signups: 1 }]);
  });

  it("shows where people stop, from arriving to signing up", async () => {
    const s = new InMemoryGrowthStore(), at = Date.UTC(2026, 11, 26, 9), from = (source: string) => serializeTouch({ source, campaign: "", landing: "/" });
    for (const [event, source, n] of [["visit", "x", 9], ["visit", "linkedin", 4], ["check", "linkedin", 2], ["draft", "linkedin", 1]] as const) for (let i = 0; i < n; i++) await recordGrowth(event, from(source), at, s);
    const sum = summarizeGrowth(await s.rows("2026-12-01"));
    expect(sum.steps).toEqual({ visits: 13, checks: 2, drafts: 1, signups: 0 });
    // A crowd that all left comes below a few who tried it.
    expect(sum.bySource.map((r) => r.source)).toEqual(["linkedin", "x"]);
  });

  it("counts a visit from a browser that has a channel, and not from a robot", async () => {
    const { POST } = await import("@/app/api/growth/visit/route");
    const { growthStore } = await import("@/lib/growth/store");
    const send = (ua: string, cookie?: string) => POST(new NextRequest("http://x/api/growth/visit", { method: "POST", headers: { "user-agent": ua, ...(cookie ? { cookie: `pop_src=${cookie}` } : {}) } }));
    const touch = serializeTouch({ source: "reddit", campaign: "", landing: "/" }), phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1";
    expect((await send(phone, touch)).status).toBe(204);
    await send("Mozilla/5.0 (compatible; Googlebot/2.1)", touch); await send(phone);
    expect((await growthStore().rows("2026-01-01")).filter((r) => r.event === "visit").map((r) => [r.source, r.count])).toEqual([["reddit", 1]]);
  });

  it("never fails the request it's counting for", async () => {
    const broken = { record: async () => { throw new Error("db down"); }, rows: async () => [] };
    await expect(recordGrowth("signup", "linkedin|p|/", Date.now(), broken)).resolves.toBeUndefined();
  });

  it("works on a real Postgres: the table, and counts that add up", async () => {
    const pg = new PGlite();
    const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) =>
      (await pg.query(strings.reduce((text, part, i) => `${text}$${i}${part}`), values)).rows) as unknown as Sql;
    const s = new NeonGrowthStore(sql);
    const t = { source: "x", campaign: "launch", landing: "/tools/serp-preview" };
    const at = Date.UTC(2026, 10, 11, 9);
    await s.record("signup", t, at);
    await s.record("signup", t, at);
    await s.record("check", UNKNOWN, at);
    const rows = await s.rows("2026-11-11");
    expect(rows.find((r) => r.event === "signup")).toEqual({ day: "2026-11-11", event: "signup", ...t, count: 2 });
    expect(rows.find((r) => r.event === "check")).toMatchObject({ source: "unknown", count: 1 });
    expect(await s.rows("2026-11-12")).toEqual([]);
  });
});

describe("/admin/growth", () => {
  it("is admins only", async () => {
    vi.doMock("@/lib/admin", () => ({ isAdmin: async () => false }));
    const { GET } = await import("@/app/api/admin/growth/route");
    expect((await GET(new NextRequest("http://x/api/admin/growth"))).status).toBe(403);
  });
});
