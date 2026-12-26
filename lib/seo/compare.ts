import { byRule, type Problem, type Report } from "./site-check";

// What a change does to a site's SEO: the same check, before and after.
//
// Used where the change is reviewed: in the pull request the extension opens, and in the
// comment the pull request check leaves. Titles and descriptions come from someone's website,
// so everything quoted goes through `code`, which leaves GitHub nothing to act on: no
// @mentions, links, images or HTML.

export type Change = { path: string; what: "Title" | "Description"; before: string | null; after: string | null };
export type Diff = {
  fixed: Problem[];
  added: Problem[];
  /** Problems that were there before and still are. */
  left: Problem[];
  changes: Change[];
  newPages: string[];
};

const key = (p: Problem) => `${p.rule}|${p.path ?? ""}`;

export function compare(before: Report, after: Report): Diff {
  const was = new Set(before.problems.map(key));
  const is = new Set(after.problems.map(key));
  const readBefore = new Map(before.pages.map((p) => [p.path, p]));
  const readAfter = new Set(after.pages.map((p) => p.path));
  // A problem only counts as fixed if its page was looked at again. A broken page nobody links to
  // any more isn't read again, so there it's enough that every page was.
  const looked = (p: Problem) => p.path === null || readAfter.has(p.path) || (p.rule === "page-broken" && !after.unread);
  const changes: Change[] = [];
  for (const p of after.pages) {
    const old = readBefore.get(p.path);
    if (!old || old.status >= 400 || p.status >= 400 || old.redirectedTo || p.redirectedTo) continue;
    if (old.title !== p.title) changes.push({ path: p.path, what: "Title", before: old.title, after: p.title });
    if (old.description !== p.description) changes.push({ path: p.path, what: "Description", before: old.description, after: p.description });
  }
  return {
    fixed: before.problems.filter((p) => !is.has(key(p)) && looked(p)),
    added: after.problems.filter((p) => !was.has(key(p))),
    left: after.problems.filter((p) => was.has(key(p))),
    changes,
    newPages: after.pages.filter((p) => !readBefore.has(p.path) && p.status < 400 && !p.redirectedTo).map((p) => p.path),
  };
}

/** Text from a website as inline code that can't break out of a Markdown table or ping anyone. */
export function code(s: string, max = 170): string {
  const plain = s.replace(/[\s\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/g, " ").replace(/`/g, "'").trim();
  const cut = plain.length > max ? plain.slice(0, max - 1).trimEnd() + "…" : plain;
  return cut ? `\`${cut.replace(/\|/g, "\\|")}\`` : "(empty)";
}

const some = (list: string[], max = 6) => list.slice(0, max).join(", ") + (list.length > max ? ` and ${list.length - max} more` : "");
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One line per kind of problem, naming the pages. */
export function listed(problems: Problem[], detail = false, where: (p: Problem) => string | null = () => null): string[] {
  return byRule(problems).flatMap((g) => {
    const pages = g.items.filter((p) => p.path !== null).map((p) => code(p.path!, 90));
    const head = `- **${g.label}**${pages.length ? `: ${some(pages)}` : ""}`;
    if (!detail) return [head];
    return [`${head}. ${g.items[0].why} ${g.items[0].fix}`, ...g.items.slice(0, 5).map((p) => `  - ${p.path === null ? "" : `${code(p.path, 90)}: `}${code(p.found)}${where(p) ? ` in ${code(where(p)!, 120)}` : ""}`)];
  });
}

export function changeTable(changes: Change[], max = 20): string[] {
  if (!changes.length) return [];
  const cell = (v: string | null) => (v ? code(v) : "none");
  return [
    "| Page | | Before | After |", "| --- | --- | --- | --- |",
    ...changes.slice(0, max).map((c) => `| ${code(c.path, 90)} | ${c.what} | ${cell(c.before)} | ${cell(c.after)} |`),
    ...(changes.length > max ? ["", `And ${changes.length - max} more.`] : []),
  ];
}

const passing = (r: Report) => `${r.checks.passed} of ${r.checks.run}`;
export const SIGNED = (medium: string) => `<sub>Checked with [Populr SEO](https://www.trypopulr.in/developers?utm_source=github&utm_medium=${medium}), which reads the site the way Google and AI assistants do.</sub>`;

/** A pull request's title and description, for changes made in the editor. */
export function pullRequest(before: Report, after: Report): { title: string; body: string } {
  const d = compare(before, after);
  const kinds = byRule(d.fixed);
  const title = !d.fixed.length ? "Improve SEO" : kinds.length === 1 ? `Fix SEO: ${kinds[0].label.toLowerCase()}${d.fixed.length > 1 ? ` on ${d.fixed.length} pages` : ""}` : `Fix ${d.fixed.length} SEO problems`;
  const lines = [
    d.fixed.length ? `Fixes ${count(d.fixed.length, "SEO problem")} found by reading the site as Google and AI assistants do.` : "SEO changes to the site.",
    ...(d.fixed.length ? ["", "### Fixed", ...listed(d.fixed)] : []),
    ...(d.added.length ? ["", "### New, and worth a look", ...listed(d.added, true)] : []),
    ...(d.changes.length ? ["", "### What people will see", ...changeTable(d.changes)] : []),
    ...(d.left.length ? ["", `<details><summary>${count(d.left.length, "other thing")} not changed here</summary>`, "", ...listed(d.left), "", "</details>"] : []),
    "", `Checks passing: ${passing(before)} before, ${passing(after)} now, on ${count(after.pages.length, "page")}.`,
    "", SIGNED("pull_request"),
  ];
  return { title, body: lines.join("\n") };
}

export const MARK = "<!-- populr-seo -->";

/** The comment left on a pull request. `before` is the live site, when there is one to compare with. */
export function reviewComment({ before, after, where, note }: { before: Report | null; after: Report; where?: (p: Problem) => string | null; note?: string }): { headline: string; body: string; added: Problem[] } {
  const d = before ? compare(before, after) : null;
  const added = d ? d.added : after.problems;
  const real = added.filter((p) => p.severity !== "tip");
  const headline = !d
    ? real.length ? `${count(real.length, "thing")} to fix` : "nothing to fix"
    : real.length ? `this change adds ${count(real.length, "problem")}${d.fixed.length ? ` and fixes ${d.fixed.length}` : ""}` : d.fixed.length ? `this change fixes ${count(d.fixed.length, "problem")}` : "nothing got worse";
  const tips = added.filter((p) => p.severity === "tip");
  const lines = [
    MARK, `### SEO check: ${headline}`,
    ...(real.length ? ["", ...listed(real, true, where)] : []),
    ...(d?.fixed.length ? ["", "**Fixed**", ...listed(d.fixed)] : []),
    ...(d?.changes.length ? ["", "**What people will see**", ...changeTable(d.changes)] : []),
    ...(d?.newPages.length ? ["", `**New pages:** ${some(d.newPages.map((p) => code(p, 90)), 10)}`] : []),
    ...(tips.length ? ["", `<details><summary>${count(tips.length, "small improvement")}</summary>`, "", ...listed(tips), "", "</details>"] : []),
    ...(d?.left.length ? ["", `<details><summary>${count(d.left.length, "thing")} already on the live site</summary>`, "", ...listed(d.left), "", "</details>"] : []),
    "", `${passing(after)} checks pass on ${count(after.pages.length, "page")}.${after.unread ? ` ${count(after.unread, "more page")} not read.` : ""}${before ? ` Compared with ${code(new URL(before.origin).host)}.` : ""}${note ? ` ${note}` : ""}`,
    "", SIGNED("pr_check"),
  ];
  // GitHub refuses a comment over 65,536 characters.
  const body = lines.join("\n");
  return { headline, added, body: body.length < 60_000 ? body : `${lines.slice(0, 2).join("\n")}\n\n${listed(real).join("\n").slice(0, 50_000)}\n\n${SIGNED("pr_check")}` };
}
