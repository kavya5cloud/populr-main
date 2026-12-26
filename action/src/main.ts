import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { compare, count, MARK, reviewComment } from "../../lib/seo/compare";
import { fileGetter, webGetter } from "../../lib/seo/get-page";
import { judge, readOne, readSite, type Getter, type PageFacts, type Problem, type Report } from "../../lib/seo/site-check";
import { locate, routesOf, SOURCE_FILE } from "../../extensions/vscode/src/source";

// The pull request check. It runs in the project's own GitHub Actions, reads the pull request's
// version of the site and the live one, and says what the change does. It only ever reads the
// files that were checked out: nothing in them is run, unless the workflow gives a start command.

const AGENT = "PopulrSEO-PR/1 (+https://www.trypopulr.in/developers)";
const env = process.env;
const input = (name: string) => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
const say = (s: string) => console.log(s);
const field = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const prop = (s: string) => field(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

class Stop extends Error {}
type Event = {
  pull_request?: { number: number; head: { sha: string } };
  deployment?: { sha: string; environment?: string };
  deployment_status?: { environment_url?: string; target_url?: string; state?: string };
  repository?: { full_name: string };
  /** A commit status, which is how Netlify says a preview is up. */
  sha?: string; target_url?: string;
};

const event: Event = env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH) ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : {};
const repo = env.GITHUB_REPOSITORY ?? event.repository?.full_name ?? "";
const root = env.GITHUB_WORKSPACE ?? process.cwd();

async function github<T>(method: string, at: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  const r = await fetch(`${env.GITHUB_API_URL ?? "https://api.github.com"}${at}`, {
    method, signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${input("token")}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": AGENT, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, data: (await r.json().catch(() => null)) as T | null };
}

const web = (url: string) => { try { const u = new URL(/^https?:/i.test(url) ? url : `https://${url}`); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; } };

/** The project's files, for pointing at the one behind each problem. */
function projectFiles(): string[] {
  const out: string[] = [];
  const skip = /^(node_modules|\.next|\.nuxt|\.output|\.svelte-kit|\.astro|\.git|dist|build|out|coverage|vendor|\.vercel|\.netlify)$/;
  const walk = (dir: string, depth: number) => {
    if (depth > 12 || out.length > 12_000) return;
    for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      // Links aren't followed: they could lead out of the project.
      if (e.isDirectory()) { if (!skip.test(e.name)) walk(path.posix.join(dir, e.name), depth + 1); }
      else if (e.isFile() && (SOURCE_FILE.test(e.name) || /^(package\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(e.name))) out.push(path.posix.join(dir, e.name));
    }
  };
  try { walk("", 0); } catch { /* nothing was checked out */ }
  return out;
}

async function started(command: string, url: string): Promise<ChildProcess> {
  say(`Starting the site: ${command}`);
  const child = spawn(command, { shell: true, cwd: root, stdio: "inherit", detached: true, env: { ...env, INPUT_TOKEN: "", "INPUT_VERCEL-BYPASS": "" } });
  let ended = false;
  child.once("exit", () => { ended = true; });
  const get = webGetter({ agent: AGENT, timeoutMs: 10_000 });
  for (let i = 0; i < 120; i++) {
    const got = await get(url);
    if (got && got.status < 500) return child;
    if (ended) throw new Stop(`"${command}" stopped before the site was up. Its messages are above.`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  stop(child);
  throw new Stop(`Nothing answered at ${url} two minutes after "${command}".`);
}
const stop = (child: ChildProcess | null) => { if (child?.pid) try { process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ } };

/** The live site's version of the same pages, so only what this change does is counted. */
async function live(address: string, now: Report, max: number, ignore: string[]): Promise<Report | null> {
  const get = webGetter({ agent: AGENT, timeoutMs: 20_000 });
  try {
    const site = await readSite(address, get, { maxPages: max, budgetMs: 90_000 });
    const have = new Set(site.pages.map((p) => p.path));
    const more = now.pages.map((p) => p.path).filter((p) => !have.has(p)).slice(0, max);
    const pages: PageFacts[] = [...site.pages];
    for (let i = 0; i < more.length; i += 6) {
      for (const p of await Promise.all(more.slice(i, i + 6).map((m) => readOne(site, m, get)))) if (p && p.status < 400) pages.push(p);
    }
    return judge({ ...site, pages }, { ignore });
  } catch (e) { say(`The live site couldn't be read (${e instanceof Error ? e.message : "no answer"}), so everything found is listed.`); return null; }
}

async function pullNumber(): Promise<number | null> {
  if (event.pull_request) return event.pull_request.number;
  const sha = event.deployment?.sha ?? event.sha ?? env.GITHUB_SHA;
  if (!sha || !repo || !input("token")) return null;
  const { data } = await github<{ number: number; state: string }[]>("GET", `/repos/${repo}/commits/${sha}/pulls`);
  return Array.isArray(data) ? data.find((p) => p.state === "open")?.number ?? null : null;
}

/** One comment for each pull request, kept up to date instead of repeated. */
async function comment(pull: number, body: string): Promise<void> {
  for (let page = 1; page <= 5; page++) {
    const { data } = await github<{ id: number; body?: string; user?: { type?: string } }[]>("GET", `/repos/${repo}/issues/${pull}/comments?per_page=100&page=${page}`);
    const mine = Array.isArray(data) ? data.find((c) => c.user?.type === "Bot" && c.body?.startsWith(MARK)) : undefined;
    if (mine) { const r = await github("PATCH", `/repos/${repo}/issues/comments/${mine.id}`, { body }); if (r.status < 300) return; break; }
    if (!Array.isArray(data) || data.length < 100) break;
  }
  const r = await github("POST", `/repos/${repo}/issues/${pull}/comments`, { body });
  if (r.status === 403 || r.status === 404) say("GitHub didn't allow a comment here, which is normal for a pull request from a fork. The result is in this run's summary.");
  else if (r.status >= 300) say(`The comment wasn't left: GitHub answered ${r.status}.`);
}

async function main(): Promise<number> {
  const folder = input("folder");
  const max = Math.min(200, Math.max(1, Number(input("max-pages")) || 30));
  const ignore = input("ignore").split(/[\s,]+/).filter(Boolean);
  const failOn = input("fail-on") || "never";
  if (!/^(never|error|warning)$/.test(failOn)) throw new Stop(`fail-on is "${failOn}". Use never, error or warning.`);

  const posted = event.deployment_status?.environment_url || event.deployment_status?.target_url || event.target_url || "";
  const url = folder ? "http://localhost/" : web(input("url") || posted);
  if (!url) throw new Stop("There's no address to read. Set url, or folder for plain HTML files, or run this when a preview is up.");

  let child: ChildProcess | null = null;
  try {
    if (input("start")) child = await started(input("start"), url);
    const bypass = input("vercel-bypass");
    const base = folder ? path.posix.normalize(folder).replace(/^\.\/?$/, "").replace(/^\.\//, "").replace(/([^/])$/, "$1/") : "";
    if (folder && (path.isAbsolute(folder) || base.startsWith(".."))) throw new Stop("folder has to be inside the project.");
    const origin = new URL(url).origin;
    const plain = webGetter({ agent: AGENT, timeoutMs: 30_000, preview: true });
    const withKey = bypass ? webGetter({ agent: AGENT, timeoutMs: 30_000, preview: true, headers: { "x-vercel-protection-bypass": bypass } }) : plain;
    const get: Getter = folder
      ? fileGetter(base, (f) => readFile(path.join(root, f), "utf8").then((t) => t, () => null))
      // The bypass secret is sent to the preview and nowhere else.
      : (u) => (new URL(u).origin === origin ? withKey(u) : plain(u));

    const first = await get(url);
    if (first && (first.status === 401 || first.status === 403 || new URL(first.url).hostname === "vercel.com")) throw new Stop(`The preview at ${origin} asks for a sign-in, so it can't be read. On Vercel, turn on Protection Bypass for Automation and pass its secret as vercel-bypass.`);
    say(`Reading ${folder ? `the HTML files in ${folder}` : origin}`);
    const site = await readSite(url, get, { maxPages: max, local: true, budgetMs: 180_000, concurrency: 4 });
    const after = judge(site, { ignore });

    const wanted = input("live");
    const address = wanted.toLowerCase() === "none" ? null : web(wanted || after.publicOrigin || "");
    const before = address && new URL(address).origin !== origin ? await live(address, after, max, ignore) : null;

    const files = projectFiles();
    const routes = routesOf(files, files.filter((f) => /(^|\/)package\.json$/.test(f)).map((f) => f.replace(/\/?package\.json$/, "")));
    const cache = new Map<string, Promise<string | null>>();
    const read = (f: string) => { if (!cache.has(f)) cache.set(f, readFile(path.join(root, f), "utf8").then((t) => t, () => null)); return cache.get(f)!; };
    const d = before ? compare(before, after) : { added: after.problems, fixed: [] as Problem[] };
    const places = new Map<Problem, { file: string; line: number }>();
    for (const p of d.added.slice(0, 200)) { const at = await locate(p, routes, files, read); if (at) places.set(p, at); }
    const where = (p: Problem) => { const at = places.get(p); return at ? (at.line ? `${at.file}:${at.line + 1}` : at.file) : null; };

    const note = !before && address ? "The live site couldn't be read, so everything found is listed." : !before && !address && wanted.toLowerCase() !== "none" ? "There was no live address to compare with, so everything found is listed. Set live to compare." : undefined;
    const { headline, body, added } = reviewComment({ before, after, where, note });
    const real = added.filter((p) => p.severity !== "tip");
    say(`SEO check: ${headline}. ${after.checks.passed} of ${after.checks.run} checks pass on ${count(after.pages.length, "page")}.`);
    // At most ten marks on the code: more than that and nobody reads any.
    for (const p of real.filter((x) => places.has(x)).slice(0, 10)) {
      const at = places.get(p)!;
      say(`::warning file=${prop(at.file)},line=${at.line + 1},title=${prop(p.label)}::${field(`${p.path ?? "Whole site"}: ${p.found}. ${p.fix}`)}`);
    }
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, body + "\n");
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `added=${real.length}\nfixed=${d.fixed.length}\npassed=${after.checks.passed}\nrun=${after.checks.run}\n`);
    if (input("comment").toLowerCase() !== "false" && input("token") && repo) {
      const pull = await pullNumber();
      if (pull) await comment(pull, body); else say("There's no open pull request for this commit, so no comment was left.");
    }
    const bad = failOn === "never" ? [] : real.filter((p) => failOn === "warning" || p.severity === "error");
    if (bad.length) { say(`::error::${field(`${count(bad.length, "new problem")}: ${[...new Set(bad.map((p) => p.label))].join(", ")}`)}`); return 1; }
    return 0;
  } finally { stop(child); }
}

main().then((c) => process.exit(c), (e) => { say(`::error::${field(e instanceof Error ? e.message : String(e))}`); process.exit(1); });
