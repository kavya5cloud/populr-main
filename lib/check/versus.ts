import type { Check, CheckGroup, CheckResult } from "./checks";

// Two sites' results, side by side.
//
// Both were read by the same fourteen checks, so the only thing compared is what each site
// serves. It says nothing about which one ranks higher or sells more, and the page has to say so.

export type Pair = { id: string; label: string; group: CheckGroup; points: number; a: Check; b: Check };
export type Versus = {
  /** Passed by one and missed by the other, worth the most first. */
  onlyA: Pair[];
  onlyB: Pair[];
  both: Pair[];
  neither: Pair[];
};

export function versus(a: CheckResult, b: CheckResult): Versus {
  // A result kept from before a check was added has fewer of them: compare what both have.
  const theirs = new Map(b.checks.map((c) => [c.id, c]));
  const pairs = a.checks.flatMap((c): Pair[] => { const d = theirs.get(c.id); return d ? [{ id: c.id, label: c.label, group: c.group, points: c.points, a: c, b: d }] : []; });
  const pick = (x: boolean, y: boolean) => pairs.filter((p) => p.a.passed === x && p.b.passed === y).sort((p, q) => q.points - p.points);
  return { onlyA: pick(true, false), onlyB: pick(false, true), both: pick(true, true), neither: pick(false, false) };
}

type Scored = Pick<CheckResult, "domain" | "score">;

/** The result in one line. */
export function verdict(a: Scored, b: Scored): string {
  if (a.score === b.score) return `Level at ${a.score} points each`;
  const [first, second] = a.score > b.score ? [a, b] : [b, a];
  const by = first.score - second.score;
  return `${first.domain} is ahead by ${by} ${by === 1 ? "point" : "points"}`;
}

export const versusPath = (a: string, b: string) => `/check/${a}/vs/${b}`;
export const tone = (score: number) => (score >= 75 ? "#2f7d5b" : score >= 50 ? "#a5711e" : "#a8341f");
