import { buildLlmsTxt } from "../../../lib/seo/llms-format";
import { brandOf, byRule, indexable, type Problem, type Report } from "../../../lib/seo/site-check";

// Handing the problems to whatever agent the developer already has.
//
// The writing is done by the editor's own AI, in the developer's own code, so it costs them
// nothing extra and needs no Populr account. What makes it work is what it's told: exactly
// which pages, which files, what was found, and what it mustn't do.

export type Where = (p: Problem) => string | null;

const MAX_ITEMS = 60;

export function fixPrompt(report: Report, problems: Problem[], where: Where): string {
  const lines = [
    problems.length === 1 ? "Fix this SEO problem in this project's code." : "Fix these SEO problems in this project's code.",
    `They were found by reading the site as it's served at ${report.origin}, so trust them over what the source looks like. Edit the code directly. You don't need any Populr tool for this.`,
    "",
  ];
  let shown = 0;
  byRule(problems).forEach((g, i) => {
    if (shown >= MAX_ITEMS) return;
    lines.push(`${i + 1}. ${g.label}. ${g.items[0].fix}`);
    for (const p of g.items) {
      if (shown++ >= MAX_ITEMS) break;
      const file = where(p);
      lines.push(`   - ${[p.path ?? "Whole site", file && `in ${file}`].filter(Boolean).join(" ")}: ${p.found}`);
    }
  });
  if (problems.length > MAX_ITEMS) lines.push("", `There are ${problems.length - MAX_ITEMS} more of the same kinds. Fix them the same way.`);
  lines.push(
    "",
    "Rules:",
    "- Read each page before you write about it. Say only what the project itself says: no made-up numbers, customers, awards or claims.",
    "- Titles: up to about 60 characters, including anything a template adds. Descriptions: 70 to 155 characters. Each page gets its own.",
    "- Use the framework's own way of setting them, and replace what's there. Never leave two titles or two descriptions on a page.",
    "- If several pages get the same problem from one layout or component, fix it there once.",
    "- Don't change how the pages look.",
    "- If something needs a fact only I know, ask me. Don't guess.",
    "",
    "Finish with a short list of what you changed, file by file.",
  );
  return lines.join("\n");
}

/** llms.txt from the pages that were just read, in their own words. */
export function llmsTxtFor(report: Report, origin: string): string {
  const pages = report.pages.filter(indexable);
  const home = pages.find((p) => p.path === "/") ?? pages[0];
  const name = brandOf(pages) ?? shortest(home?.title) ?? new URL(origin).hostname.replace(/^www\./, "");
  return buildLlmsTxt(
    { name, summary: home?.description ?? null },
    pages.filter((p) => p.path !== "/").slice(0, 60).map((p) => ({ url: origin.replace(/\/$/, "") + p.path, title: p.title, description: p.description })),
  );
}

// "Fresh bread in Pune | Rao's Bakery" → "Rao's Bakery": the brand is usually the short part.
const shortest = (title?: string | null) =>
  title?.split(/\s+[|–—·•:-]\s+/).map((s) => s.trim()).filter((s) => s && !/^(home|homepage|welcome)$/i.test(s)).sort((a, b) => a.length - b.length)[0] ?? null;
