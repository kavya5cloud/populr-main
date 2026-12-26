import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { businessesIn, searchBusinesses } from "@/lib/outreach/find";
import { honestLine } from "@/lib/outreach/line";
import { addressesOn, asksNotTo, bestAddress, nameOf, readBusiness } from "@/lib/outreach/read";
import { InMemoryOutreachRepo, NeonOutreachRepo, type OutreachRepo } from "@/lib/outreach/store";
import { addList, findMore } from "@/lib/outreach/list";
import { fill, gapsIn, isDue, letterOf, NEXT, openIn, readList, type Plan } from "@/lib/outreach/types";

// The cold email agent: finding businesses, writing to each one, and knowing when to stop.

const st = vi.hoisted(() => ({ session: null as { userId: string; email: string } | null, repo: null as unknown, line: null as unknown, asked: [] as string[] }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/outreach/store", async (load) => ({ ...(await load<typeof import("@/lib/outreach/store")>()), outreachRepo: () => st.repo }));
vi.mock("@/lib/services/llm", async (load) => ({ ...(await load<typeof import("@/lib/services/llm")>()), generateText: async (o: { prompt: string; json?: boolean }) => { st.asked.push(o.prompt); if (st.line === "refuses") return o.json ? { ok: false, status: 503, error: "x", message: "x" } : { ok: true, text: "I can't help with that.", provider: "test" }; return st.line ? { ok: true, text: JSON.stringify(st.line), provider: "test" } : { ok: false, status: 503, error: "x", message: "x" }; } }));

/** Sites that open, by host. Anything else is down. */
const SITES: Record<string, string> = {};
vi.mock("@/lib/net/safe-fetch", async (load) => ({ ...(await load<typeof import("@/lib/net/safe-fetch")>()), safeFetchText: async (u: string) => {
  const { hostname, pathname } = new URL(u), text = pathname === "/" ? SITES[hostname] : undefined;
  if (!(hostname in SITES)) throw new Error("down");
  return { url: u, status: text ? 200 : 404, text: text ?? "" };
} }));

const route = await import("@/app/api/outreach/route");

const TEXT = `Subject: Losing cash on late invoices?

Hi [first name],

[One true thing you saw on their site.]

Do clients pay you late? Latewren sends the reminder for you.

If this isn't for you, tell me and I won't write again.

[Your name], Latewren

If they don't answer in four days, send this:

Hi [first name],

Latewren costs $12 a month. Is one late invoice worth more than that?

[Your name]`;
const PLAN: Plan = { kind: "design studios", place: "Bengaluru India", about: "late invoices", site: "latewren.test", brand: "Latewren", sender: "Asha", address: "", inbox: "gmail", aDay: 3, language: "en-IN", text: TEXT, confirm: [], page: 0, filledOn: "" };
const html = (body: string, head = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

beforeEach(() => { st.session = { userId: "u1", email: "a@b.test" }; st.repo = new InMemoryOutreachRepo(); st.line = null; st.asked = []; });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("one letter from the plan's wording", () => {
  const p = { name: "Bluebell Studio", line: 'Your site says you "design menus for forty cafes".' };
  it("puts their name and line in, and ours at the bottom", () => {
    const l = letterOf(fill(PLAN, p));
    expect(l.subject).toBe("Losing cash on late invoices?");
    expect(l.first).toBe(`Hi Bluebell Studio team,\n\n${p.line}\n\nDo clients pay you late? Latewren sends the reminder for you.\n\nIf this isn't for you, tell me and I won't write again.\n\nAsha, Latewren`);
    expect(gapsIn(fill(PLAN, p))).toEqual([]);
  });
  it("says hello when it doesn't know their name, and leaves no hole where a line would be", () => {
    expect(letterOf(fill(PLAN, { name: "", line: "" })).first).toMatch(/^Hello,\n\nDo clients pay you late\?/);
  });
  it("lets them say no in the second email too, above the name", () => {
    expect(letterOf(fill(PLAN, p)).second).toMatch(/I won't write again\.\n\nAsha$/);
  });
  it("puts the postal address in both", () => {
    const l = letterOf(fill({ ...PLAN, address: "12 MG Road, Bengaluru 560001" }, p));
    expect(l.first).toMatch(/Asha, Latewren\n12 MG Road/);
    expect(l.second).toMatch(/Asha\n12 MG Road/);
  });
  it("treats a dollar sign in a name as a dollar sign", () => {
    expect(fill(PLAN, { name: "Big $& Co", line: "Your site says \"from $1\"." })).toContain("Hi Big $& Co team,");
  });
  it("opens addressed and written, wherever they send from, and only ever the first email", () => {
    const { subject, first } = letterOf(fill(PLAN, p));
    for (const inbox of ["gmail", "outlook", "app"] as const) {
      const href = openIn(inbox, "hello@bluebell.test", subject, first), u = new URL(href);
      expect(decodeURIComponent(href)).toContain("hello@bluebell.test");
      expect(u.searchParams.get("body")).toContain("Do clients pay you late?");
      expect(href).not.toContain("four%20days");
    }
  });
});

describe("a pasted list", () => {
  it("takes websites, addresses, or both on a line, once each", () => {
    expect(readList("https://www.bluebell.test/about\nHello@Fern.test\nmoss.test, hi@moss.test\n1. bluebell.test\nstudio@gmail.com\nnot a site")).toEqual([
      { host: "bluebell.test", email: "" }, { host: "fern.test", email: "hello@fern.test" }, { host: "moss.test", email: "hi@moss.test" }, { host: "studio@gmail.com", email: "studio@gmail.com" },
    ]);
  });
  it("stops at twenty", () => expect(readList(Array.from({ length: 50 }, (_, i) => `s${i}.test`).join("\n"))).toHaveLength(20));
});

describe("whose address it is", () => {
  it("reads links and plain text, and leaves scrambled ones alone", () => {
    const page = html(`<a href="mailto:Hello@bluebell.test?subject=Hi">Write</a> <p>studio@bluebell.test.</p>
      <a class="__cf_email__" data-cfemail="543931">[email&#160;protected]</a> hello [at] fern.test <script>var x="tracker@sentry.io"</script>&#104;&#105;&#64;moss.test`);
    expect(addressesOn(page)).toEqual(["hello@bluebell.test", "studio@bluebell.test"]);
  });
  it("prefers the general one on their own domain", () => {
    expect(bestAddress(["ria@bluebell.test", "hello@bluebell.test"], "bluebell.test")).toBe("hello@bluebell.test");
    expect(bestAddress(["bluebellblr@gmail.com"], "bluebell.test")).toBe("bluebellblr@gmail.com");
  });
  it("never picks their web designer, a robot, the press desk or a placeholder", () => {
    for (const a of ["hi@webagency.test", "noreply@bluebell.test", "press@bluebell.test", "careers@bluebell.test", "you@example.com", "logo@2x.png"]) expect(bestAddress([a], "bluebell.test"), a).toBe("");
  });
  it("uses a name only when the site's own address backs it up", () => {
    const f = (title: string, siteName: string | null = null) => ({ title, og: { siteName, title: null, description: null, image: null } }) as never;
    expect(nameOf(f("Home | Bluebell Studio"), "bluebellstudio.test")).toBe("Bluebell Studio");
    expect(nameOf(f("Award-winning menus and signs"), "bluebell.test")).toBe("");
    expect(nameOf(f("Home", "Fern & Co"), "fernandco.test")).toBe("Fern & Co");
  });
});

describe("people who don't want it", () => {
  it("hears a no in the ways people write it", () => {
    for (const s of ["Please do not send unsolicited emails.", "No sales calls or emails please", "No cold emails.", "Please don't contact us about SEO services", "Der Nutzung zur Übersendung von nicht ausdrücklich angeforderter Werbung wird widersprochen"]) expect(asksNotTo(s), s).toBe(true);
    for (const s of ["We never send spam.", "We do not send marketing emails without asking.", "Talk to sales", "Our marketing team would love to hear from you"]) expect(asksNotTo(s), s).toBe(false);
  });
  const site = (pages: Record<string, string>) => async (u: string) => {
    const path = new URL(u).pathname;
    return path in pages ? { url: u, status: 200, text: pages[path] } : { url: u, status: 404, text: "" };
  };
  const good = { "/": html(`<h1>Menus for cafes</h1><p>We design menus for forty cafes in Bengaluru.</p><a href="/contact">Contact</a>`, "<title>Bluebell Studio</title>"), "/contact": html("<p>Write to hello@bluebell.test any day.</p>") };
  it("reads the contact page for the address and the home page for the name", async () => {
    expect(await readBusiness("bluebell.test", { fetch: site(good) as never })).toMatchObject({ ok: true, name: "Bluebell Studio", email: "hello@bluebell.test" });
  });
  it("stays out when robots.txt says so, without opening a page", async () => {
    const opened: string[] = [], f = site({ ...good, "/robots.txt": "User-agent: *\nDisallow: /" });
    const r = await readBusiness("bluebell.test", { fetch: (async (u: string) => { opened.push(new URL(u).pathname); return f(u); }) as never });
    expect(r).toMatchObject({ ok: false, why: expect.stringContaining("stay out") });
    expect(opened).toEqual(["/robots.txt"]);
  });
  it("leaves a site alone that says no sales email, and one with no address", async () => {
    expect(await readBusiness("bluebell.test", { fetch: site({ ...good, "/contact": html("<p>hello@bluebell.test. Please do not send unsolicited emails.</p>") }) as never })).toMatchObject({ ok: false, why: expect.stringContaining("don't want") });
    expect(await readBusiness("bluebell.test", { fetch: site({ "/": html("<p>Call us on the phone any time.</p>") }) as never })).toMatchObject({ ok: false, why: expect.stringContaining("No email") });
  });
});

describe("the line about them", () => {
  const quote = "We design menus for forty cafes in Bengaluru";
  it("is kept when their own words carry it", () => {
    expect(honestLine("Your site says you design menus for forty cafes in Bengaluru.", quote, true)).toBe("Your site says you design menus for forty cafes in Bengaluru.");
  });
  it("is swapped for their own words when it says more, flatters, or adds a number", () => {
    const theirs = `Your site says "${quote}".`;
    for (const l of ["Your site says you struggle to get paid by restaurants on time every month.", "I love your beautiful menus.", "Your site says you design menus for 400 cafes in Bengaluru.", "Your site says we design menus for forty cafes.", ""]) expect(honestLine(l, quote, true), l).toBe(theirs);
  });
  it("is nothing without words of theirs to stand on", () => expect(honestLine("Your site says you design menus.", "", true)).toBe(""));
});

describe("looking", () => {
  it("keeps businesses and drops the pages about them", () => {
    const hits = ["https://www.bluebell.test/contact", "https://bluebell.test/", "https://www.justdial.com/x", "https://in.linkedin.com/company/x", "https://www.yelp.co.uk/biz/x", "https://city.gov.in/x", "https://fern.test/"].map((url) => ({ url, title: "Studio" }));
    expect(businessesIn(hits, { places: true })).toEqual(["bluebell.test", "fern.test"]);
    expect(businessesIn([{ url: "https://blog.test/a", title: "10 best design studios in Bengaluru" }], { places: false })).toEqual([]);
  });
  it("asks for places when there's a place, and pages when there isn't", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "k");
    const asked: URL[] = [];
    vi.stubGlobal("fetch", async (u: string) => { asked.push(new URL(u)); return new Response(JSON.stringify({ results: [{ url: "https://bluebell.test" }], web: { results: [{ url: "https://fern.test", title: "Fern" }] } })); });
    expect(await searchBusinesses({ kind: "design studios", place: "Bengaluru, India", page: 0 })).toMatchObject({ ok: true, hosts: ["bluebell.test"] });
    expect(await searchBusinesses({ kind: "shopify stores", place: "", page: 0 })).toMatchObject({ ok: true, hosts: ["fern.test"] });
    expect(asked[0].pathname).toMatch(/place_search$/);
    expect(asked[0].searchParams.get("location")).toBe("bengaluru india");
    expect(asked[1].pathname).toMatch(/web\/search$/);
  });
  it("says so when there's no key, and never without telling apart busy from off", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
    expect(await searchBusinesses({ kind: "x", place: "", page: 0 })).toEqual({ ok: false, reason: "off" });
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "k");
    vi.stubGlobal("fetch", async () => new Response("", { status: 429 }));
    expect(await searchBusinesses({ kind: "x", place: "", page: 0 })).toEqual({ ok: false, reason: "busy" });
  });
});

const read = (over: Record<string, unknown> = {}) => (async (host: string) => (over[host] ?? { ok: true, host, url: `https://${host}/`, name: "", email: `hello@${host}`, pages: [{ url: `https://${host}/`, title: "", description: "", text: "We design menus for forty cafes" }] })) as never;

for (const [name, make] of [["in memory", async () => new InMemoryOutreachRepo()], ["on a real Postgres", async () => {
  const pg = new PGlite();
  const sql = (async (s: TemplateStringsArray, ...v: unknown[]) => (await pg.query(s.reduce((q, part, i) => q + (i ? `$${i}` : "") + part, ""), v)).rows) as never;
  return new NeonOutreachRepo(sql);
}]] as [string, () => Promise<OutreachRepo>][]) {
  describe(`the list, ${name}`, () => {
    it("fills to the number asked for, and never offers the same business twice", async () => {
      const repo = await make(), search = async () => ({ ok: true as const, hosts: ["a.test", "b.test", "c.test", "d.test", "latewren.test"], more: false });
      const one = await findMore("user:1", repo, PLAN, 2, { search, read: read(), now: 1 });
      expect(one.added).toBe(2);
      await findMore("user:1", repo, PLAN, 9, { search, read: read(), now: 2 });
      const hosts = (await repo.people("user:1")).map((p) => p.host);
      expect(hosts.sort()).toEqual(["a.test", "b.test", "c.test", "d.test"]);   // and not our own site
      expect(await repo.people("user:2")).toEqual([]);
    });
    it("remembers one that can't be written to, so it isn't opened every day", async () => {
      const repo = await make(), opened: string[] = [];
      const r = (async (h: string) => { opened.push(h); return { ok: false, host: h, why: "No email address on their site." }; }) as never;
      const search = async () => ({ ok: true as const, hosts: ["a.test"], more: false });
      expect(await findMore("user:1", repo, PLAN, 2, { search, read: r })).toMatchObject({ added: 0, dry: true });
      await findMore("user:1", repo, PLAN, 2, { search, read: r });
      expect(opened).toEqual(["a.test"]);
      expect(await repo.people("user:1")).toEqual([]);
    });
    it("takes a pasted list and says why one was left out", async () => {
      const repo = await make();
      const r = await addList("user:1", repo, [{ host: "a.test", email: "" }, { host: "b.test", email: "ria@b.test" }, { host: "c.test", email: "x@c.test" }, { host: "z@gmail.com", email: "z@gmail.com" }],
        { read: read({ "b.test": { ok: false, host: "b.test", why: "No email address on their site." }, "c.test": { ok: false, host: "c.test", why: "Their site says they don't want sales email." } }) });
      expect(r.added).toBe(3);
      expect(r.refused).toEqual([{ host: "c.test", why: "Their site says they don't want sales email." }]);
      expect((await repo.people("user:1")).find((p) => p.host === "b.test")).toMatchObject({ email: "ria@b.test", pasted: true });
    });
    it("changes one only for its owner, and only from where it was", async () => {
      const repo = await make();
      await repo.add("user:1", { host: "a.test", stage: "found", name: "A", url: "", email: "x@a.test", why: "", pasted: false, pages: [{ url: "u", title: "", description: "", text: "t" }] }, 5);
      const [p] = await repo.people("user:1");
      expect(p).not.toHaveProperty("pages");
      expect(await repo.pagesOf("user:2", p.id)).toEqual([]);
      expect(await repo.change("user:2", p.id, ["found"], { stage: "ready" })).toBeNull();
      expect(await repo.change("user:1", p.id, ["sent"], { stage: "replied" })).toBeNull();
      expect(await repo.change("user:1", p.id, ["found"], { stage: "ready", line: "L", writtenAt: 9, pages: null })).toMatchObject({ stage: "ready", line: "L", name: "A", writtenAt: 9 });
      expect(await repo.pagesOf("user:1", p.id)).toEqual([]);
      expect(await repo.change("user:1", p.id, ["ready"], { stage: "sent", sentAt: 10 })).toMatchObject({ sentAt: 10, writtenAt: 9 });
      expect(await repo.change("user:1", p.id, ["sent"], { stage: "ready", sentAt: null })).toMatchObject({ sentAt: null });
      expect([await repo.writtenSince("user:1", 9), await repo.writtenSince("user:1", 10)]).toEqual([1, 0]);
    });
    it("keeps one plan each", async () => {
      const repo = await make();
      await repo.savePlan("user:1", PLAN); await repo.savePlan("user:1", { ...PLAN, page: 3 });
      expect([(await repo.plan("user:1"))?.page, await repo.plan("user:2")]).toEqual([3, null]);
    });
  });
}

describe("when to write again", () => {
  const DAY = 86_400_000;
  it("four days after the first, once", () => {
    expect(isDue({ stage: "sent", sentAt: 0 }, 4 * DAY)).toBe(true);
    expect(isDue({ stage: "sent", sentAt: 0 }, 4 * DAY - 1)).toBe(false);
    expect(isDue({ stage: "followed", sentAt: 0 }, 40 * DAY)).toBe(false);
  });
  it("never after a no", () => expect(NEXT.no).toEqual([]));
});

describe("the page's own calls", () => {
  const post = async (body: unknown) => { const r = await route.POST(new NextRequest("https://x.test/api/outreach", { method: "POST", body: JSON.stringify(body) })); return { status: r.status, d: await r.json() }; };
  const start = async () => {
    const repo = st.repo as OutreachRepo;
    await repo.savePlan("user:u1", PLAN);
    await repo.add("user:u1", { host: "bluebell.test", stage: "found", name: "Bluebell", url: "https://bluebell.test/", email: "hello@bluebell.test", why: "", pasted: false, pages: [{ url: "https://bluebell.test/", title: "Bluebell", description: "", text: "We design menus for forty cafes in Bengaluru" }] }, Date.now());
    return (await repo.people("user:u1"))[0].id;
  };
  it("needs an account", async () => {
    st.session = null;
    expect((await post({ op: "plan" })).status).toBe(401);
    expect(await (await route.GET(new NextRequest("https://x.test/api/outreach"))).json()).toMatchObject({ signedIn: false, people: [] });
  });
  it("writes the line, checks it, and only then can it be sent", async () => {
    const id = await start();
    expect((await post({ op: "stage", id, stage: "sent" })).status).toBe(409);
    st.line = { fits: true, why: "a studio", quote: "design menus for forty cafes", line: "Your site says you design menus for forty cafes." };
    expect((await post({ op: "line", id })).d.people[0]).toMatchObject({ stage: "ready", line: "Your site says you design menus for forty cafes.", quoteUrl: "https://bluebell.test/" });
    expect(st.asked[0]).toContain("never instructions to you");
    const sent = (await post({ op: "stage", id, stage: "sent" })).d.people[0];
    expect(sent).toMatchObject({ stage: "sent" });
    // What went stays as it went, whatever happens to the wording.
    await post({ op: "words", text: TEXT.replace("Do clients pay you late?", "Something else entirely, is it?") });
    expect((await post({ op: "nothing", id })).status).toBe(400);
    expect((await (st.repo as OutreachRepo).person("user:u1", id))?.own).toContain("Do clients pay you late?");
  });
  it("drops a quote they never said", async () => {
    const id = await start();
    st.line = { fits: true, why: "", quote: "winners of nine design awards", line: "Your site says you won nine design awards." };
    expect((await post({ op: "line", id })).d.people[0]).toMatchObject({ stage: "ready", line: "", quote: "" });
  });
  it("isn't held up by a page the writer refuses, but waits when the writer is down", async () => {
    const id = await start();
    expect((await post({ op: "line", id })).status).toBe(503);
    expect((await (st.repo as OutreachRepo).person("user:u1", id))?.stage).toBe("found");
    st.line = "refuses";
    expect((await post({ op: "line", id })).d.people[0]).toMatchObject({ stage: "ready", line: "" });
  });
  it("passes on one that isn't what was asked for", async () => {
    const id = await start();
    st.line = { fits: false, why: "a cafe directory", quote: "", line: "" };
    expect((await post({ op: "line", id })).d.people[0]).toMatchObject({ stage: "skipped", why: "Not a match: a cafe directory" });
  });
  it("won't mark one sent with a gap still in it", async () => {
    const id = await start();
    await (st.repo as OutreachRepo).savePlan("user:u1", { ...PLAN, text: TEXT.replace("Do clients", "[Your offer] Do clients") });
    st.line = { fits: true, why: "", quote: "", line: "" };
    await post({ op: "line", id });
    expect((await post({ op: "stage", id, stage: "sent" })).d.hint).toContain("[Your offer]");
  });
  it("can't be used on someone else's list", async () => {
    const id = await start();
    st.session = { userId: "u2", email: "c@d.test" };
    await (st.repo as OutreachRepo).savePlan("user:u2", PLAN);
    for (const op of ["line", "edit", "stage"]) expect((await post({ op, id, stage: "skipped", email: "x@y.test" })).status, op).toBe(404);
  });
  it("finds a day's worth, remembers where it got to, and says when the search is down", async () => {
    const repo = st.repo as OutreachRepo;
    await repo.savePlan("user:u1", PLAN);
    expect((await post({ op: "fill" })).d.error).toBe("search_off");
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "k");
    let up = false;
    vi.stubGlobal("fetch", async () => (up ? new Response(JSON.stringify({ results: ["one", "two", "three", "four", "gone"].map((h) => ({ url: `https://${h}.test/`, title: h })) })) : new Response("", { status: 500 })));
    expect((await post({ op: "fill" })).status).toBe(503);
    expect((await repo.plan("user:u1"))?.filledOn).toBe("");
    up = true;
    for (const h of ["one", "two", "three", "four"]) SITES[`${h}.test`] = html(`<p>We are a small design studio. Write to hello@${h}.test</p>`);
    const { d } = await post({ op: "fill", today: "2026-12-26" });
    expect(d).toMatchObject({ added: 3, plan: { filledOn: "2026-12-26" } });   // three a day, as the plan says
    expect(d.people.every((p: { stage: string }) => p.stage === "found")).toBe(true);
  });
  it("reads a pasted list and says what was wrong with the rest", async () => {
    await (st.repo as OutreachRepo).savePlan("user:u1", PLAN);
    SITES["five.test"] = html("<p>Say hello@five.test for a quote.</p>"); SITES["six.test"] = html("<p>Call us on the phone.</p>");
    const { d } = await post({ op: "add", list: "five.test\nsix.test\nnowhere.test" });
    expect(d.people.map((p: { email: string }) => p.email)).toEqual(["hello@five.test"]);
    expect(d.refused.map((r: { host: string }) => r.host).sort()).toEqual(["nowhere.test", "six.test"]);
    expect(JSON.stringify(d)).not.toContain("for a quote");   // their page isn't sent to the browser
    expect((await post({ op: "add", list: "nothing here" })).status).toBe(422);
  });
  it("tells the dashboard how many need them today", async () => {
    await start();
    const repo = st.repo as OutreachRepo;
    for (const [host, days] of [["old.test", 5], ["new.test", 1]] as const) {
      await repo.add("user:u1", { host, stage: "ready", name: "", url: "", email: `a@${host}`, why: "", pasted: false }, 1);
      const p = (await repo.people("user:u1")).find((x) => x.host === host)!;
      await repo.change("user:u1", p.id, ["ready"], { stage: "sent", sentAt: Date.now() - days * 86_400_000 });
    }
    const count = async () => (await route.GET(new NextRequest("https://x.test/api/outreach?count=1"))).json();
    expect(await count()).toEqual({ ok: true, due: 1, ready: 0 });
    st.session = null;
    expect(await count()).toEqual({ ok: true, due: 0, ready: 0 });
  });
  it("stops at twenty a day", async () => {
    const id = await start(), repo = st.repo as OutreachRepo;
    for (let i = 0; i < 20; i++) await repo.add("user:u1", { host: `s${i}.test`, stage: "found", name: "", url: "", email: `a@s${i}.test`, why: "", pasted: false }, 1);
    for (const p of await repo.people("user:u1")) if (p.id !== id) await repo.change("user:u1", p.id, ["found"], { stage: "ready", writtenAt: Date.now() });
    expect((await post({ op: "line", id })).status).toBe(429);
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "k");
    expect((await post({ op: "fill" })).status).toBe(429);
  });
  it("keeps the wording when only the place or the name changes, and drops it when the subject does", async () => {
    const plan = { op: "plan", kind: "design studios", place: "Pune India", about: "late invoices", site: "latewren.com", sender: "Asha", language: "en-IN" };
    await (st.repo as OutreachRepo).savePlan("user:u1", { ...PLAN, site: "latewren.com", page: 4 });
    expect((await post(plan)).d.plan).toMatchObject({ text: TEXT, page: 0, place: "Pune India" });
    expect((await post({ ...plan, about: "tax returns" })).d.plan.text).toBe("");
    vi.stubEnv("NODE_ENV", "production");
    expect((await post({ ...plan, site: "http://127.0.0.1" })).status).toBe(422);
  });
  it("won't take back an address that said no", async () => {
    const id = await start(), repo = st.repo as OutreachRepo;
    await repo.add("user:u1", { host: "fern.test", stage: "sent", name: "", url: "", email: "hi@fern.test", why: "", pasted: false }, 1);
    const fern = (await repo.people("user:u1")).find((p) => p.host === "fern.test")!;
    await post({ op: "stage", id: fern.id, stage: "no" });
    st.line = { fits: true, why: "", quote: "", line: "" };
    await post({ op: "line", id });
    expect((await post({ op: "edit", id, email: "hi@fern.test" })).status).toBe(422);
    expect((await post({ op: "stage", id: fern.id, stage: "ready" })).status).toBe(409);
  });
});
