import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { firstMessage, searchLinks } from "@/lib/creators/find";
import { InMemoryCreatorRepo, NeonCreatorRepo, type CreatorRepo } from "@/lib/creators/store";
import { profileLink, readJoin } from "@/lib/creators/types";
import { shape } from "@/lib/creators/youtube";

// Finding people to film, and the people who ask to be found.

const st = vi.hoisted(() => ({ session: null as { userId: string; email: string } | null, repo: null as unknown, used: 0 }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/creators/store", async (load) => ({ ...(await load<typeof import("@/lib/creators/store")>()), creatorRepo: () => st.repo }));
vi.mock("@/lib/billing/usage-store", () => ({ usageRepo: () => ({ add: async () => ++st.used }) }));

const list = await import("@/app/api/creators/route");
const search = await import("@/app/api/creators/search/route");
const join = await import("@/app/api/creator-join/route");
const admin = await import("@/app/api/admin/creators/route");
const { searchYouTube } = await import("@/lib/creators/youtube");

const person = { name: "Meera", email: "meera@example.com", profile: "instagram.com/meera.films", city: "Bengaluru", languages: "Kannada", niches: ["Food"], rate: "₹2,000", consent: true };
const post = (h: (r: NextRequest) => Promise<Response>, body: unknown) => h(new NextRequest("https://x.test/api", { method: "POST", body: JSON.stringify(body) }));
const input = (over = {}) => { const r = readJoin({ ...person, ...over }); if (!r.ok) throw new Error(r.hint); return r.value; };

beforeEach(() => { st.session = null; st.repo = new InMemoryCreatorRepo(); st.used = 0; });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("profile links", () => {
  it("are rebuilt, on two hosts only", () => {
    expect(profileLink("instagram.com/meera.films?igsh=x")?.url).toBe("https://www.instagram.com/meera.films/");
    expect(profileLink("https://m.youtube.com/@BlrEats/videos")?.url).toBe("https://www.youtube.com/@BlrEats");
    for (const bad of ["javascript:alert(1)", "https://instagram.com.evil.test/meera", "https://evil.test/instagram.com/x", "https://www.instagram.com/reel/abc", "https://www.youtube.com/watch?v=1", "", null]) {
      expect(profileLink(bad), String(bad)).toBeNull();
    }
  });
});

describe("joining", () => {
  it("says what's missing, and won't list anyone who didn't agree", () => {
    expect(readJoin({ ...person, consent: "yes" })).toMatchObject({ ok: false });
    expect(readJoin({ ...person, profile: "my site" })).toMatchObject({ ok: false, hint: expect.stringMatching(/Instagram or YouTube/) });
    expect(readJoin({ ...person, niches: ["Gambling"] })).toMatchObject({ ok: false });
  });
  it("a bot that fills the hidden box is told yes and stored nowhere", async () => {
    expect((await post(join.POST, { ...person, company_url: "http://spam" })).status).toBe(200);
    expect(await (st.repo as CreatorRepo).all()).toEqual([]);
  });
  it("shows nobody until they're approved, and never their email", async () => {
    await post(join.POST, person);
    const see = async () => (await (await list.GET(new NextRequest("https://x.test/api/creators?wsid=11111111-1111-4111-8111-111111111111"))).json()).joined;
    expect(await see()).toEqual([]);
    const [row] = await (st.repo as CreatorRepo).all();
    await (st.repo as CreatorRepo).decide(row.id, "approved");
    const shown = await see();
    expect(shown).toHaveLength(1);
    expect(JSON.stringify(shown)).not.toMatch(/meera@example\.com|email|status/);
  });
  it("only an admin sees or decides", async () => {
    vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
    st.session = { userId: "u1", email: "someone@example.com" };
    expect((await admin.GET()).status).toBe(403);
    expect((await post(admin.POST, { id: "x", status: "approved" })).status).toBe(403);
  });
});

describe.each([
  ["in memory", async () => new InMemoryCreatorRepo() as CreatorRepo],
  ["on Postgres", async () => {
    const pg = new PGlite();
    const sql = (s: TemplateStringsArray, ...v: unknown[]) => pg.query(s.reduce((q, part, i) => q + (i ? `$${i}` : "") + part, ""), v).then((r) => r.rows);
    return new NeonCreatorRepo(sql as never) as CreatorRepo;
  }],
])("the store, %s", (_, open) => {
  it("keeps each business's list to itself", async () => {
    const r = await open();
    const link = profileLink("instagram.com/meera.films")!;
    await r.save("user:a", { name: "Meera", link });
    await r.save("user:a", { name: "Meera again", link });
    const [mine, ...rest] = await r.saved("user:a");
    expect(rest).toEqual([]);
    expect(await r.saved("user:b")).toEqual([]);
    expect(await r.setStage("user:b", mine.id, "agreed")).toBe(false);
    await r.remove("user:b", mine.id);
    expect(await r.saved("user:a")).toMatchObject([{ name: "Meera", stage: "saved" }]);
    expect(await r.setStage("user:a", mine.id, "messaged")).toBe(true);
  });
  it("nobody can rewrite an approved listing by typing its email", async () => {
    const r = await open();
    await r.join(input());
    await r.join(input({ city: "Mysuru" }));
    const [row] = await r.all();
    expect(row.city).toBe("Mysuru");
    await r.decide(row.id, "approved");
    await r.join(input({ profile: "instagram.com/impostor" }));
    expect(await r.approved()).toMatchObject([{ handle: "@meera.films", city: "Mysuru", niches: ["Food"] }]);
  });
  it("forgets a stored search once it's too old", async () => {
    const r = await open();
    await r.cache("bread", [{ name: "x" }]);
    expect(await r.cached("bread", 60_000)).toEqual([{ name: "x" }]);
    expect(await r.cached("bread", -1000)).toBeNull();
  });
});

describe("where to look", () => {
  it("is about their thing, in their place, in their language", () => {
    const l = searchLinks({ topic: "sourdough bread", city: "Indiranagar", language: "Kannada" });
    expect(l.every((x) => /^https:\/\/www\.(youtube|instagram|google)\.com\//.test(x.url))).toBe(true);
    expect(l.some((x) => x.label.includes("Kannada"))).toBe(true);
    expect(searchLinks({ topic: " ", city: "Pune", language: "" })).toEqual([]);
  });
  it("the first message says it's paid and that it has to be labelled", () => {
    const m = firstMessage({ name: "Meera", business: "Asha's Bakery", about: "We bake sourdough.", site: "https://www.ashasbakery.in/", topic: "bread" });
    expect(m).toMatch(/pay you/); expect(m).toMatch(/paid partnership label/); expect(m).toMatch(/\(ashasbakery\.in\)/);
  });
});

describe("YouTube", () => {
  const v = (id: string, ch: string, title = "Bread") => ({ id: { videoId: id }, snippet: { channelId: ch, title } });
  const c = (id: string, name: string, subs?: string) => ({ id, snippet: { title: name, customUrl: `@${name}` }, statistics: { subscriberCount: subs, hiddenSubscriberCount: !subs } });

  it("puts reachable people first, and never makes up a count", () => {
    const r = shape([v("aaaaaa1", "UC1"), v("aaaaaa2", "UC2", "Best &amp; freshest"), v("aaaaaa3", "UC2"), v("aaaaaa4", "UC3")],
      [c("UC1", "huge", "4000000"), c("UC2", "local", "4200"), c("UC3", "hidden")]);
    expect(r.map((x) => x.name)).toEqual(["local", "huge", "hidden"]);
    expect(r[0]).toMatchObject({ subscribers: 4200, matches: 2, video: { title: "Best & freshest" } });
    expect(r[2].subscribers).toBeNull();
  });
  it("asks once, keeps the answer, and stops before Google's daily limit", async () => {
    vi.stubEnv("YOUTUBE_API_KEY", "secret-key");
    const f = vi.fn(async (_u: URL, _o: RequestInit) => new Response(JSON.stringify({ items: [] })));
    vi.stubGlobal("fetch", f);
    await searchYouTube("Bread Pune"); await searchYouTube("  bread   pune ");
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).not.toContain("secret-key");
    st.used = 95;
    expect(await searchYouTube("cake pune")).toEqual({ ok: false, reason: "busy" });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("needs an account, because everyone shares the 100 a day", async () => {
    expect((await search.GET(new NextRequest("https://x.test/api/creators/search?q=bread"))).status).toBe(401);
  });
});
