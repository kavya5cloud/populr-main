import { beforeEach, describe, expect, it, vi } from "vitest";

// An article gave a cheesecake the brownies' four-day shelf life. Every word and number in the
// sentence was on the site; it was about the wrong cake. These hold the check that caught it.

const generate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/llm", () => ({ generateText: generate }));
import { checkFacts, linesAbout, statements, without } from "@/lib/work/facts";
import { writeJob } from "@/lib/work/write";
import type { SiteRead } from "@/lib/work/site";

const site: SiteRead = { url: "https://b.example/", domain: "b.example", at: 0, score: 80, checks: [], pages: [{ url: "https://b.example/", title: "Bakery", description: "",
  text: "Blueberry Cheesecake [500g]\n₹875\nThe shelf life of our brownies is 4 days, if stored in a cool place.\nWe bake every morning in Pune and sell from one shop." }] };
const draft = `# How long does cheesecake keep?\n\nThe Blueberry Cheesecake is ₹875. We bake every morning in Pune.\n\n## How long will it stay fresh?\n\nEat the cheesecake within 4 days for best quality.\n\n## How do I order?\n\n- Offers above Rs. 500 use a code\n- Come to our shop in Pune before noon`;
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

describe("what the owner is handed", () => {
  const job = { id: "j", agent: "articles" as const, title: "How long does cheesecake keep?", why: "" };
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
