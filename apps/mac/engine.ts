import { compare, type Change } from "../../lib/seo/compare";
import { address } from "../../lib/seo/get-page";
import { byRule, countOf, googlePreview, indexable, judge, readSite, reportText, SiteCheckError, type Getter, type Got, type Problem, type Report, type RuleId, type Severity } from "../../lib/seo/site-check";
import { fixPrompt } from "../../extensions/vscode/src/fix";

// The checker inside the Mac app: the same rules as the extension, the pull request check and
// the site. It runs in a hidden web view with no network of its own. Every page is fetched by
// the app, and nothing from a page is ever put on a page here: it's only read as text.

type Bridge = { webkit: { messageHandlers: { get: { postMessage(m: string): Promise<Got | null> }; progress: { postMessage(m: [number, number]): Promise<unknown> } } } };
const app = () => (globalThis as unknown as Bridge).webkit.messageHandlers;

// Who each problem gets in the way of. The app shows them as three readers of the same page.
type Reader = "google" | "ai" | "share";
const READERS: Record<RuleId, Reader[]> = {
  "page-broken": ["google", "ai", "share"], "client-only": ["google", "ai"], "noindex": ["google"],
  "title-missing": ["google", "ai", "share"], "title-long": ["google"], "title-short": ["google"], "title-duplicate": ["google"],
  "description-missing": ["google", "share"], "description-long": ["google"], "description-short": ["google"], "description-duplicate": ["google"],
  "h1-missing": ["google", "ai"], "h1-many": ["google"],
  "canonical-elsewhere": ["google"], "canonical-local": ["google"], "canonical-missing": ["google"],
  "lang-missing": ["google"], "viewport-missing": ["google"], "og-image-missing": ["share"], "og-image-relative": ["share"],
  "jsonld-broken": ["google", "ai"], "jsonld-missing": ["google", "ai"], "image-alt": ["google"],
  "robots-blocks-site": ["google", "ai"], "robots-blocks-ai": ["ai"],
  "sitemap-missing": ["google"], "sitemap-wrong": ["google"], "sitemap-incomplete": ["google"], "llms-missing": ["ai"],
};

const item = (p: Problem) => ({ path: p.path, found: p.found });
const groups = (r: Report, list: Problem[]) => byRule(list).map((g) => ({
  id: `${g.severity}:${g.rule}`, rule: g.rule, readers: READERS[g.rule], severity: g.severity, label: g.label, why: g.items[0].why, fix: g.items[0].fix,
  items: g.items.slice(0, 200).map(item), prompt: fixPrompt(r, g.items, () => null),
}));

export function view(r: Report, before: Report | null) {
  const d = before && before.origin === r.origin ? compare(before, r) : null;
  const order: Severity[] = ["error", "warning", "tip"];
  const names = (list: Problem[]) => byRule(list).map((g) => ({ label: g.label, paths: g.items.map((p) => p.path ?? "Whole site").slice(0, 20), severity: g.severity }));
  return {
    origin: r.origin, host: new URL(r.origin).host, local: r.local, unread: r.unread,
    passed: r.checks.passed, run: r.checks.run,
    errors: countOf(r, "error"), warnings: countOf(r, "warning"), tips: countOf(r, "tip"),
    groups: groups(r, [...r.problems].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity))),
    prompt: r.problems.length ? fixPrompt(r, r.problems, () => null) : "",
    text: reportText(r),
    pages: r.pages.map((p) => {
      const g = googlePreview(p);
      const abs = (u: string | null) => { try { return u ? new URL(u, p.url).toString() : null; } catch { return null; } };
      return {
        path: p.path, url: p.url, status: p.status, title: p.title,
        hidden: p.status >= 400 ? `This page answers with an error (${p.status}), so it can't be shown.` : p.redirectedTo ? `This page sends people to ${p.redirectedTo}.` : !indexable(p) ? "This page asks Google not to show it." : null,
        name: p.siteName ?? new URL(r.origin).host.replace(/^www\./, ""),
        googleTitle: g.title, googleText: g.description, borrowed: g.borrowed,
        shareTitle: p.ogTitle ?? p.title ?? new URL(r.origin).host, shareText: p.ogDescription ?? p.description ?? "", image: abs(p.ogImage),
        reads: p.clientOnly ? "" : p.text.slice(0, 600),
        problems: r.problems.filter((x) => x.path === p.path).map((x) => ({ severity: x.severity, label: x.label, found: x.found, fix: x.fix })),
      };
    }),
    changes: d && { fixed: names(d.fixed), added: names(d.added), fixedCount: d.fixed.length, addedCount: d.added.filter((p) => p.severity !== "tip").length, texts: d.changes.slice(0, 30) as Change[] },
  };
}

const populr = {
  address: (raw: string) => address(raw),
  async check(start: string, maxPages: number, last: string | null): Promise<string> {
    const get: Getter = (url) => app().get.postMessage(url);
    try {
      const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(start);
      const site = await readSite(start, get, { maxPages, concurrency: local ? 4 : 6, budgetMs: 120_000, onPage: (n, of) => void app().progress.postMessage([n, Math.min(of, maxPages)]) });
      const report = judge(site);
      let before: Report | null = null;
      try { before = last ? (JSON.parse(last) as Report) : null; } catch { /* start over */ }
      return JSON.stringify({ view: view(report, before), raw: JSON.stringify(report) });
    } catch (e) {
      return JSON.stringify({ error: e instanceof SiteCheckError ? e.message : "The site couldn't be read. Try again in a moment." });
    }
  },
};
(globalThis as unknown as { populr: typeof populr }).populr = populr;
