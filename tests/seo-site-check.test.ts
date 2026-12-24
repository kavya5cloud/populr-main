import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { byRule, countOf, googlePreview, judge, readOne, readPage, readSite, reportText, RULES, SiteCheckError, type Getter, type Report } from "@/lib/seo/site-check";
import { needsFix, readPage as readForAutopilot } from "@/lib/seo/autopilot-suggest";
import { readSignals } from "@/lib/seo/audit";
import { handle } from "@/lib/mcp/server";
import { InMemoryAutopilotStore } from "@/lib/seo/autopilot-store";
import { candidatesFor, exactLine, fileFor, isWebProject, likelyLine, likelyPorts, locate, ownPorts, routesOf, startCommand, wrappersOf } from "../extensions/vscode/src/source";
import { fixPrompt, llmsTxtFor } from "../extensions/vscode/src/fix";
import { panelHtml } from "../extensions/vscode/src/panel";

// The whole-site check: in the editor extension, and behind the audit_site tool.

const DESC = "Fresh sourdough, birthday cakes and pastries, baked every morning in Pune and delivered across the city.";
type P = { title?: string | null; desc?: string | null; head?: string; body?: string; html?: string };
const page = ({ title = "Fresh bread and cakes in Pune", desc = DESC, head = "", body = "" }: P = {}) => `<!doctype html><html lang="en"><head>
${title === null ? "" : `<title>${title}</title>`}${desc === null ? "" : `<meta name="description" content="${desc}">`}
<meta name="viewport" content="width=device-width"><meta property="og:image" content="https://rao.example/og.png">${head}</head>
<body><h1>Rao's Bakery</h1><p>We bake bread, cakes and pastries every morning, and we deliver them to your door before breakfast.</p>${body}</body></html>`;
const ld = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Bakery","name":"Rao's"}</script>`;
const canon = (p: string) => `<link rel="canonical" href="https://rao.example${p}">`;

type Files = Record<string, string | { status?: number; text?: string; to?: string; type?: string; robotsTag?: string }>;
const site = (files: Files, asked: string[] = []): Getter => async (url) => {
  const u = new URL(url);
  asked.push(u.pathname);
  const f = files[u.pathname];
  if (f === undefined) return { url, status: 404, text: "<html><body>Not found</body></html>", type: "text/html" };
  if (typeof f === "string") return { url, status: 200, text: f, type: f.trimStart().startsWith("<!doctype") || f.trimStart().startsWith("<html") ? "text/html" : "text/plain" };
  if (f.to) { const t = files[f.to]; return { url: u.origin + f.to, status: 200, text: typeof t === "string" ? t : "", type: "text/html" }; }
  return { url, status: f.status ?? 200, text: f.text ?? "", type: f.type ?? "text/html", robotsTag: f.robotsTag };
};
const whole: Files = {
  "/robots.txt": "User-agent: *\nAllow: /\nSitemap: https://rao.example/sitemap.xml",
  "/llms.txt": "# Rao's Bakery\n\n> Bread in Pune.",
  "/sitemap.xml": { type: "application/xml", text: `<?xml version="1.0"?><urlset><url><loc>https://rao.example/</loc></url><url><loc>https://rao.example/cakes</loc></url></urlset>` },
  "/": page({ head: ld + canon("/"), body: `<a href="/cakes">Cakes</a>` }),
  "/cakes": page({ title: "Birthday cakes, made to order in Pune", desc: DESC.replace("Fresh", "Soft"), head: canon("/cakes") }),
};
const check = async (files: Files, start = "http://localhost:3000/", ignore: string[] = []): Promise<Report> => judge(await readSite(start, site(files)), { ignore });
const rules = (r: Report, p?: string | null) => r.problems.filter((x) => p === undefined || x.path === p).map((x) => x.rule);

describe("reading a page", () => {
  it("reads attributes with the quote they opened with, and every way of writing a character", () => {
    const p = readPage(`<html lang=en><head><title>Rao&#x27;s &amp; Sons</title><meta content='The "best" bread' name=description><meta property="og:title" content="We're open"></head></html>`, "https://x.example/");
    expect(p).toMatchObject({ title: "Rao's & Sons", description: 'The "best" bread', ogTitle: "We're open", lang: "en" });
  });
  it("isn't confused by drawings, comments, code or a > inside a class", () => {
    const p = readPage(`<html><head><!-- <title>Old</title> --><title>Real</title></head><body><svg><title>Icon</title></svg><script>var a = "<h1>no</h1>"</script><h1 class="[&>svg]:w-4">Yes</h1><img class="[&>a]:b" src="/a.png" alt></body></html>`, "https://x.example/");
    expect(p).toMatchObject({ title: "Real", h1: ["Yes"], imagesWithoutAlt: [], images: 1 });
  });
  it("counts alt=\"\" as a decision, and only a missing alt as a problem", () => {
    expect(readPage(`<img src="/a.png" alt=""><img src="/b.png"><img src="/c.png" role="presentation">`, "https://x.example/").imagesWithoutAlt).toEqual(["/b.png"]);
  });
  it("knows a page with nothing in it until JavaScript runs", () => {
    expect(readPage(`<html><body><div id="root"></div><script src="/main.js"></script></body></html>`, "https://x.example/").clientOnly).toBe(true);
    expect(readPage(page(), "https://x.example/").clientOnly).toBe(false);
  });
  it("says what's wrong with structured data", () => {
    expect(readPage(`<script type="application/ld+json">{"@type": "Bakery",}</script>`, "https://x.example/").ldErrors[0]).toMatch(/isn't valid JSON/);
    expect(readPage(ld, "https://x.example/")).toMatchObject({ ldTypes: ["Bakery"], ldErrors: [] });
  });
  it("shows a title the way Google would", () => {
    expect(googlePreview({ title: "Short", description: null, text: "The page's first words" })).toEqual({ title: "Short", description: "The page's first words", borrowed: true });
    expect(googlePreview({ title: "A title that goes on for a very long time and says far more than anyone could need", description: DESC, text: "" }).title).toMatch(/ …$/);
  });
});

describe("reading a site", () => {
  it("finds nothing to fix on a site that's in order", async () => {
    const r = await check(whole);
    expect(r.problems).toEqual([]);
    expect(r.checks.passed).toBe(r.checks.run);
    expect(r).toMatchObject({ local: true, publicOrigin: "https://rao.example" });
    expect(r.pages.map((p) => p.path)).toEqual(["/", "/cakes"]);
  });
  it("uses the sitemap's public addresses as pages of the local site", async () => {
    const asked: string[] = [];
    await readSite("http://localhost:3000/", site({ ...whole, "/": page({ head: ld }) }, asked));
    expect(asked).toContain("/cakes");
  });
  it("never leaves the site, and skips files, APIs and pages robots.txt keeps out", async () => {
    const asked: string[] = [];
    await readSite("https://rao.example/", site({ ...whole, "/robots.txt": "User-agent: *\nDisallow: /admin", "/": page({ body: `<a href="https://other.example/x">x</a><a href="/api/me">a</a><a href="/menu.pdf">m</a><a href="/admin">b</a><a href="mailto:a@b.c">c</a>` }) }, asked));
    expect(asked.some((p) => ["/x", "/api/me", "/menu.pdf", "/admin"].includes(p))).toBe(false);
  });
  it("reads no more pages than it's allowed, and takes turns between sections", async () => {
    const many: Files = { "/": page({ body: Array.from({ length: 40 }, (_, i) => `<a href="/blog/${i}">b</a>`).join("") + `<a href="/shop/one">s</a><a href="/about">a</a>` }), "/about": page(), "/shop/one": page() };
    for (let i = 0; i < 40; i++) many[`/blog/${i}`] = page();
    const s = await readSite("https://rao.example/", site(many), { maxPages: 8 });
    expect(s.pages).toHaveLength(8);
    expect(s.pages.map((p) => p.path)).toEqual(expect.arrayContaining(["/about", "/shop/one"]));
    expect(s.unread).toBeGreaterThan(30);
  });
  it("stops when asked, and still reports what it read", async () => {
    let n = 0;
    const s = await readSite("https://rao.example/", site(whole), { onPage: () => { n++; }, stopped: () => n >= 1 });
    expect(s.pages).toHaveLength(1);
  });
  it("says so when nothing answers, or it isn't a web page", async () => {
    await expect(readSite("http://localhost:9/", async () => null)).rejects.toBeInstanceOf(SiteCheckError);
    await expect(readSite("http://localhost:9/", async (url) => ({ url, status: 200, text: "{}", type: "application/json" }))).rejects.toBeInstanceOf(SiteCheckError);
  });
});

describe("what counts as a problem", () => {
  it("finds the serious ones", async () => {
    const r = await check({
      ...whole,
      "/": page({ title: null, head: ld + canon("/"), body: `<a href="/gone">x</a><a href="/app">y</a><a href="/cakes">z</a>` }),
      "/app": `<!doctype html><html lang="en"><head><title>The app you order from</title><meta name="viewport" content="x"></head><body><div id="root"></div><script src="/a.js"></script></body></html>`,
    });
    expect(rules(r, "/")).toContain("title-missing");
    expect(rules(r, "/app")).toContain("client-only");
    // A blank page isn't also nagged about its headings.
    expect(rules(r, "/app")).not.toContain("h1-missing");
    const gone = r.problems.find((p) => p.rule === "page-broken")!;
    expect(gone).toMatchObject({ path: "/gone", severity: "error" });
    expect(gone.found).toContain("Linked from /");
  });
  it("names the page that has a title first, not both", async () => {
    const r = await check({ ...whole, "/cakes": page({ head: canon("/cakes") }) });
    expect(r.problems.map((p) => [p.rule, p.path])).toEqual([["title-duplicate", "/cakes"], ["description-duplicate", "/cakes"]]);
    expect(r.problems[0].found).toContain("/");
  });
  it("leaves a noindex page alone, except the home page", async () => {
    const hidden = `<meta name="robots" content="noindex">`;
    const inner = await check({ ...whole, "/thanks": page({ title: null, head: hidden }), "/": page({ head: ld + canon("/"), body: `<a href="/thanks">t</a><a href="/cakes">c</a>` }) });
    expect(inner.problems.map((p) => [p.rule, p.severity])).toEqual([["noindex", "tip"]]);
    const home = await check({ ...whole, "/": page({ head: hidden }) });
    expect(home.problems.find((p) => p.path === "/")).toMatchObject({ rule: "noindex", severity: "error" });
    const header = await check({ ...whole, "/cakes": { text: page(), robotsTag: "noindex" } });
    expect(rules(header, "/cakes")).toEqual(["noindex"]);
    expect(rules(header, null)).toEqual(["sitemap-wrong"]);
  });
  it("doesn't judge a page that sends people elsewhere, by address or by meta refresh", async () => {
    const r = await check({ ...whole, "/": page({ head: ld + canon("/"), body: `<a href="/old">o</a><a href="/go">g</a><a href="/cakes">c</a>` }), "/old": { to: "/cakes" }, "/go": `<!doctype html><html><head><meta http-equiv="refresh" content="0; url=https://x.example/"></head></html>` });
    expect(r.problems).toEqual([]);
    expect(r.pages.find((p) => p.path === "/old")?.redirectedTo).toBe("/cakes");
  });
  it("skips pages behind a login", async () => {
    const r = await check({ ...whole, "/": page({ head: ld + canon("/"), body: `<a href="/team">t</a><a href="/cakes">c</a>` }), "/team": { status: 401, text: "<html></html>" } });
    expect(r.problems).toEqual([]);
  });
  it("expects localhost on this machine, and never on a live site", async () => {
    const files = { ...whole, "/cakes": page({ title: "Birthday cakes, made to order in Pune", desc: DESC.replace("Fresh", "Soft"), head: `<link rel="canonical" href="http://localhost:3000/cakes">` }) };
    expect(rules(await check(files))).toEqual([]);
    expect(rules(await check(files, "https://rao.example/"))).toEqual(["canonical-local"]);
  });
  it("tells blocking Google from blocking AI answers from blocking training, which is fine", async () => {
    expect(rules(await check({ ...whole, "/robots.txt": "User-agent: *\nDisallow: /" }), null)).toEqual(["robots-blocks-site"]);
    const ai = await check({ ...whole, "/robots.txt": "User-agent: PerplexityBot\nDisallow: /" });
    expect(ai.problems).toHaveLength(1);
    expect(ai.problems[0]).toMatchObject({ rule: "robots-blocks-ai", severity: "warning" });
    expect(rules(await check({ ...whole, "/robots.txt": "User-agent: GPTBot\nDisallow: /" }))).toEqual([]);
  });
  it("doesn't take a site that answers everything with its home page for one with a robots.txt", async () => {
    const r = await check({ "/": page({ head: ld + canon("/") }), "/robots.txt": page(), "/llms.txt": page(), "/sitemap.xml": page() });
    expect(r.files).toMatchObject({ robots: null, llms: false, sitemap: { found: false } });
    expect(rules(r, null)).toEqual(["sitemap-missing", "llms-missing"]);
  });
  it("leaves alone a title or description that's only close to the limit", async () => {
    const r = await check({ ...whole, "/cakes": page({ title: "Birthday cakes made to order in Pune, delivered today", desc: "x".repeat(12) + " " + "Soft bread and birthday cakes for every kind of party, made to order. ".repeat(2), head: canon("/cakes") }) });
    expect(r.problems).toEqual([]);
  });
  it("counts what it looked at, and doesn't count what was turned off", async () => {
    const bad = { ...whole, "/cakes": page({ title: "Birthday cakes, made to order in Pune", desc: null, head: canon("/cakes") }) };
    const r = await check(bad), off = await check(bad, undefined, ["description-missing"]);
    expect(r.checks.run - r.checks.passed).toBe(1);
    expect(off.problems).toEqual([]);
    expect(off.checks.run).toBe(r.checks.run - 2);
  });
  it("has a plain label for every rule, and never a dash to join two thoughts", async () => {
    const r = await check({ "/": `<html><body><a href="/x">x</a><img src="/a.png"></body></html>` });
    expect(r.problems.length).toBeGreaterThan(8);
    for (const p of r.problems) expect([p.label, p.found, p.why, p.fix].join(" ")).not.toMatch(/—|undefined|null/);
    for (const [id, v] of Object.entries(RULES)) expect(v.label.length, id).toBeGreaterThan(5);
  });
});

describe("a description with an apostrophe", () => {
  const html = `<html><head><title>Fresh bread and cakes in Pune, baked daily</title><meta name="description" content="We're a family bakery in Pune. Fresh sourdough, birthday cakes and pastries, baked every morning."></head><body><h1>Hi</h1></body></html>`;
  it("is read to the end, so automatic mode doesn't replace a good one", () => {
    expect(readForAutopilot(html).description).toMatch(/^We're a family bakery.*morning\.$/);
    expect(needsFix(readForAutopilot(html))).toBeNull();
    expect(readSignals(html).signals.find((s) => s.label === "Meta description")?.verdict).toBe("pass");
  });
  it("matches what was approved, however the page writes it", () => {
    expect(readForAutopilot(`<title>Rao&#x27;s Bakery</title><meta content="Rao&#x27;s &amp; Sons" name="description">`)).toMatchObject({ title: "Rao's Bakery", description: "Rao's & Sons" });
  });
});

describe("audit_site", () => {
  const call = (url: string) => handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "audit_site", arguments: { url } } }, "ws", { autopilot: new InMemoryAutopilotStore(), fetchPage: async (u) => { const g = await site(whole)(u); if (!g || g.status >= 400) throw new Error("no"); return g.text; } });
  it("reads the site and gives an agent the problems", async () => {
    const r = (await call("https://rao.example/")) as { result: { isError: boolean; content: { text: string }[]; structuredContent: { pagesRead: number } } };
    expect(r.result.isError).toBe(false);
    expect(r.result.content[0].text).toContain("Checked 2 pages of https://rao.example");
    expect(r.result.structuredContent.pagesRead).toBe(2);
  });
  it("answers a bad address with a message", async () => {
    expect(((await call("rao.example")) as { result: { isError: boolean } }).result.isError).toBe(true);
  });
});

describe("finding the file behind a page", () => {
  it("knows the routing of each framework", () => {
    const at = (files: string[], p: string, roots?: string[]) => fileFor(p, routesOf(files, roots));
    const next = ["app/page.tsx", "app/(shop)/cakes/page.tsx", "app/blog/[slug]/page.tsx", "app/blog/new/page.tsx", "app/docs/[[...all]]/page.tsx", "app/app/keys/page.tsx", "app/api/x/route.ts"];
    expect(at(next, "/")).toBe("app/page.tsx");
    expect(at(next, "/cakes")).toBe("app/(shop)/cakes/page.tsx");
    expect(at(next, "/blog/hello")).toBe("app/blog/[slug]/page.tsx");
    expect(at(next, "/blog/new")).toBe("app/blog/new/page.tsx");
    expect(at(next, "/docs/a/b")).toBe("app/docs/[[...all]]/page.tsx");
    expect(at(next, "/app/keys")).toBe("app/app/keys/page.tsx");
    expect(at(next, "/nowhere/at/all")).toBeNull();
    expect(at(["src/pages/index.astro", "src/pages/blog/[id].astro", "src/pages/rss.xml.js"], "/blog/3")).toBe("src/pages/blog/[id].astro");
    expect(at(["src/routes/+page.svelte", "src/routes/(site)/menu/+page.svelte"], "/menu")).toBe("src/routes/(site)/menu/+page.svelte");
    expect(at(["pages/index.vue", "pages/cakes/index.vue"], "/cakes")).toBe("pages/cakes/index.vue");
    expect(at(["app/routes/_index.tsx", "app/routes/cakes.$id.tsx", "app/routes/_shop.menu.tsx"], "/cakes/9")).toBe("app/routes/cakes.$id.tsx");
    expect(at(["app/routes/_index.tsx", "app/routes/_shop.menu.tsx"], "/menu")).toBe("app/routes/_shop.menu.tsx");
    expect(at(["index.html", "about.html", "menu/index.html"], "/about")).toBe("about.html");
    expect(at(["index.html", "about.html", "menu/index.html"], "/menu")).toBe("menu/index.html");
    expect(at(["apps/web/app/page.tsx", "apps/web/app/about/page.tsx"], "/about", ["", "apps/web"])).toBe("apps/web/app/about/page.tsx");
  });
  it("looks in the page, then its layouts, and the other way round for the document itself", () => {
    const files = ["app/layout.tsx", "app/blog/layout.tsx", "app/blog/[slug]/page.tsx", "app/shop/layout.tsx"];
    expect(wrappersOf("app/blog/[slug]/page.tsx", files)).toEqual(["app/blog/layout.tsx", "app/layout.tsx"]);
    const p = { severity: "error" as const, label: "", path: "/blog/a", found: "", why: "", fix: "" };
    expect(candidatesFor({ ...p, rule: "title-long" }, routesOf(files), files)[0]).toBe("app/blog/[slug]/page.tsx");
    expect(candidatesFor({ ...p, rule: "lang-missing" }, routesOf(files), files)[0]).toBe("app/layout.tsx");
  });
  it("finds the line by the words that were on the page", async () => {
    const p = { rule: "title-long" as const, severity: "warning" as const, label: "", path: "/", found: "", why: "", fix: "", clue: "Rao's bread and cakes | Rao's Bakery" };
    const src = `import x from "y";\n\nexport const metadata = {\n  title: "Rao's bread and cakes",\n};`;
    expect(exactLine(p, src)).toBe(3);
    expect(likelyLine(p, src)).toBe(3);
    expect(likelyLine({ ...p, rule: "og-image-relative", clue: "/nope.png" }, "nothing here")).toBeNull();
    // Not a comment, not a heading that happens to say the same, not the "not found" branch.
    const page = `const items = [{ t: "Rao's bread and cakes" }];\n// title: "Rao's bread and cakes"\nexport async function generateMetadata() {\n  if (!guide) return { title: "Not found" };\n  return {\n    title: guide.title,\n  };\n}`;
    expect(exactLine(p, page)).toBeNull();
    expect(likelyLine(p, page)).toBe(5);
    expect(likelyLine(p, `import x from "y";\n<Card title="Hello" />`)).toBeNull();
    const files = ["app/page.tsx", "app/layout.tsx"];
    expect(await locate(p, routesOf(files), files, async (f) => (f === "app/layout.tsx" ? src : "export default 1"))).toEqual({ file: "app/layout.tsx", line: 3 });
  });
  it("puts a page's own title in its own file, even when the layout is where the words are", async () => {
    const files = ["app/about/page.tsx", "app/layout.tsx"], routes = routesOf(files);
    const src: Record<string, string> = { "app/about/page.tsx": "export default function About() {}", "app/layout.tsx": `export const metadata = {\n  title: "Rao's Bakery in Pune",\n};` };
    const p = { severity: "warning" as const, label: "", path: "/about", found: "", why: "", fix: "", clue: "Rao's Bakery in Pune" };
    const at = (rule: "title-duplicate" | "title-long" | "og-image-missing") => locate({ ...p, rule, ...(rule === "og-image-missing" ? { clue: undefined } : {}) }, routes, files, async (f) => src[f]);
    expect(await at("title-duplicate")).toEqual({ file: "app/about/page.tsx", line: 0 });
    expect(await at("title-long")).toEqual({ file: "app/layout.tsx", line: 1 });
    expect(await at("og-image-missing")).toEqual({ file: "app/layout.tsx", line: 0 });
  });
  it("never blames one plain HTML page for another", async () => {
    const files = ["index.html", "cakes.html"], routes = routesOf(files);
    const src: Record<string, string> = { "index.html": `<html>\n<head>\n<meta property="og:title" content="Rao's">\n</head>`, "cakes.html": `<html lang="en">\n<head>\n<title>Cakes</title>\n</head>` };
    const p = { severity: "warning" as const, label: "", path: "/cakes", found: "", why: "", fix: "" };
    for (const rule of ["og-image-missing", "viewport-missing", "description-missing", "canonical-missing"] as const) expect((await locate({ ...p, rule }, routes, files, async (f) => src[f]))?.file, rule).toBe("cakes.html");
  });
  it("finds a picture or a broken link in a shared component", async () => {
    const files = ["app/page.tsx", "components/Card.tsx", "components/Header.tsx"], routes = routesOf(files);
    const src: Record<string, string> = { "app/page.tsx": "<Card />", "components/Card.tsx": `<div>\n<Image src="/photos/loaf.jpg" />`, "components/Header.tsx": `<a href="/order">Order</a>` };
    const p = { severity: "warning" as const, label: "", path: "/", found: "", why: "", fix: "" };
    expect(await locate({ ...p, rule: "image-alt", clue: "/_next/image?url=%2Fphotos%2Floaf.jpg&w=640&q=75" }, routes, files, async (f) => src[f])).toEqual({ file: "components/Card.tsx", line: 1 });
    expect(await locate({ ...p, rule: "page-broken", path: "/order", clue: "/order", linkedFrom: "/" }, routes, files, async (f) => src[f])).toEqual({ file: "components/Header.tsx", line: 0 });
  });
  it("sends a broken link to the page it's on, and says nothing when it can't find it", async () => {
    const files = ["app/page.tsx", "app/layout.tsx"], routes = routesOf(files);
    const p = { rule: "page-broken" as const, severity: "error" as const, label: "", path: "/order", found: "", why: "", fix: "", clue: "/order", linkedFrom: "/" };
    expect(await locate(p, routes, files, async (f) => (f === "app/page.tsx" ? `<h1>Hi</h1>\n<a href="/order">Order</a>` : ""))).toEqual({ file: "app/page.tsx", line: 1 });
    expect(await locate(p, routes, files, async () => "nothing")).toBeNull();
  });
  it("guesses where the site is running, the project's own port first", () => {
    expect(ownPorts([{ scripts: { dev: "next dev" }, dependencies: { next: "16" } }])).toEqual([3000]);
    expect(likelyPorts([{ dependencies: { next: "16" } }])).toContain(3011);
    expect(likelyPorts([{ scripts: { dev: "next dev -p 3011" }, dependencies: { next: "16" } }]).slice(0, 2)).toEqual([3011, 3000]);
    expect(likelyPorts([{ devDependencies: { astro: "5" } }])[0]).toBe(4321);
    expect(startCommand({ scripts: { dev: "next dev" } }, ["pnpm-lock.yaml"])).toBe("pnpm dev");
    expect(startCommand({ scripts: { start: "x" } }, [])).toBe("npm run start");
    expect(startCommand({ scripts: { test: "x" } }, [])).toBeNull();
    expect(isWebProject({ dependencies: { express: "5" } })).toBe(false);
  });
});

describe("handing it to the editor's AI", () => {
  it("names each page and file, and what not to do", async () => {
    const r = await check({ ...whole, "/cakes": page({ title: "Birthday cakes, made to order in Pune", desc: null, head: canon("/cakes") }) });
    const text = fixPrompt(r, r.problems, () => "app/cakes/page.tsx:4");
    expect(text).toContain("/cakes in app/cakes/page.tsx:4: The page has no description");
    expect(text).toMatch(/no made-up numbers/);
    expect(text).toMatch(/don't need any Populr tool/);
  });
  it("stays a sensible length on a site with hundreds of problems", async () => {
    const many: Files = { "/": page({ head: ld, body: Array.from({ length: 200 }, (_, i) => `<a href="/p${i}">x</a>`).join("") }) };
    for (let i = 0; i < 200; i++) many[`/p${i}`] = `<html><body><h1>${i}</h1></body></html>`;
    const r = judge(await readSite("http://localhost:3000/", site(many), { maxPages: 201 }));
    expect(countOf(r, "error")).toBeGreaterThan(300);
    expect(fixPrompt(r, r.problems, () => null).length).toBeLessThan(9000);
    expect(reportText(r).length).toBeLessThan(20000);
    expect(byRule(r.problems).length).toBeLessThan(20);
  });
  it("writes llms.txt in the site's own words, with public addresses", async () => {
    const r = await check(whole);
    const text = llmsTxtFor(r, r.publicOrigin!);
    expect(text).toContain("](https://rao.example/cakes)");
    expect(text).not.toContain("localhost");
    expect(text).toContain(`> ${DESC}`);
    // A page titled only with the brand is listed by what its address says.
    const plain = await check({ ...whole, "/cakes": page({ title: "Rao's Bakery", head: canon("/cakes") }), "/": page({ title: "Bread in Pune | Rao's Bakery", head: ld, body: `<a href="/cakes">c</a>` }) });
    expect(llmsTxtFor(plain, "https://rao.example")).toMatch(/^# Rao's Bakery\n[\s\S]*- \[Cakes\]\(https:\/\/rao\.example\/cakes\)/);
  });
  it("reads one page again after it's fixed", async () => {
    const files: Files = { ...whole, "/cakes": page({ title: null }) };
    const s = await readSite("http://localhost:3000/", site(files));
    files["/cakes"] = page({ title: "Birthday cakes, made to order in Pune" });
    expect((await readOne(s, "/cakes", site(files)))?.title).toBe("Birthday cakes, made to order in Pune");
  });
});

describe("the report", () => {
  it("escapes everything that came from the site", async () => {
    const evil = `&lt;img src=x onerror=alert(1)&gt;`;
    const r = await check({ ...whole, "/": page({ title: evil, desc: `&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;`, body: `<p>${evil}</p>` }) });
    const html = panelHtml({ report: r, path: "/", where: () => "<b>x</b>", nonce: "n0nce", cspSource: "vscode-resource:", offerKeep: true });
    expect(html).not.toMatch(/<img src=x|<script>alert|<b>x<\/b>/);
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).toContain("script-src 'nonce-n0nce'");
  });
});

describe("the extension's checks", () => {
  const src = (f: string) => readFileSync(path.resolve(__dirname, "../extensions/vscode/src", f), "utf8");
  it("send nothing to Populr: only the site being checked is asked for anything", () => {
    for (const f of ["site.ts", "source.ts", "fix.ts", "panel.ts"]) expect(src(f).match(/https:\/\/www\.trypopulr\.in\S*/g) ?? [], f).toEqual(f === "site.ts" ? ["https://www.trypopulr.in/developers)\";"] : []);
  });
  it("run a command in the terminal only when it was picked, in a folder that's trusted", () => {
    expect(src("site.ts").match(/sendText\(/g)).toHaveLength(1);
    expect(src("site.ts")).toMatch(/isTrusted \? startCommand/);
  });
});
