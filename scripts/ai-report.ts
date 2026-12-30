// The paid "Does AI recommend you?" report, start to finish:
//
//   node --env-file=.env.local scripts/ai-report.ts <brief.json>          ask, read, draw
//   node --env-file=.env.local scripts/ai-report.ts <brief.json> --draw   draw again, asking nothing
//
// Every answer is saved as it arrives, so a run that hits a daily limit carries on from where
// it stopped the next time. Everything goes in ai-reports/<name>/, which git ignores: this
// repository is public and a brief says who a customer is worried about.
// scripts/ai-report/latewren.json is the brief for the made-up sample.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import { engine, type Engine } from "../lib/ai-report/engines.ts";
import { findings, pagesWorthReading } from "../lib/ai-report/findings.ts";
import { reportHtml } from "../lib/ai-report/page.ts";
import { briefProblems, names, othersNamed, questionsFor } from "../lib/ai-report/read.ts";
import type { Answer, Brief, PageRead } from "../lib/ai-report/types.ts";
import { safeFetchText } from "../lib/net/safe-fetch.ts";
import { parseRobots, verdictFor } from "../lib/tools/robots.ts";

const file = process.argv[2];
if (!file || file.startsWith("--")) { console.error("Which brief? node --env-file=.env.local scripts/ai-report.ts <brief.json>"); process.exit(1); }
const drawOnly = process.argv.includes("--draw");

const brief = JSON.parse(readFileSync(file, "utf8")) as Brief;
const wrong = briefProblems(brief);
for (const a of brief.ask) if (!engine(a.engine)) wrong.push(`There is no AI called "${a.engine}".`);
if (wrong.length) { console.error(wrong.join("\n")); process.exit(1); }

const dir = resolve("ai-reports", basename(file, ".json"));
mkdirSync(dir, { recursive: true });
const load = <T>(name: string, empty: T): T => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), "utf8")) : empty);
const save = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value, null, 1));

const answers = load<Answer[]>("answers.json", []);
const reads = load<PageRead[]>("pages.json", []);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Longest worth waiting for a limit to lift. Past this it's the day's limit, not the minute's. */
const WAIT_AT_MOST_S = 120;
class DayIsDone extends Error {}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  for (let turn = 1; ; turn++) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) })
      .catch((e) => { if (turn >= 3) throw e; return null; });
    if (r?.ok) return r.json();
    const wait = Number(r?.headers.get("retry-after")) || 15 * turn;
    if (r?.status === 429 && wait > WAIT_AT_MOST_S) { await r.body?.cancel(); throw new DayIsDone(`full for the next ${Math.ceil(wait / 60)} minutes`); }
    const said = r ? (await r.text()).replace(/\b(org|sk|gsk)[-_]\w+/g, "$1_…").slice(0, 300) : "no answer";
    if (turn >= 4 || (r && r.status !== 429 && r.status < 500)) throw new Error(`${r?.status ?? 0}: ${said}`);
    if (wait > 20) console.log(`  waiting ${wait}s: ${said.replace(/\s+/g, " ").slice(0, 140)}`);
    await sleep(wait * 1000);
  }
}

async function askAll(e: Engine, perGroup?: number) {
  const key = (process.env[e.env] || "").trim();
  if (!key) { console.log(`${e.name}: left out, ${e.env} isn't set.`); return; }
  const todo = questionsFor(brief, perGroup).filter((q) => !answers.some((a) => a.engine === e.id && a.question === q.question));
  let next = 0, failed = 0, stopped = "";
  async function worker() {
    while (next < todo.length && !stopped) {
      const q = todo[next++];
      try {
        const r = await e.ask(q.question, brief.country, key, post);
        if (!r.text.trim()) throw new Error("an empty answer");
        answers.push({ ...q, engine: e.id, ...r, at: new Date().toISOString() });
        save("answers.json", answers);
      } catch (err) {
        failed++;
        if (err instanceof DayIsDone) stopped = err.message;
        else console.log(`${e.name}: "${q.question}" failed, ${(err as Error).message}`);
        if (failed >= 5) stopped ||= `${failed} failures`;
      }
      await sleep(e.paceMs);
    }
  }
  await Promise.all(Array.from({ length: e.atOnce ?? 1 }, worker));
  const left = todo.filter((q) => !answers.some((a) => a.engine === e.id && a.question === q.question)).length;
  console.log(`${e.name}: ${todo.length - left} new answers${left ? `, ${left} still to ask${stopped ? ` (${stopped})` : ""}. Run this again to finish.` : "."}`);
}

// Asks the way any careful visitor does: robots.txt first, then the page once.
const AGENT = "Mozilla/5.0 (compatible; page-reader/1.0)";
async function readPage(url: string, title: string): Promise<PageRead> {
  const nothing = { url, title, names: null };
  try {
    const robots = await safeFetchText(new URL("/robots.txt", url).toString(), { headers: { "User-Agent": AGENT } }).catch(() => null);
    const u = new URL(url);
    if (robots?.status === 200 && !verdictFor(parseRobots(robots.text), "page-reader", u.pathname + u.search).allowed) return nothing;
    const r = await safeFetchText(url, { timeoutMs: 15_000, maxBytes: 3_000_000, headers: { "User-Agent": AGENT } });
    if (r.status !== 200) return nothing;
    const text = r.text.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#\d+;|&\w+;/g, " ").replace(/\s+/g, " ");
    if (text.length < 1_000) return nothing;
    const found = title || (r.text.match(/<title[^>]*>([^<]+)/i)?.[1] ?? "").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;|&#x27;/g, "'").trim();
    return { url, title: found, names: [brief.you, ...brief.rivals].filter((b) => names(text, b)).map((b) => b.name) };
  } catch {
    return nothing;
  }
}

if (!drawOnly) {
  await Promise.all(brief.ask.map((a) => askAll(engine(a.engine)!, a.perGroup)));
  // A rival added to the brief since makes every earlier read out of date, so pages are read each run.
  const todo = pagesWorthReading(answers);
  reads.length = 0;
  for (let i = 0; i < todo.length; i += 12) reads.push(...(await Promise.all(todo.slice(i, i + 12).map((p) => readPage(p.url, p.title)))));
  save("pages.json", reads);
  console.log(`Pages: read ${reads.filter((r) => r.names).length} of ${reads.length}.`);
}

if (!answers.length) { console.error("No answers yet, so there is nothing to draw."); process.exit(1); }
const others = othersNamed(answers, [brief.you, ...brief.rivals]).slice(0, 15);
if (others.length) console.log(`Also named often, and not in the brief: ${others.map((o) => `${o.name} (${o.answers})`).join(", ")}`);

const html = join(dir, "report.html"), pdf = join(dir, "report.pdf");
writeFileSync(html, reportHtml(brief, findings(brief, answers, reads)));

const chrome = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (!existsSync(chrome)) { console.log(`${html}\nNo Chrome here to make the PDF with. Open that page and print it.`); process.exit(0); }
const profile = mkdtempSync(join(tmpdir(), "ai-report-"));
try {
  await promisify(execFile)(chrome, ["--headless=new", "--disable-gpu", `--user-data-dir=${profile}`, "--no-pdf-header-footer", "--virtual-time-budget=10000", `--print-to-pdf=${pdf}`, `file://${html}`], { timeout: 90_000 });
} finally {
  rmSync(profile, { recursive: true, force: true });
}
console.log(pdf);
