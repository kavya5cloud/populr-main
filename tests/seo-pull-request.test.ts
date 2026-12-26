import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { changeTable, code, compare, MARK, pullRequest, reviewComment } from "@/lib/seo/compare";
import { fileGetter } from "@/lib/seo/get-page";
import { judge, readSite, type Report } from "@/lib/seo/site-check";
import { changedFiles, commitOnly, createPull, freeBranch, parseRemote, PRIVATE, reviewUrl, runner, stateOf } from "../extensions/vscode/src/git";
import { previewOf, workflowFor } from "../extensions/vscode/src/workflow";

// Fixes as a pull request, and the check that runs on every pull request.

const made: string[] = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), "populr-pr-")); made.push(d); return d; };
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const DESC = "Fresh sourdough, birthday cakes and pastries, baked every morning in Pune and delivered across the city.";
const page = (title: string | null, desc: string | null = DESC, body = "") => `<!doctype html><html lang="en"><head>${title ? `<title>${title}</title>` : ""}${desc ? `<meta name="description" content="${desc}">` : ""}<meta name="viewport" content="width=device-width"></head><body><h1>Rao's Bakery</h1><p>We bake bread, cakes and pastries every morning, and deliver them to your door.</p>${body}</body></html>`;
const read = async (files: Record<string, string>, origin = "http://localhost/"): Promise<Report> => judge(await readSite(origin, fileGetter("", async (f) => files[f] ?? null), { local: true }));

describe("before and after", () => {
  it("says what was fixed, what's new and what people will see", async () => {
    const before = await read({ "index.html": page(null, DESC, `<a href="/cakes">Cakes</a>`), "cakes.html": page("Birthday cakes in Pune", null) });
    const after = await read({ "index.html": page("Fresh bread and cakes in Pune", DESC, `<a href="/cakes">Cakes</a>`), "cakes.html": page("Birthday cakes in Pune", null, `<img src="/a.png">`) });
    const d = compare(before, after);
    expect(d.fixed.map((p) => p.rule)).toContain("title-missing");
    expect(d.added.map((p) => p.rule)).toEqual(["image-alt"]);
    expect(d.left.map((p) => p.rule)).toContain("description-missing");
    expect(d.changes).toEqual([{ path: "/", what: "Title", before: null, after: "Fresh bread and cakes in Pune" }]);
    const pr = pullRequest(before, after);
    expect(pr.body).toContain("| `/` | Title | none | `Fresh bread and cakes in Pune` |");
    expect(pr.body).toContain("New, and worth a look");
  });
  it("doesn't call a problem fixed on a page it didn't read again", async () => {
    const before = await read({ "index.html": page("Fresh bread and cakes in Pune", DESC, `<a href="/cakes">Cakes</a>`), "cakes.html": page(null) });
    const after = await read({ "index.html": page("Fresh bread and cakes in Pune") });
    expect(compare(before, after).fixed.some((p) => p.path === "/cakes")).toBe(false);
  });
  it("text from a website can't ping, link or break out", () => {
    expect(code("hi `@kavya` | <img src=x>\n\n# big")).toBe("`hi '@kavya' \\| <img src=x> # big`");
    expect(changeTable([{ path: "/", what: "Title", before: null, after: "a|b" }])[2]).toBe("| `/` | Title | none | `a\\|b` |");
  });
  it("the comment is one GitHub accepts, however bad the site", async () => {
    const files: Record<string, string> = { "index.html": page("Fresh bread and cakes in Pune", DESC, Array.from({ length: 180 }, (_, i) => `<a href="/p${i}">x</a>`).join("")) };
    for (let i = 0; i < 180; i++) files[`p${i}.html`] = page(null, null, `<img src="/${"x".repeat(200)}.png">`);
    const after = judge(await readSite("http://localhost/", fileGetter("", async (f) => files[f] ?? null), { local: true, maxPages: 200 }));
    const c = reviewComment({ before: null, after });
    expect(c.body.startsWith(MARK)).toBe(true);
    expect(c.body.length).toBeLessThan(65_536);
    expect(c.headline).toMatch(/things to fix/);
  });
});

describe("files read from disk", () => {
  it("never leaves the folder", async () => {
    const asked: string[] = [];
    const get = fileGetter("", async (f) => { asked.push(f); return null; });
    await get("http://localhost/%2e%2e/secret.html"); await get("http://localhost/a%2f..%2f..%2fsecret"); await get("http://localhost/%zz");
    expect(asked.some((f) => f.includes(".."))).toBe(false);
  });
});

const sh = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const repo = () => {
  const dir = temp(), far = temp();
  sh(far, "init", "-q", "--bare", "-b", "main");
  sh(dir, "init", "-q", "-b", "main");
  sh(dir, "config", "user.name", "Test"); sh(dir, "config", "user.email", "test@example.com"); sh(dir, "config", "commit.gpgsign", "false");
  writeFileSync(path.join(dir, "index.html"), "one\n"); writeFileSync(path.join(dir, "notes.txt"), "one\n"); writeFileSync(path.join(dir, "old.html"), "one\n");
  sh(dir, "add", "."); sh(dir, "commit", "-qm", "first"); sh(dir, "remote", "add", "origin", far); sh(dir, "push", "-q", "-u", "origin", "main");
  return { dir, git: runner("git", dir) };
};

describe("committing the fixes", () => {
  it("takes only the picked files, and leaves other staged work staged", async () => {
    const { dir, git } = repo();
    writeFileSync(path.join(dir, "index.html"), "two\n");
    writeFileSync(path.join(dir, "notes.txt"), "half done\n"); sh(dir, "add", "notes.txt");
    mkdirSync(path.join(dir, "a b")); writeFileSync(path.join(dir, "a b", "[slug].html"), "new\n");
    rmSync(path.join(dir, "old.html"));
    writeFileSync(path.join(dir, ".env.local"), "SECRET=1\n");
    const all = await changedFiles(git);
    expect(all.map((c) => `${c.file}:${c.state}`).sort()).toEqual(["a b/[slug].html:new", "index.html:changed", "notes.txt:changed", "old.html:deleted"]);
    const state = await stateOf(git);
    expect(state).toMatchObject({ branch: "main", base: "main", remoteName: "origin", busy: false });
    const branch = await freeBranch(git, "2026-12-25");
    await commitOnly(git, all.filter((c) => c.file !== "notes.txt"), "Fix 2 SEO problems", branch);
    expect(sh(dir, "branch", "--show-current")).toBe("seo-fixes-2026-12-25");
    expect(sh(dir, "show", "--name-only", "--format=%s", "HEAD").split("\n").filter(Boolean)).toEqual(["Fix 2 SEO problems", "a b/[slug].html", "index.html", "old.html"]);
    expect(sh(dir, "diff", "--cached", "--name-only")).toBe("notes.txt");
    expect(await freeBranch(git, "2026-12-25")).toBe("seo-fixes-2026-12-25-2");
  });
  it("puts everything back when the commit is refused", async () => {
    const { dir, git } = repo();
    writeFileSync(path.join(dir, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'lint failed' >&2\nexit 1\n"); chmodSync(path.join(dir, ".git/hooks/pre-commit"), 0o755);
    writeFileSync(path.join(dir, "index.html"), "two\n"); writeFileSync(path.join(dir, "new.html"), "new\n");
    const was = sh(dir, "status", "--porcelain");
    await expect(commitOnly(git, await changedFiles(git), "Fix", "seo-fixes-x")).rejects.toThrow(/lint failed/);
    expect(sh(dir, "branch", "--format=%(refname:short)")).toBe("main");
    expect(sh(dir, "status", "--porcelain")).toBe(was);
    expect(readFileSync(path.join(dir, "index.html"), "utf8")).toBe("two\n");
  });
  it("sees a merge in progress", async () => {
    const { dir, git } = repo();
    sh(dir, "switch", "-qc", "other"); writeFileSync(path.join(dir, "index.html"), "x\n"); sh(dir, "commit", "-qam", "x");
    sh(dir, "switch", "-q", "main"); writeFileSync(path.join(dir, "index.html"), "y\n"); sh(dir, "commit", "-qam", "y");
    try { sh(dir, "merge", "other"); } catch { /* it conflicts, which is the point */ }
    expect((await stateOf(git)).busy).toBe(true);
  });
  it("never offers files with secrets in them", () => {
    for (const f of [".env", ".env.local", "app/.env.production", "groq_key.txt", "certs/site.pem", ".npmrc", "service-account.json", "api-key.json", "id_ed25519"]) expect(PRIVATE.test(f), f).toBe(true);
    for (const f of [".env.example", "app/keys/page.tsx", "keyboard.tsx", "app/page.tsx", "public/llms.txt", "monkey.txt"]) expect(PRIVATE.test(f), f).toBe(false);
  });
});

describe("where the pull request goes", () => {
  it("reads every usual kind of address", () => {
    for (const u of ["https://github.com/rao/bakery.git", "https://someone:pw@github.com/rao/bakery", "git@github.com:rao/bakery.git", "ssh://git@github.com:22/rao/bakery.git"]) expect(parseRemote("origin", u), u).toEqual({ name: "origin", host: "github.com", owner: "rao", repo: "bakery" });
    expect(parseRemote("origin", "git@gitlab.com:group/sub/site.git")).toMatchObject({ owner: "group/sub", repo: "site" });
    expect(parseRemote("origin", "/tmp/far")).toBeNull();
  });
  it("makes an address that isn't too long to open", () => {
    const r = parseRemote("origin", "git@github.com:rao/bakery.git")!;
    const u = new URL(reviewUrl(r, "main", "seo-fixes-1", "Fix 2 SEO problems", "line é\n".repeat(4000))!);
    expect(u.pathname).toBe("/rao/bakery/compare/main...seo-fixes-1");
    expect(u.toString().length).toBeLessThanOrEqual(7500);
    expect(reviewUrl(parseRemote("o", "git@gitlab.com:g/s.git")!, "main", "b", "t", "x")).toContain("merge_requests/new?");
    expect(reviewUrl(parseRemote("o", "git@code.example.com:g/s.git")!, "main", "b", "t", "x")).toBeNull();
  });
  it("asks GitHub, and passes on what it says", async () => {
    const r = parseRemote("origin", "git@github.com:rao/bakery.git")!;
    const asked: { url: string; init: RequestInit }[] = [];
    const reply = (status: number, body: unknown) => (async (url: string, init: RequestInit) => { asked.push({ url, init }); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
    expect(await createPull("t", r, { base: "main", head: "b", title: "x", body: "y" }, reply(201, { html_url: "https://github.com/rao/bakery/pull/7", number: 7 }))).toEqual({ url: "https://github.com/rao/bakery/pull/7", number: 7 });
    expect(asked[0].url).toBe("https://api.github.com/repos/rao/bakery/pulls");
    await expect(createPull("t", r, { base: "main", head: "b", title: "x", body: "y" }, reply(422, { message: "Validation Failed", errors: [{ message: "A pull request already exists for rao:b." }] }))).rejects.toThrow(/already exists/);
    await expect(createPull("t", r, { base: "main", head: "b", title: "x", body: "y" }, reply(201, { html_url: "https://evil.example/", number: 1 }))).rejects.toThrow();
  });
});

describe("the workflow it writes", () => {
  it("fits the project", () => {
    expect(previewOf(["vercel.json", "package.json"], true)).toBe("vercel");
    expect(previewOf(["netlify.toml", "package.json"], true)).toBe("netlify");
    expect(previewOf(["package.json"], true)).toBe("build");
    expect(previewOf(["docs/index.html"], false)).toBe("files");
    const pnpm = workflowFor("build", { files: ["pnpm-lock.yaml"], start: "preview", port: 4173 });
    expect(pnpm).toMatch(/version: 10[\s\S]*pnpm install --frozen-lockfile[\s\S]*pnpm build[\s\S]*start: pnpm preview\n\s+url: http:\/\/localhost:4173/);
    expect(workflowFor("build", { files: ["pnpm-lock.yaml"], pinned: true })).not.toContain("version: 10");
    expect(workflowFor("build", { files: ["bun.lock"] })).toMatch(/setup-bun@v2[\s\S]*bun run start/);
    expect(workflowFor("files", { files: [], folder: "docs" })).toContain("folder: docs");
    expect(workflowFor("vercel", { files: [] })).toContain("on: deployment_status");
    expect(workflowFor("netlify", { files: [] })).toMatch(/on: status[\s\S]*ref: \$\{\{ github\.event\.sha }}/);
  });
  it("gives a pull request's own code no power", () => {
    for (const k of ["vercel", "netlify", "build", "files"] as const) {
      const w = workflowFor(k, { files: [] });
      expect(w).not.toContain("pull_request_target"); expect(w).toContain("persist-credentials: false"); expect(w).toContain("contents: read"); expect(w).not.toContain("\t");
      // The two that run with the project's own permissions only read files: no install, build or start.
      if (k === "vercel" || k === "netlify") expect(w).not.toMatch(/- run:|start:/);
    }
  });
});

describe("the Mac app's report", () => {
  it("has everything the window shows, and what changed", async () => {
    const { view } = await import("../apps/mac/engine");
    const before = await read({ "index.html": page(null, DESC, `<a href="/cakes">Cakes</a>`), "cakes.html": page("Birthday cakes in Pune", null) });
    const after = await read({ "index.html": page("Fresh bread and cakes in Pune", DESC, `<a href="/cakes">Cakes</a>`), "cakes.html": page(null, null) });
    const v = view(after, before);
    expect(v.groups.map((g) => g.severity)).toEqual([...v.groups.map((g) => g.severity)].sort((a, b) => ["error", "warning", "tip"].indexOf(a) - ["error", "warning", "tip"].indexOf(b)));
    expect(v.changes).toMatchObject({ fixed: [{ label: "No title", paths: ["/"] }], added: [{ label: "No title", paths: ["/cakes"] }], fixedCount: 1, addedCount: 1 });
    expect(v.pages.find((p) => p.path === "/cakes")).toMatchObject({ googleTitle: "Untitled", hidden: null, image: null });
    expect(v.groups[0].prompt).toContain("/cakes");
    expect(view(after, null).changes).toBeNull();
    // A saved report from another address isn't compared with this one.
    expect(view(after, { ...before, origin: "https://other.example" }).changes).toBeNull();
  });
});
