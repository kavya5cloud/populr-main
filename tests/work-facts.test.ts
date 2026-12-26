import { beforeEach, describe, expect, it, vi } from "vitest";

// An article gave a cheesecake the brownies' four-day shelf life. Every word and number in the
// sentence was on the site; it was about the wrong cake. These hold the check that caught it.

const generate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/llm", () => ({ generateText: generate }));
import { backedBy, checkFacts, isAdvice, factSheet, linesAbout, statements, without } from "@/lib/work/facts";
import { unfancy } from "@/lib/work/check";
import { figuresNotIn } from "@/lib/ugc/claims";
import { airy, writeJob } from "@/lib/work/write";
import type { SiteRead } from "@/lib/work/site";

const site: SiteRead = { url: "https://b.example/", domain: "b.example", at: 0, score: 80, checks: [], pages: [{ url: "https://b.example/", title: "Bakery", description: "",
  text: "Blueberry Cheesecake [500g]\n₹875\nThe shelf life of our brownies is 4 days, if stored in a cool place.\nWe bake every morning in Pune and sell from one shop." }] };
const draft = `# How long does cheesecake keep?\n\nThe Blueberry Cheesecake is ₹875. We bake every morning in Pune.\n\n## How long will it stay fresh?\n\nEat the cheesecake within 4 days for best quality.\n\n## How do I order?\n\n- Offers above Rs. 500 use a code\n- Come to our shop in Pune before noon`;
const job = { id: "j", agent: "articles" as const, title: "How long does cheesecake keep?", why: "" };
const says = (unsupported: object[]) => ({ ok: true, text: JSON.stringify({ unsupported }) });
beforeEach(() => { generate.mockReset(); });

describe("matching a draft to the site", () => {
  it("numbers the statements, and leaves headings and questions out", () => {
    const s = statements(draft).map((x) => x.said);
    expect(s).toEqual(["The Blueberry Cheesecake is ₹875.", "We bake every morning in Pune.", "Eat the cheesecake within 4 days for best quality.", "Offers above Rs. 500 use a code", "Come to our shop in Pune before noon"]);
  });
  it("keeps a price with the product above it", () => {
    expect(linesAbout(site, "The Blueberry Cheesecake is ₹875", 2_000)[0]).toContain("Blueberry Cheesecake [500g] | ₹875");
  });
  it("lifts out the line, and the heading left over nothing", () => {
    const cut = without(draft, statements(draft).filter((s) => /4 days/.test(s.said)));
    expect(cut).not.toMatch(/4 days|How long will it stay fresh/);
    expect(cut).toContain("₹875"); expect(cut).toContain("## How do I order?"); expect(cut).toContain("# How long does cheesecake keep?");
  });
  it("takes out what the checker names, and says why", async () => {
    generate.mockResolvedValue(says([{ n: 3, why: "The 4 days is for brownies" }, { n: 99 }, { n: "x" }]));
    const r = await checkFacts(site, draft, { brand: "Bakery" });
    expect(r?.cut).toEqual([{ said: "Eat the cheesecake within 4 days for best quality.", why: "The 4 days is for brownies" }]);
  });
  it("tells a check that failed from a check that found nothing", async () => {
    generate.mockResolvedValue({ ok: false }); expect(await checkFacts(site, draft, { brand: "B" })).toBeNull();
    generate.mockResolvedValue({ ok: true, text: "no idea" }); expect(await checkFacts(site, draft, { brand: "B" })).toBeNull();
    generate.mockResolvedValue(says([])); expect((await checkFacts(site, draft, { brand: "B" }))?.text).toBe(draft);
  });
});

describe("the lines a piece is written from", () => {
  const page = (url: string, title: string, text: string) => ({ url, title, description: "", text });
  const big: SiteRead = { ...site, pages: [
    page("https://f.example/", "Forms", ["Make a form in a minute.", ...Array.from({ length: 60 }, (_, i) => `Customers in town number ${i} like the colour of our buttons a great deal.`)].join("\n")),
    page("https://f.example/pricing", "Pricing", [...Array.from({ length: 40 }, (_, i) => `Footnote ${i} about how rounding is done on every invoice we send.`), "The Pro plan is $24 a month.", "Pro plan adds custom domains and version history."].join("\n")),
  ] };
  const about = { title: "What does the Pro plan cost for teams?", quote: { text: "The Pro plan is $24 a month.", url: "https://f.example/pricing" } };
  it("are about its subject, wherever on the site they are", () => {
    const s = factSheet(big, about, 1_200);
    expect(s).toContain("$24 a month"); expect(s).toContain("version history"); expect(s).toContain("Make a form in a minute.");
    expect(s.length).toBeLessThanOrEqual(1_260);
  });
  it("put the page about it before lines elsewhere that only sound like it", () => {
    const shop = { ...site, pages: [
      page("https://f.example/", "Forms", Array.from({ length: 50 }, (_, i) => `Form style ${i} is free for every team that builds a form.`).join("\n")),
      page("https://f.example/pricing", "Forms", "Pro is $24 a month.\nPartial submissions keep half-finished answers.\nCustom CSS controls the design fully."),
    ] };
    const s = factSheet(shop, { title: "Form builder pricing for teams" }, 900);
    expect(s).toContain("Partial submissions"); expect(s).toContain("Custom CSS");
  });
  it("are the whole site when it is small", () => { for (const l of ["Blueberry Cheesecake", "brownies is 4 days", "one shop"]) expect(factSheet(site, { title: "How long do brownies keep?" }, 5_000)).toContain(l); });
  it("are the ones the checker reads", async () => {
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? says([]) : { ok: true, text: "The Pro plan is $24 a month and adds custom domains." }));
    await writeJob(big, { id: "j", agent: "x", why: "", ...about }, { brand: "Forms" });
    const [wrote, checked] = generate.mock.calls.map((c) => c[0].prompt as string);
    const sheet = factSheet(big, about, 4_600);
    expect(wrote).toContain(sheet); expect(checked).toContain(sheet);
  });
});

describe("what the owner is handed", () => {
  it("a piece with its problems put right, and no list of them", async () => {
    const wrong = "Our cheesecake keeps for 4 days in a cool place. We deliver to every city by drone.", right = "We bake every morning in Pune and sell from one shop.";
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (!/^Check a draft/.test(prompt) ? { ok: true, text: /can't be published/.test(prompt) ? right : wrong } : prompt.includes("drone") ? says([{ n: 1, about: "business", why: "Brownies" }, { n: 2, about: "business", why: "Not on the site" }]) : says([])));
    const w = await writeJob(site, { ...job, agent: "x" }, { brand: "Bakery" });
    expect(w).toMatchObject({ text: right, confirm: [] }); expect(w?.cut).toBeUndefined();
  });
  it("a page without its invented number, even when nobody could check the rest", async () => {
    const page = `# Do you bake daily?\n\nWe bake every morning in Pune and sell from one shop. We sold 9,400 cakes last year.`;
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? { ok: false } : { ok: true, text: page }));
    const w = await writeJob(site, job, { brand: "Bakery" });
    expect(w?.text).not.toContain("9,400"); expect(w?.confirm).toEqual([]); expect(w?.unchecked).toBe(true); expect(w?.cut?.[0].why).toMatch(/number/);
  });
  it("a true line kept, when a hurried checker says it isn't on the site", async () => {
    const text = "We bake every morning in Pune and sell from one shop.";
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? says([{ n: 1, about: "business", why: "The site says it sells from a shop, not one shop" }]) : { ok: true, text }));
    expect(await writeJob(site, { ...job, agent: "x" }, { brand: "Bakery" })).toMatchObject({ text, confirm: [] });
    expect(backedBy("We don't bake every morning in Pune or sell from one shop.", ["We bake every morning in Pune and sell from one shop."])).toBe(false);
    const pune = ["We deliver fresh cream cakes and brownies every single day to homes in Pune."];
    expect(backedBy("We deliver fresh cream cakes and brownies every day to homes in Pune.", pune)).toBe(true);
    expect(backedBy("We deliver fresh cream cakes and brownies every single day to homes in Mumbai.", pune), "a different place").toBe(false);
    expect(backedBy("Fresh cream cakes arrive frozen in Pune.", pune), "a word that changes it").toBe(false);
    expect(backedBy("It also includes payments, conditional logic, calculations, file uploads, signatures, custom branding, and powerful integrations.", ["Free forever: unlimited forms, submissions, payments, conditional logic, file uploads, signatures, custom branding, powerful integrations."])).toBe(true);
    expect(backedBy("Eat the cheesecake within 4 days for best quality.", ["The shelf life of our brownies is 4 days, if stored in a cool place."])).toBe(false);
  });
  it("a size, however small the number is", () => {
    const told = "The tracking script is 2.5KB. It weighs 1 KB less than last year's.";
    expect(figuresNotIn("Why our script is under 3 KB", told)).toEqual(["3 KB"]);
    expect(figuresNotIn("The 2.5 KB script, in 3 reasons", told)).toEqual([]); expect(figuresNotIn("It is 1KB lighter", told)).toEqual([]);
  });
  it("a post in short paragraphs, with every word where it was", async () => {
    const block = "We bake every morning in Pune. The shop opens at Rs. 200 a slice, and it closes when the shelves are empty. We sell from one shop. That keeps every cake within a day of the oven. We don't freeze any of it, because a thawed sponge is a dry one. You can taste the difference on the first bite of a plain slice, before any cream goes on it at all. Come early.";
    const out = airy(block);
    expect(out.split("\n\n")).toHaveLength(4); expect(out.replace(/\n\n/g, " ")).toBe(block); expect(out).toContain("at Rs. 200 a slice");
    const spaced = block.replace("Pune. ", "Pune.\n\n"); expect(airy(spaced)).toBe(spaced); expect(airy("Short. And sweet.")).toBe("Short. And sweet.");
  });
  it("a number with a thin space in it, which is the site's own number", async () => {
    const big = { ...site, pages: [...site.pages, { url: "https://b.example/n", title: "Numbers", description: "", text: "More than 28,000 sites have email reports switched on." }] };
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? says([]) : { ok: true, text: "More than 28\u202f000 sites have email reports switched on." }));
    expect((await writeJob(big, { ...job, agent: "x" }, { brand: "Bakery" }))?.text).toBe("More than 28,000 sites have email reports switched on.");
    expect([unfancy("1\u202f200\u202f000 forms"), unfancy("5\u00a0minutes, 2027\u00a0100")]).toEqual(["1,200,000 forms", "5 minutes, 2027 100"]);
  });
  it("advice to the reader, which nobody needs to find on the site", () => {
    for (const a of ["Ask whether the file is up to date.", "When checking your site, make sure the file lists every page.", "You should check that the titles are the ones you use."]) expect(isAdvice(a, "Bakery"), a).toBe(true);
    for (const c of ["You can cancel anytime.", "Check our 4 day guarantee.", "Remember that Bakery delivers for free.", "Never pay for delivery with us.", "It bakes daily."]) expect(isAdvice(c, "Bakery"), c).toBe(false);
  });
  it("how something works in general left in: it says nothing about the business", async () => {
    const text = "Cream softens in the heat, so any cake with it needs a fridge. We bake every morning in Pune.";
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? says([{ n: 1, about: "general", why: "Not on the site" }]) : { ok: true, text }));
    expect(await writeJob(site, { ...job, agent: "x" }, { brand: "Bakery" })).toMatchObject({ text, confirm: [] });
  });

  it("an article without the lines that failed", async () => {
    generate.mockResolvedValueOnce({ ok: true, text: draft }).mockResolvedValue(says([{ n: 3, why: "Brownies" }]));
    const w = await writeJob(site, job, { brand: "Bakery" });
    expect(w?.text).not.toContain("4 days"); expect(w?.cut).toHaveLength(1); expect(w?.unchecked).toBeUndefined();
  });
  it("a short post whole, with its doubts listed, when most of it failed", async () => {
    generate.mockResolvedValueOnce({ ok: true, text: "Our cheesecake keeps for 4 days in a cool place. We bake every morning in Pune." }).mockResolvedValue(says([{ n: 1, why: "Brownies" }]));
    const w = await writeJob(site, { ...job, agent: "x" }, { brand: "Bakery" });
    expect(w?.text).toContain("4 days"); expect(w?.confirm).toContain("Our cheesecake keeps for 4 days in a cool place."); expect(w?.cut).toBeUndefined();
  });
  it("a warning when nobody could check it", async () => {
    generate.mockResolvedValueOnce({ ok: true, text: "We bake every morning in Pune and sell from one shop." }).mockResolvedValue({ ok: false });
    expect((await writeJob(site, { ...job, agent: "x" }, { brand: "Bakery" }))?.unchecked).toBe(true);
  });
});
