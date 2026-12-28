import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { view } from "@/apps/mac/engine";
import { MAC_APP } from "@/lib/mac-app";
import { judge, readSite, RULES, type Getter } from "@/lib/seo/site-check";

const page = (title: string, body = "") => `<!doctype html><html lang="en"><head>${title ? `<title>${title}</title>` : ""}<meta name="viewport" content="width=device-width"></head><body><h1>Latewren</h1><p>Latewren connects to your invoicing tool, spots what's overdue and drafts a polite reminder for each customer.</p>${body}</body></html>`;
const pages: Record<string, string> = { "/": page("Latewren, get invoices paid on time", '<a href="/pricing">Pricing</a>'), "/pricing": page("") };
const get: Getter = async (url) => { const u = new URL(url); const text = pages[u.pathname]; return { url, status: text ? 200 : 404, text: text ?? "", type: "text/html" }; };

describe("the Mac app's report", async () => {
  const v = view(judge(await readSite("https://latewren.example", get, { maxPages: 10 })), null);

  it("says who each problem gets in the way of", () => {
    expect(v.groups.length).toBeGreaterThan(3);
    for (const g of v.groups) expect(g.readers.length, g.rule).toBeGreaterThan(0);
    expect(v.groups.find((g) => g.rule === "title-missing")?.readers).toEqual(["google", "ai", "share"]);
    expect(v.groups.find((g) => g.rule === "og-image-missing")?.readers).toEqual(["share"]);
    expect(v.groups.every((g) => g.rule in RULES)).toBe(true);
  });

  it("puts the most serious first, and counts what each page has", () => {
    const order = ["error", "warning", "tip"];
    const seen = v.groups.map((g) => order.indexOf(g.severity));
    expect(seen).toEqual([...seen].sort());
    expect(v.pages.find((p) => p.path === "/pricing")?.problems.some((p) => p.label === "No title")).toBe(true);
    expect(v.errors + v.warnings + v.tips).toBe(v.run - v.passed);
  });
});

describe("the download on /mac", () => {
  it("is a file that exists, or isn't offered at all", () => {
    if (MAC_APP.file === null) return;
    expect(MAC_APP.file).toMatch(/^\/downloads\/.+\.dmg$/);
    expect(existsSync(join(process.cwd(), "public", MAC_APP.file))).toBe(true);
  });
});
