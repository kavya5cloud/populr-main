import { afterEach, describe, expect, it, vi } from "vitest";
import { faultsIn, pretendsIn, support, toConfirm, unfancy } from "@/lib/work/check";
import { coldEmail, mailLink, SECOND } from "@/lib/work/email";
import { fixJobs } from "@/lib/work/find";
import { fixJob } from "@/lib/work/fix";
import { ideasPrompt, isSoftware, keepReal } from "@/lib/work/ideas";
import { boardForChat, feedFromBoard, pickToday } from "@/lib/work/pick";
import { allText, pageSaying, readSite, recruits, SiteUnreadable, visibleText, withoutSamples } from "@/lib/work/site";
import type { Board, Job } from "@/lib/work/types";
import { ANSWER_CRAWLERS, parseRobots, verdictFor } from "@/lib/tools/robots";

// The agents used to be asked for ideas without being shown the site, so they wrote ideas that
// fit anyone, for places the business doesn't belong. These are the rules that stop that.

const HOME = `<!doctype html><html><head><title>Asha's Bakery</title></head><body>
<h1>Eggless cakes in Pune, baked the morning you collect them</h1>
<p>A 500g chocolate cake is ₹650 and needs a day's notice.</p>
<p>We don't deliver past Kothrud because the cream doesn't survive the traffic.</p>
<p>Our ovens go on at 5am and the shop opens at 9am every day but Monday.</p>
<div role="img" aria-label="sample"><p>Rahul ordered 40 boxes for his office party</p></div>
<a href="/menu">Menu</a><a href="/about">About</a><a href="/login">Log in</a></body></html>`;
const MENU = `<html><head><title>Menu</title></head><body><p>Sourdough loaves are ₹180 and sell out by noon on Saturdays.</p></body></html>`;

const web = (pages: Record<string, string>) => vi.fn(async (u: string) => {
  const path = new URL(u).pathname, html = pages[path];
  return html ? { ok: true, status: 200, text: html, body: html, url: u, contentType: "text/html" } : { ok: false, status: 404, text: "", body: "", url: u, contentType: "text/html" };
});
const site = () => readSite("https://ashas.example/", { fetch: web({ "/": HOME, "/menu": MENU }) as never, now: Math.random() * 1e12 });
const job = (o: Partial<Job>): Job => ({ id: "j", agent: "x", title: "t", why: "", ...o });

afterEach(() => vi.restoreAllMocks());

describe("reading a site", () => {
  it("reads the home page and the pages worth reading, and skips the login page", async () => {
    const f = web({ "/": HOME, "/menu": MENU, "/login": "<p>Secret sign in page for the staff only</p>" });
    const s = await readSite("https://login.example/", { fetch: f as never });
    expect(s.pages.map((p) => new URL(p.url).pathname)).toEqual(["/", "/menu"]);
    expect(allText(s)).toContain("₹180");
    expect(allText(s)).not.toContain("Secret sign in");
  });
  it("says it couldn't, when the page doesn't open", async () => {
    await expect(readSite("https://gone.example/", { fetch: web({}) as never })).rejects.toBeInstanceOf(SiteUnreadable);
  });
  it("leaves out sample screens, and keeps what surrounds them", async () => {
    expect(allText(await site())).not.toContain("Rahul");
    expect(allText(await site())).toContain("Kothrud");
    expect(withoutSamples(`<div>a<div data-nosnippet=""><div>x</div><p>y</p></div>b</div>`).replace(/\s/g, "")).toBe("<div>ab</div>");
  });
  it("doesn't lose the page to an unclosed sample, an image, or a hidden FAQ answer", () => {
    expect(withoutSamples(`<p>one</p><div role="img"><p>two</p>`)).toContain("two");
    expect(withoutSamples(`<img role="img" alt=""><p>kept words here</p>`)).toContain("kept words");
    expect(visibleText(`<div aria-hidden="true">We deliver on Sundays too</div>`)).toContain("Sundays");
  });
  it("finds a quote however the page spaces it, and not one it never said", async () => {
    const s = await site();
    expect(pageSaying(s, "A 500g  chocolate cake is ₹650")?.url).toBe("https://ashas.example/");
    expect(pageSaying(s, "Voted the best bakery in Pune")).toBeNull();
  });
});

describe("an idea has to come from the site", () => {
  const good = { agent: "x", title: "Why our cream cakes stop at Kothrud", quote: "We don't deliver past Kothrud because the cream doesn't survive the traffic.", why: "People ask before they order." };
  const kept = async (...ideas: object[]) => keepReal({ ideas } as never, await site(), ["x", "linkedin", "reddit", "articles", "ugc"]).jobs;

  it("keeps one that quotes it, with the page it's on", async () => {
    const [j] = await kept(good);
    expect(j).toMatchObject({ agent: "x", title: good.title, quote: { url: "https://ashas.example/" } });
  });
  it.each([
    ["a line that isn't there", { ...good, quote: "We deliver fresh cakes across the whole of India." }],
    ["a number the site never gives", { ...good, title: "How our cakes won 300 orders past Kothrud" }],
    ["a customer talking", { ...good, title: "Why I chose Kothrud for our cream cakes" }],
    ["a result nobody measured", { ...good, title: "How our cream cakes improve Kothrud traffic" }],
    ["something that needs customers", { ...good, title: "A cream cakes testimonial from Kothrud" }],
    ["a line too short to mean anything", { ...good, quote: "past Kothrud" }],
    ["an agent that wasn't asked", { ...good, agent: "hn" }],
  ])("drops %s", async (_, idea) => { expect(await kept(idea)).toHaveLength(0); });
  it.each([
    ["a comparison with someone the quote never mentions", { ...good, agent: "articles", title: "Kothrud cream cakes vs Theobroma for birthdays" }, 0],
    ["a claim to be cheaper, off a line with no price in it", { ...good, agent: "articles", title: "Are Pune cakes cheaper than Kothrud ones?" }, 0],
    ["a question about price, when the site gives prices", { ...good, agent: "articles", title: "How much does a cake cost near Kothrud?" }, 1],
  ])("%s", async (_, idea, n) => { expect(await kept(idea)).toHaveLength(n); });
  it("never uses the same line twice, or repeats what they've had", async () => {
    expect(await kept(good, { ...good, title: "The road that ruins cream cakes past Kothrud" })).toHaveLength(1);
    expect(keepReal({ ideas: [good] }, await site(), ["x"], [good.title]).jobs).toHaveLength(0);
  });
  it("uses a line a second time only for someone who would have nothing", async () => {
    const all = keepReal({ ideas: [good, { ...good, agent: "linkedin", title: "Kothrud is where our cream cakes stop" }, { ...good, agent: "reddit", title: "Do cream cakes survive a drive past Kothrud?" }] }, await site(), ["x", "linkedin", "reddit"]).jobs;
    expect(all.map((j) => j.agent)).toEqual(["x", "linkedin"]);
  });
  it("finds a quote on a site that puts a space before its full stops", () => {
    expect(pageSaying({ pages: [{ url: "https://t.example/", title: "", description: "", text: "Accept payments . Sell tickets with Stripe , with no extra fees on top ." }] }, "Accept payments. Sell tickets with Stripe, with no extra fees on top.")?.url).toBe("https://t.example/");
  });
  it("only sends people who build software to Hacker News", () => {
    expect(isSoftware("Eggless cakes in Pune. Order a day before. Our open kitchen.")).toBe(false);
    expect(isSoftware("An open-source API with a Python SDK for developers")).toBe(true);
  });
  it("shows the model the site itself", async () => {
    const p = ideasPrompt(await site(), ["x"], { avoid: ["Old idea"] });
    expect(p).toContain("doesn't survive the traffic");
    expect(p).toContain("Old idea");
    expect(p).not.toContain("Rahul");
  });
});

describe("a draft is read back against the site", () => {
  const kinds = async (text: string, agent: "x" | "linkedin" | "reddit" = "linkedin") => faultsIn(text, agent, { site: allText(await site()), brand: "Asha's Bakery" }).map((f) => f.kind);
  it("catches a number it made up", async () => { expect(await kinds("We bake 1,200 cakes a week in Pune.")).toContain("figure"); });
  it("reads $12 month-to-month as a price, not as twelve months", () => { expect(faultsIn("Or pay $12 month-to-month.", "x", { site: "$12 /mo", brand: "B" }).filter((f) => f.kind === "figure")).toEqual([]); });
  it("sends back a page too short to answer anything, and never calls that a doubt", async () => {
    const f = faultsIn("# Cakes\n\nA 500g chocolate cake is ₹650.", "articles", { site: allText(await site()), brand: "Asha's Bakery" });
    expect(f.some((x) => x.kind === "form" && /only \d+ words/.test(x.said))).toBe(true); expect(toConfirm(f)).toEqual([]);
  });
  it("leaves the site's own numbers alone", async () => { expect(await kinds("A 500g chocolate cake is ₹650. Tell us a day before.")).not.toContain("figure"); });
  it("catches a Reddit reply that hides who is writing", async () => {
    expect(await kinds("Check out Asha's Bakery. Their eggless cakes are baked the same morning.", "reddit")).toContain("hidden");
  });
  it("swaps the look-alike hyphen a model types for a real one", () => { expect(unfancy("privacy\u2011friendly\u202fcakes")).toBe("privacy-friendly cakes"); });
  it("measures how much of a line the site also says", async () => {
    const told = allText(await site());
    expect(support("Eggless chocolate cake in Pune", told)).toBeGreaterThan(0.9);
    expect(support("Synergistic supply chain transformation", told)).toBe(0);
  });
});

describe("every failed check has something to paste", () => {
  it("one job for each, and none without a fix", async () => {
    const s = await site(), jobs = fixJobs(s);
    expect(jobs.length).toBeGreaterThan(3);
    for (const j of jobs) {
      if (["title", "description", "llms"].includes(j.check!)) continue; // these are written, not looked up
      const w = await fixJob(s, j, { brand: "Asha's Bakery" });
      expect(w?.text.length, j.check).toBeGreaterThan(20);
      if (j.check !== "https") expect(w?.paste?.length, `${j.check} has nothing to paste`).toBeGreaterThan(5);
      expect(w?.paste ?? "", j.check).not.toMatch(/Paste this|undefined|null/);
    }
  });
  it("covers the checks this page happens to pass", async () => {
    const s = await site();
    for (const check of ["jsonld", "og", "canonical", "viewport", "lang", "h1", "sitemap", "crawlable", "ai-crawlers"]) {
      expect((await fixJob(s, job({ agent: "seo", check }), { brand: `Asha's "Best" <Bakery>` }))?.paste, check).toBeTruthy();
    }
    expect((await fixJob(s, job({ agent: "seo", check: "og" }), { brand: "x" }))?.paste).toContain(`content="Asha's Bakery"`);
  });
});

describe("letting AI assistants in", () => {
  const read = (robots: string) => readSite("https://ashas.example/", { fetch: web({ "/": HOME, "/menu": MENU, "/robots.txt": robots }) as never });
  const crawlerJob = (s: Awaited<ReturnType<typeof read>>) => fixJobs(s).find((j) => j.check === "ai-crawlers");
  const PRIVATE = "User-agent: *\nDisallow: /admin\n";

  it("passes the check once the fix is pasted under what was there", async () => {
    for (const before of [`${PRIVATE}\nUser-agent: OAI-SearchBot\nDisallow: /\n`, "User-agent: OAI-SearchBot\nUser-agent: PerplexityBot\nDisallow: /", "User-agent: *\nDisallow: /"]) {
      const s = await read(before), found = crawlerJob(s);
      expect(found?.why, before).toContain("OAI-SearchBot");
      const w = await fixJob(s, found!, { brand: "Asha's Bakery" });
      const after = `${before}\n${w!.paste}`;
      expect(crawlerJob(await read(after)), after).toBeUndefined();
      // And in the crawler checker this fix links to: every one that finds pages for answers.
      expect(ANSWER_CRAWLERS.filter((c) => !verdictFor(parseRobots(after), c.agent, "/").allowed)).toEqual([]);
    }
  });
  it("leaves the choice about training alone", async () => {
    expect(crawlerJob(await read("User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /"))).toBeUndefined();
    const before = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /", s = await read(before);
    const after = parseRobots(`${before}\n${(await fixJob(s, crawlerJob(s)!, { brand: "x" }))!.paste}`);
    expect(verdictFor(after, "GPTBot").allowed).toBe(false);
    expect(verdictFor(after, "OAI-SearchBot").allowed).toBe(true);
  });
  it("keeps private pages private if the owner copies those lines too, as the fix says", async () => {
    const before = `${PRIVATE}\nUser-agent: OAI-SearchBot\nDisallow: /`, s = await read(before);
    const w = (await fixJob(s, crawlerJob(s)!, { brand: "x" }))!;
    expect(w.text).toContain("copy those lines");
    const after = parseRobots(`${before}\n${w.paste}\nDisallow: /admin`);
    expect(verdictFor(after, "OAI-SearchBot", "/admin").allowed).toBe(false);
    expect(verdictFor(after, "OAI-SearchBot", "/menu").allowed).toBe(true);
  });
});

describe("the day's three", () => {
  const jobs = [
    job({ id: "llms", agent: "geo", check: "llms" }), job({ id: "desc", agent: "seo", check: "description", why: "Yours is 171 characters." }),
    job({ id: "u", agent: "ugc" }), job({ id: "x1" }), job({ id: "x2" }), job({ id: "a", agent: "articles" }),
  ];
  it("doesn't open with a fix that hardly matters", () => { expect(pickToday(jobs).map((j) => j.id)).toEqual(["u", "a", "x1"]); });
  it("opens with one that does", () => { expect(pickToday([...jobs, job({ id: "robots", agent: "seo", check: "crawlable" })])[0].id).toBe("robots"); });
  it("moves on once something is written", () => { expect(pickToday(jobs, new Set(["u"])).map((j) => j.id)).toEqual(["a", "x1", "x2"]); });
  it("starts someone new with a post, and ends with what they'd have to film", () => { expect(pickToday(jobs, new Set(), { visitor: true }).map((j) => j.id)).toEqual(["x1", "a", "u"]); });
  it("still offers small fixes when that's all there is", () => { expect(pickToday(jobs.slice(0, 2))).toHaveLength(2); });

  const board = (o: Partial<Board> = {}): Board => ({ url: "https://ashas.example/", domain: "ashas.example", at: 0, pages: [], score: 60, jobs, skipped: [], checks: [{ id: "llms", label: "llms.txt", passed: false, detail: "No /llms.txt" }], ...o });
  it("tells the chat what was measured and what wasn't", () => {
    const said = boardForChat(board());
    expect(said).toContain("60 out of 100");
    expect(said).toContain("Not measured: traffic");
    expect(boardForChat(board({ score: null, checks: [] }))).not.toContain("out of 100");
  });
  it("keeps the older shape for what still reads it", () => {
    expect(feedFromBoard(board()).x.items.map(([t]) => t)).toHaveLength(2);
  });
});

describe("a cold email", () => {
  const raw = "Subject: Re: Late invoices\n\nHi there,\n\nDo clients pay you late? We send the first reminder three days after the due date.\n\nWho chases invoices at your studio?\n\nBest,\n[Your Name]\nLatewren\n---\nHi [first name],\n\nNo client ever gets two emails in one day. Want to see one?";
  const mail = coldEmail(raw, { brand: "Latewren", english: true });
  it("always has a gap for something true, a way to say no, and one name at the bottom", () => {
    const [first, second] = mail.split(SECOND);
    expect(first).toMatch(/^Subject: Late invoices\n\nHi \[first name\],\n\n\[One true thing you saw on their site\.\]\n\nDo clients pay you late\?/);
    expect(first).toContain("tell me and I won't write again");
    expect(first.match(/Latewren/g)).toHaveLength(1);
    expect(second).toContain("two emails in one day");
    expect(second).not.toMatch(/there,|Best,/);
  });
  it("leaves a blank line between paragraphs, which models forget", () => {
    const said = coldEmail("Subject: Knives\n\nHi there,\n\nDo your knives last?\nOurs are ground by hand.\nWho buys yours?", { brand: "Edge", english: true });
    expect(said).toContain("Do your knives last?\n\nOurs are ground by hand.\n\nWho buys yours?\n\nIf this isn't for you");
  });
  it("isn't written from a page that recruits creators, partners or staff", () => {
    const at = (p: string) => recruits(`https://shop.example${p}`);
    expect(["/creators", "/for-creators/", "/careers", "/become-a-seller", "/join-us", "/partners"].map(at)).toEqual(Array(6).fill(true));
    expect(["/", "/pricing", "/jobs-to-be-done", "/guides/partners-in-crime", "/join", "/about"].map(at)).toEqual(Array(6).fill(false));
  });
  it("doesn't ask twice for the line the owner has to write", () => {
    expect(coldEmail("Subject: Knives\n\nHi [first name],\n\n[something you noticed on their site] Do your knives last?", { brand: "Edge", english: true }).match(/\[/g)).toHaveLength(3);
  });
  it.each(["I loved your recent post about design.", "Following up on our call last week.", "Congratulations on the new studio!", "Your llms.txt is missing.", "You may be losing clients every week.", "Subject: Re: our chat"])("won't pretend to know them: %s", (s) => { expect(pretendsIn(s)).toHaveLength(1); });
  it.each(["Is your site open to AI assistants?", "If your team is small, this saves a job.", "We email your client three days after the due date.", "[One true thing you saw on their site.]"])("leaves an honest line alone: %s", (s) => { expect(pretendsIn(s)).toHaveLength(0); });
  it("opens in their own mailbox with the first email only, and nobody's address filled in", () => {
    const link = mailLink(mail), body = decodeURIComponent(link.split("&body=")[1]);
    expect(link).toMatch(/^mailto:\?subject=Late%20invoices&body=/);
    expect(body).toContain("Who chases invoices at your studio?");
    expect(body).not.toContain("two emails in one day");
  });
  it("is for businesses, never for the public or people who already bought", async () => {
    const s = await site(), quote = "A 500g chocolate cake is ₹650 and needs a day's notice.";
    const kept = (title: string) => keepReal({ ideas: [{ agent: "outreach", title, quote, why: "", search: "event planners in Pune" }] } as never, s, ["outreach"]).jobs;
    expect(kept("Email event planners about chocolate cake at a day's notice")[0]).toMatchObject({ agent: "outreach", search: "event planners in Pune" });
    expect(kept("Email past customers about chocolate cake")).toHaveLength(0);
    expect(kept("Email families in Pune about chocolate cake")).toHaveLength(0);
  });
});
