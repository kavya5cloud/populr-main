import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanUrl, engine, ENGINES } from "@/lib/ai-report/engines";
import { findings, isList, leaders, pagesWorthReading } from "@/lib/ai-report/findings";
import { reportHtml } from "@/lib/ai-report/page";
import { briefProblems, namedInOrder, names, othersNamed, linesNaming, visible } from "@/lib/ai-report/read";
import type { Answer, Brief, PageRead } from "@/lib/ai-report/types";

const brief: Brief = {
  you: { name: "Latewren", site: "latewren.example" },
  does: "late invoice emails",
  rivals: [{ name: "Chaser", site: "chaserhq.com" }, { name: "Wave", exactCase: true, site: "waveapps.com" }],
  ask: [{ engine: "open-search", perGroup: 1 }, { engine: "sarvam" }],
  groups: [{ name: "Looking", questions: ["Best reminder tool?", "Alternatives to Chaser?"] }],
};
const answer = (over: Partial<Answer>): Answer => ({ question: "Best reminder tool?", group: "Looking", engine: "sarvam", model: "m", text: "", pages: [], at: "2026-12-30T05:00:00.000Z", ...over });

describe("who an answer names", () => {
  it("counts whole names only", () => {
    expect(names("Every purchaser wants this", brief.rivals[0])).toBe(false);
    expect(names("Try **Chaser**, or Chaser's rival", brief.rivals[0])).toBe(true);
    expect(names("send a wave of emails", brief.rivals[1])).toBe(false);
    expect(names("Wave is free", brief.rivals[1])).toBe(true);
  });

  it("puts them in the order a reader meets them", () => {
    expect(namedInOrder("Wave is free. Latewren and Chaser cost money.", [brief.you, ...brief.rivals])).toEqual(["Wave", "Latewren", "Chaser"]);
  });

  it("doesn't count a name that is only in a link or a web address", () => {
    expect(namedInOrder("See [this guide](https://chaser.com/x) or https://www.chaser.com or chaser.io【3†Chaser】", brief.rivals)).toEqual([]);
    expect(visible("**Bold** [text](https://a.com)")).toBe("Bold text");
  });

  it("quotes the line a name is in, table rows too", () => {
    expect(linesNaming("Hello there.\n| **Chaser** | Finance teams |\nBye.", brief.rivals[0])).toEqual(["Chaser · Finance teams"]);
  });
});

describe("a brief", () => {
  it("can't ask a question that names the company, or ask one twice", () => {
    expect(briefProblems(brief)).toEqual([]);
    const bad = { ...brief, groups: [{ name: "x", questions: ["Is latewren good?", "Same?", "Same?"] }] };
    expect(briefProblems(bad)).toHaveLength(2);
  });

  it("the sample's is fit to use: fifty questions, and it says the company is made up", () => {
    const sample = JSON.parse(readFileSync("scripts/ai-report/latewren.json", "utf8")) as Brief;
    expect(briefProblems(sample)).toEqual([]);
    expect(sample.groups.flatMap((g) => g.questions)).toHaveLength(50);
    expect(sample.sample).toMatch(/made up/);
    for (const a of sample.ask) expect(engine(a.engine)).toBeTruthy();
  });
});

describe("the AIs", () => {
  it("are sent the question and nothing about us", async () => {
    for (const e of ENGINES) {
      let sent = "";
      await e.ask("Best reminder tool?", "US", "key", async (_u, _h, body) => { sent = JSON.stringify(body); return {}; });
      expect(sent).toContain("Best reminder tool?");
      expect(sent).not.toMatch(/populr|latewren|system|instruction/i);
    }
  });

  it("never uses Google's search, whose answers may not be kept or resold", async () => {
    await engine("gemini")!.ask("q", "US", "key", async (_u, _h, body) => { expect(JSON.stringify(body)).not.toMatch(/search/i); return {}; });
    expect(engine("gemini")!.searches).toBe(false);
  });

  it("reads the text and the pages from OpenAI's and Perplexity's answers", async () => {
    const openai = await engine("openai")!.ask("q", "US", "key", async () => ({
      model: "gpt-x", output: [
        { type: "web_search_call", action: { type: "search", sources: [{ url: "https://a.com/list?utm_source=openai" }] } },
        { type: "message", content: [{ type: "output_text", text: "Try Chaser.", annotations: [{ type: "url_citation", url: "https://a.com/list", title: "A list" }] }] },
      ],
    }));
    expect(openai).toEqual({ text: "Try Chaser.", model: "gpt-x", pages: [{ url: "https://a.com/list", title: "" }] });
    const pplx = await engine("perplexity")!.ask("q", undefined, "key", async () => ({
      model: "m", output: [{ type: "search_results", results: [{ url: "https://b.com/", title: "B" }] }, { type: "message", content: [{ type: "output_text", text: "Hi" }] }],
    }));
    expect(pplx).toEqual({ text: "Hi", model: "m", pages: [{ url: "https://b.com/", title: "B" }] });
  });

  it("asks the free one again when it answers without searching, and gives up on anything else", async () => {
    let turns = 0;
    const r = await engine("open-search")!.ask("q", "US", "key", async () => {
      if (++turns < 3) throw new Error("400: tool_use_failed");
      return { choices: [{ message: { content: "ok" } }] };
    });
    expect([r.text, turns]).toEqual(["ok", 3]);
    await expect(engine("open-search")!.ask("q", "US", "key", async () => { throw new Error("401: no"); })).rejects.toThrow("401");
  });

  it("keeps one address per page", () => {
    expect(cleanUrl("https://a.com/x?utm_source=b&id=2#top")).toBe("https://a.com/x?id=2");
    expect(cleanUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("the counting", () => {
  const list = { url: "https://lists.com/best", title: "Best tools" };
  const answers = [
    answer({ text: "Chaser, then Wave." }),
    answer({ question: "Alternatives to Chaser?", text: "Instead of Chaser, try Wave." }),
    answer({ engine: "open-search", text: "Use Chaser.", pages: [list, { url: "https://www.chaserhq.com/", title: "Chaser" }] }),
  ];
  const reads: PageRead[] = [{ ...list, names: ["Chaser", "Wave"] }, { url: "https://www.chaserhq.com/", title: "Chaser", names: ["Chaser"] }];
  const f = findings(brief, answers, reads);

  it("leaves a rival out of the count for a question that names it", () => {
    expect(f.tally.map((t) => [t.brand, t.named, t.of, t.first])).toEqual([["Latewren", 0, 3, 0], ["Chaser", 2, 2, 2], ["Wave", 2, 3, 0]]);
    expect(f.rows[1].cells).toEqual([null, { you: false, others: ["Wave"] }]);
  });

  it("only sends you after pages that aren't a rival's own", () => {
    expect(f.missing.map((p) => p.url)).toEqual([list.url]);
    expect(f.pages).toEqual({ found: 2, read: 2, lists: 1, you: 0 });
    expect(f.hosts.find((h) => h.host === "chaserhq.com")?.whose).toBe("Chaser");
  });

  it("calls a near tie a draw, and puts the one named first most often in front", () => {
    const t = (brand: string, named: number, first: number) => ({ brand, you: false, named, first, of: 60 });
    expect(leaders([t("A", 36, 4), t("B", 35, 17), t("C", 20, 20)]).map((x) => x.brand)).toEqual(["B", "A"]);
    expect(leaders([t("A", 0, 0)])).toEqual([]);
  });

  it("notices a rival that only the searching AIs name", () => {
    const qs = Array.from({ length: 12 }, (_, i) => `Question ${i}?`);
    const wide = { ...brief, groups: [{ name: "Looking", questions: qs }] };
    const all = qs.flatMap((question, i) => [answer({ question, text: "Wave" }), ...(i < 4 ? [answer({ question, engine: "open-search", text: "Chaser" })] : [])]);
    expect(findings(wide, all, []).foundOnly).toMatchObject({ brand: "Chaser", searched: { named: 4, of: 4 }, memory: { named: 0, of: 12 } });
    expect(f.foundOnly).toBeNull();
  });

  it("knows a comparison from a product's own page", () => {
    expect(isList({ url: "https://a.com/chaser-competitors", title: "" })).toBe(true);
    expect(isList({ url: "https://a.com/x", title: "7 Best Chaser Alternatives" })).toBe(true);
    expect(isList({ url: "https://a.com/features/payment-reminders", title: "Payment reminders that work with QuickBooks" })).toBe(false);
  });

  it("gives no advice without a finding behind it", () => {
    expect(f.actions).toHaveLength(4);
    const quiet = findings(brief, [answer({ text: "Just call them." })], []);
    expect(quiet.actions.map((a) => a.title)).toEqual(["Ask the same questions again in 30 days"]);
  });

  it("reads the pages found most often first", () => {
    const more = [...answers, answer({ pages: [{ url: "https://x.com/", title: "" }] }), answer({ pages: [{ ...list, title: "" }] })];
    expect(pagesWorthReading(more)[0]).toEqual(list);
  });

  it("tells whoever writes the brief who else keeps coming up", () => {
    const three = [1, 2, 3].map(() => answer({ text: "**Upflow** and **Chaser** and **short answer**\n| Paidnice | good |" }));
    expect(othersNamed(three, [brief.you, ...brief.rivals])).toEqual([{ name: "Upflow", answers: 3 }, { name: "Paidnice", answers: 3 }]);
  });

  it("draws a page with the numbers in it, and nothing an AI wrote as code", () => {
    const html = reportHtml({ ...brief, sample: "Made up." }, findings(brief, [...answers, answer({ question: "Alternatives to Chaser?", engine: "open-search", text: "<img src=x onerror=alert(1)> Wave is the one that suits a small team that wants something free." })], reads));
    expect(html).toContain("0 of 4");
    expect(html).toContain("This is a sample.");
    expect(html).not.toContain("<img");
    expect(html).not.toMatch(/undefined|NaN|\[object/);
    expect(html).not.toMatch(/ChatGPT recommends|guarantee/i);
  });
});
