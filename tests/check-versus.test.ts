import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BADGE_FRESH_MS, badgeCode, badgeLabel, badgeSvg } from "@/lib/check/badge";
import { runChecks, scoreChecks, type CheckResult } from "@/lib/check/checks";
import { InMemoryCheckStore } from "@/lib/check/store";
import { verdict, versus } from "@/lib/check/versus";

const page = (o: { title?: string; og?: boolean; ld?: boolean }) => `<html lang="en"><head>${o.title ? `<title>${o.title}</title>` : ""}<meta name="viewport" content="width=device-width">
${o.og ? '<meta property="og:title" content="x"><meta property="og:image" content="https://x.example/a.png">' : ""}${o.ld ? '<script type="application/ld+json">{"@type":"Organization"}</script>' : ""}</head><body><h1>Hi</h1></body></html>`;
const result = (domain: string, o: Parameters<typeof page>[0], at = Date.now()): CheckResult =>
  scoreChecks(domain, `https://${domain}/`, runChecks({ finalUrl: `https://${domain}/`, html: page(o), robots: null, llms: null, sitemap: null }), at);

const mine = result("latewren.example", { title: "Invoice reminders for freelancers", og: true });
const theirs = result("other.example", { ld: true });

afterEach(() => { vi.resetModules(); vi.doUnmock("@/lib/check/store"); vi.doUnmock("@/lib/check/run"); });

describe("two sites side by side", () => {
  it("sorts every check into one of four piles, the biggest gap first", () => {
    const v = versus(mine, theirs);
    expect(v.onlyA.map((p) => p.id).sort()).toEqual(["og", "title"]);
    expect(v.onlyB.map((p) => p.id)).toEqual(["jsonld", "business"]);   // 10 points, then 5
    expect(v.onlyA.length + v.onlyB.length + v.both.length + v.neither.length).toBe(mine.total);
    // The difference in score is exactly the difference between the two piles.
    const sum = (l: { points: number }[]) => l.reduce((n, p) => n + p.points, 0);
    expect(mine.score - theirs.score).toBe(sum(v.onlyA) - sum(v.onlyB));
  });

  it("the same both ways round", () => {
    const v = versus(mine, theirs), w = versus(theirs, mine);
    expect(w.onlyA.map((p) => p.id)).toEqual(v.onlyB.map((p) => p.id));
    expect(verdict(mine, theirs)).toBe(verdict(theirs, mine));
  });

  it("leaves out a check only one of them had", () => {
    const old = { ...theirs, checks: theirs.checks.filter((c) => c.id !== "llms") };
    const v = versus(mine, old);
    expect([...v.onlyA, ...v.onlyB, ...v.both, ...v.neither].some((p) => p.id === "llms")).toBe(false);
  });

  it("says who is ahead, and by how much", () => {
    expect(verdict({ domain: "a.example", score: 80 }, { domain: "b.example", score: 65 })).toBe("a.example is ahead by 15 points");
    expect(verdict({ domain: "a.example", score: 64 }, { domain: "b.example", score: 65 })).toBe("b.example is ahead by 1 point");
    expect(verdict({ domain: "a.example", score: 70 }, { domain: "b.example", score: 70 })).toBe("Level at 70 points each");
  });
});

describe("the badge", () => {
  const get = async (domain: string, query = "") => {
    const { GET } = await import("@/app/check/[domain]/badge.svg/route");
    return (await GET(new NextRequest(`http://x/check/${domain}/badge.svg${query}`), { params: Promise.resolve({ domain }) })).text();
  };

  it("keeps the size already on people's sites, and offers two more", () => {
    expect(badgeSvg("classic", { score: 90, checkedAt: 1 })).toContain('width="210" height="28"');
    for (const s of ["light", "dark"] as const) expect(badgeSvg(s, { score: 90, checkedAt: 1 })).toContain('width="196" height="44"');
  });

  it("only calls a site ready when it is", () => {
    expect(badgeLabel(75)).toBe("SEO & AI ready");
    expect(badgeLabel(74)).toBe("SEO & AI check");
    expect(badgeSvg("light", { score: 40, checkedAt: 1 })).not.toContain("ready");
    expect(badgeSvg("light", null)).toContain("not checked");
  });

  it("asks search engines not to count the link", () => {
    const code = badgeCode("latewren.example", "dark");
    expect(code).toContain('rel="nofollow noopener"');
    expect(code).toContain("/check/latewren.example/badge.svg?style=dark");
    expect(code).toContain("utm_source=badge");
  });

  it("stays small, as its page says", () => { for (const s of ["classic", "light", "dark"] as const) expect(badgeSvg(s, { score: 100, checkedAt: 1 }).length).toBeLessThan(2_048); });

  it("checks a week-old score again, once, and keeps the old one if the site is down", async () => {
    const store = new InMemoryCheckStore(), now = Date.now();
    await store.save(result("old.example", { og: true }, now - BADGE_FRESH_MS - 1));
    await store.save(result("new.example", { og: true }, now));
    await store.save(result("down.example", { og: true }, now - BADGE_FRESH_MS - 1));
    const seen: string[] = [];
    vi.doMock("@/lib/check/store", async (o) => ({ ...(await o<object>()), checkStore: () => store }));
    vi.doMock("@/lib/check/run", async (o) => ({ ...(await o<object>()), checkSite: async (s: { domain: string }) => { seen.push(s.domain); if (s.domain === "down.example") throw new Error("down"); return result(s.domain, { title: "Invoice reminders for freelancers", og: true }); } }));
    const before = await get("old.example", "?style=light");
    expect(before).toContain(">" + (await result("old.example", { og: true })).score + "<");   // answered at once, with what it had
    await get("old.example"); await get("new.example"); await get("down.example"); await get("nobody.example"); await get("%3Cscript%3E.example");
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.sort()).toEqual(["down.example", "old.example"]);
    expect((await store.get("old.example"))!.checkedAt).toBeGreaterThanOrEqual(now);
    expect((await store.get("down.example"))!.checkedAt).toBeLessThan(now);
  });
});

describe("counting a comparison", () => {
  it("counts the pair as one check", async () => {
    const store = new InMemoryCheckStore(), counted: string[] = [];
    await store.save(mine); await store.save(theirs);
    vi.doMock("@/lib/check/store", async (o) => ({ ...(await o<object>()), checkStore: () => store }));
    vi.doMock("@/lib/growth/store", async (o) => ({ ...(await o<object>()), recordGrowth: async (k: string) => { counted.push(k); } }));
    const { POST } = await import("@/app/api/check/route");
    const post = (url: string, alongside: boolean) => POST(new NextRequest("http://x/api/check", { method: "POST", headers: { "x-forwarded-for": "203.0.113.77" }, body: JSON.stringify({ url, alongside }) }));
    await post("latewren.example", false); await post("other.example", true);
    expect(counted).toEqual(["check"]);
    vi.doUnmock("@/lib/growth/store");
  });
});
