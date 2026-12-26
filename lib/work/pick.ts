import type { FeedEntry } from "@/lib/store";
import type { Board, Job, WorkAgent } from "./types";

/** Real, and never the first thing to do today: a few characters out, or a file few assistants read yet. */
const small = (j: Job) => j.check === "llms" || (j.check === "description" && /Yours is/.test(j.why));

/**
 * The three to start with: what's broken, something to film, something to write. One of each,
 * because three of a kind is a to-do list and this is a day.
 */
export function pickToday(jobs: Job[], done: ReadonlySet<string> = new Set(), opts: { /** No account yet. A post comes first: it's written in seconds and can be judged at a glance. Filming comes last. */ visitor?: boolean } = {}): Job[] {
  const left = jobs.filter((j) => !done.has(j.id));
  const first = (...agents: WorkAgent[]) => agents.flatMap((a) => left.filter((j) => j.agent === a))[0];
  const fix = left.find((j) => (j.agent === "seo" || j.agent === "geo") && !small(j));
  const picks = (opts.visitor ? [fix, first("x", "linkedin"), first("articles", "reddit"), first("ugc")] : [fix, first("ugc"), first("reddit", "articles"), first("x", "linkedin")]).filter((j): j is Job => Boolean(j));
  for (const j of [...left.filter((j) => !small(j)), ...left]) if (picks.length < 3 && !picks.includes(j)) picks.push(j);
  return picks.slice(0, 3);
}

/** Fixing what was measured, as opposed to writing something new. */
export const isFix = (j: Pick<Job, "agent">) => j.agent === "seo" || j.agent === "geo";

/** The board in the shape the plan, the chat and the results log have always read. */
export function feedFromBoard(board: Board): Record<string, FeedEntry> {
  const out: Record<string, FeedEntry> = {};
  for (const j of board.jobs) (out[j.agent] ??= { summary: "", items: [] }).items.push([j.title, j.agent === "seo" || j.agent === "geo" ? "Show the fix" : "Write it"]);
  for (const e of Object.values(out)) e.summary = `${e.items.length} to do`;
  return out;
}

/** The board in one line for the CMO, so its advice starts from what was found and not from a guess. */
export function boardForChat(board: Board): string {
  const failed = board.checks.filter((c) => !c.passed);
  return [
    `Measured today on ${board.domain}${board.score === null ? "" : `: site score ${board.score} out of 100`}.`,
    board.checks.length ? (failed.length ? `Checks that failed: ${failed.map((c) => `${c.label} (${c.detail})`).join("; ")}.` : `All ${board.checks.length} checks passed.`) : "",
    board.jobs.length ? `Work suggested today: ${board.jobs.slice(0, 8).map((j) => `${j.agent}: ${j.title}${j.quote ? ` [the site says "${j.quote.text}"]` : ""}`).join("; ")}.` : "",
    `Not measured: traffic, rankings, sales, and what customers think. Say so if asked.`,
  ].filter(Boolean).join(" ");
}
