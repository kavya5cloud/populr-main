import { beforeEach, describe, expect, it, vi } from "vitest";

// A finished Hacker News post had our own instruction in it: "What it does not do yet if the
// site says so: the site does not say…". Nothing here calls a real model.

const generate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/llm", () => ({ generateText: generate }));
import { withoutBackstage } from "@/lib/work/backstage";
import type { SiteRead } from "@/lib/work/site";
import { WRITERS, type Job, type Writer } from "@/lib/work/types";
import { statedLimit, writeJob, writePrompt } from "@/lib/work/write";

const TEXT = "Latewren turns support tickets into a changelog.\nIt reads each closed ticket and groups them by feature.\nWe store tickets in Postgres because one database is easier to back up than two.";
const site = (text = TEXT): SiteRead => ({ url: "https://latewren.example/", domain: "latewren.example", at: 0, score: 80, checks: [], pages: [{ url: "https://latewren.example/", title: "Latewren", description: "", text }] });
const job = (agent: Writer = "hn"): Job => ({ id: "j", agent, title: "How Latewren writes a changelog", why: "" });
const LEAK = "What it does not do yet if the site says so: the site does not say whether it works offline.";
const POST = `Show HN: Latewren turns support tickets into a changelog\n\nIt reads each closed ticket and groups them by feature.\n\n${LEAK}\n\nWe store tickets in Postgres because one database is easier to back up than two.`;
const CLEAN = POST.replace(`${LEAK}\n\n`, "");
const nothingWrong = { ok: true, text: `{"unsupported":[]}` };
const strip = (text: string, o: Partial<Parameters<typeof withoutBackstage>[1]> = {}) => withoutBackstage(text, { brief: "", told: TEXT, ...o });

beforeEach(() => { generate.mockReset(); });

describe("the cause: a form that asks only for what is there", () => {
  it("never puts an if to the model", () => {
    for (const agent of WRITERS.filter((w) => w !== "ugc")) expect(writePrompt(site(), job(agent), agent as Exclude<Writer, "ugc">, "Latewren"), agent).not.toMatch(/if the site says/i);
  });
  it("says nothing about limits when the site states none", () => {
    expect(statedLimit(site())).toBeNull();
    expect(writePrompt(site(), job(), "hn", "Latewren")).not.toMatch(/limit|doesn't do yet/i);
  });
  it("asks for the limit, in the site's words, when it states one", () => {
    const s = site(`${TEXT}\nLatewren doesn't support Jira yet. We are working on it.`);
    expect(statedLimit(s)).toBe("Latewren doesn't support Jira yet.");
    expect(writePrompt(s, job(), "hn", "Latewren")).toContain(`Also give this limit, in your own words: "Latewren doesn't support Jira yet."`);
    expect(writePrompt(s, job("x"), "x", "Latewren")).not.toContain("Also give this limit");
  });
  it.each(["Don't have an account yet? Sign up here.", "Don't wait for a release that isn't ready yet.", "Other tools don't support Markdown.", "You don't need a card to start.", "We don't sell your data.", "Coming soon"])("doesn't take %j for one of ours", (line) => {
    expect(statedLimit(site(line))).toBeNull();
  });
});

describe("the net: a line like it never reaches the customer", () => {
  it("is gone from the finished Hacker News post, and the rest is untouched", async () => {
    generate.mockResolvedValueOnce({ ok: true, text: POST }).mockResolvedValue(nothingWrong);
    const w = await writeJob(site(), job(), { brand: "Latewren" });
    expect(w?.text).toBe(CLEAN);
    expect(JSON.stringify(w)).not.toMatch(/site says so|site does not say/i);
  });
  it.each(["x", "linkedin", "reddit", "articles", "hn"] as const)("is gone from %s", async (agent) => {
    const lead = agent === "reddit" ? "I work at Latewren, so take this with that in mind." : "Latewren turns support tickets into a changelog.";
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? nothingWrong : { ok: true, text: `${lead}\n\n${LEAK}\n\nIt reads each closed ticket and groups them by feature.` }));
    const w = await writeJob(site(), job(agent), { brand: "Latewren" });
    expect(w?.text).toBe(`${lead}\n\nIt reads each closed ticket and groups them by feature.`);
  });
  it("is gone from the second draft too, which is written with our notes in front of it", async () => {
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? nothingWrong : { ok: true, text: /can't be published/.test(prompt) ? POST : `${CLEAN}\n\nWe closed 4,000 tickets last week.` }));
    expect((await writeJob(site(), job(), { brand: "Latewren" }))?.text).toBe(CLEAN);
  });
  it("hands over nothing when nothing else was written", async () => {
    generate.mockResolvedValue({ ok: true, text: LEAK });
    expect(await writeJob(site(), job(), { brand: "Latewren" })).toBeNull();
  });
  it("says the fact and not that the site says it", async () => {
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? nothingWrong : { ok: true, text: "The site says that it reads each closed ticket. Our site states tickets are grouped by feature." }));
    expect((await writeJob(site(), job("linkedin"), { brand: "Latewren" }))?.text).toBe("It reads each closed ticket. Tickets are grouped by feature.");
  });
  it("takes a note to us out of the middle of a sentence", async () => {
    generate.mockImplementation(async ({ prompt }: { prompt: string }) => (/^Check a draft/.test(prompt) ? nothingWrong : { ok: true, text: "It reads each closed ticket (yearly pricing not listed). Tickets are grouped by feature (and by product)." }));
    expect((await writeJob(site(), job("linkedin"), { brand: "Latewren" }))?.text).toBe("It reads each closed ticket. Tickets are grouped by feature (and by product).");
  });
  it("takes out a line copied from the instructions", async () => {
    generate.mockResolvedValueOnce({ ok: true, text: `${CLEAN}\n\nPlain text. No marketing words, no emoji, no request for upvotes.` }).mockResolvedValue(nothingWrong);
    expect((await writeJob(site(), job(), { brand: "Latewren" }))?.text).not.toMatch(/marketing words|upvotes/);
  });
});

describe("what counts as a line like it", () => {
  it.each(["The extra features aren't detailed on the page.", "Its price isn't provided on Latewren's site.", "Its price is not listed on the pricing page."])("%s", (line) => { expect(strip(`Latewren groups tickets.\n\n${line}`)).toBe("Latewren groups tickets."); });
  it.each([
    "The site doesn't say how long this takes.", "The website does not specify a price.", "Our site never mentions refunds.",
    "Pricing is not stated on the site.", "Offline use isn't listed anywhere on their website.", "The site gives no figures for this.",
    "There is no mention of an API on the site.", "It has an API, if the site mentions one.",
  ])("%s", (line) => { expect(strip(`It reads each closed ticket. ${line} It groups them by feature.`)).toBe("It reads each closed ticket. It groups them by feature."); });

  it("keeps the answer when only the label is ours", () => {
    expect(strip("What it does not do yet if the site says so: it doesn't read Jira. That comes later.")).toBe("It doesn't read Jira. That comes later.");
  });
  it("takes the heading with it when nothing is left underneath", () => {
    expect(strip("# Title\n\n## Does it work offline?\n\nThe site does not say.\n\n## What does it read?\n\n- Closed tickets\n- The site doesn't list others.")).toBe("# Title\n\n## What does it read?\n\n- Closed tickets");
  });
  it("leaves ordinary writing exactly as it was", () => {
    for (const t of [CLEAN, "If your site doesn't say what you sell, buyers leave.", "We don't deliver on Sundays, and our site shows the next free day.", "The site opens at 9am.", "If our site says sold out, call us."]) expect(strip(t)).toBe(t);
  });
  it("leaves a business its own words", () => {
    const told = "We flag a page when the site doesn't list a price.";
    expect(strip(told, { told })).toBe(told);
  });
  it("leaves an article's gap for the owner, and nobody else's", () => {
    const gap = "We deliver to [the site doesn't say where, so add your areas].";
    expect(strip(gap, { gaps: true })).toBe(gap);
    expect(strip(gap)).toBe("");
  });
  it("leaves the one sentence a reply is told to say", async () => {
    const said = "I work at Latewren, so take this with that in mind. Look for a tool that reads closed tickets.";
    generate.mockResolvedValueOnce({ ok: true, text: said }).mockResolvedValue(nothingWrong);
    expect((await writeJob(site(), job("reddit"), { brand: "Latewren" }))?.text).toContain("I work at Latewren, so take this with that in mind.");
  });
});
