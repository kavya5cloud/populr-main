import { fixJobs } from "./find";
import { ideasFor } from "./ideas";
import { readSite, SiteUnreadable, type SiteRead } from "./site";
import type { Board } from "./types";

/** Read the site, measure it, and ask for ideas that quote it. One AI call in all. */
export async function makeBoard(url: string, opts: { avoid?: string[]; about?: string; profile?: boolean; signal?: AbortSignal; salt?: string } = {}): Promise<{ board: Board; profile?: unknown }> {
  let site: SiteRead, opened = true;
  try { site = await readSite(url); } catch (e) {
    // No page, but the owner told us what they do: that line is the page. Nothing was measured.
    if (!(e instanceof SiteUnreadable) || !opts.about?.trim()) throw e;
    opened = false;
    site = { url, domain: new URL(url).hostname.replace(/^www\./, ""), at: Date.now(), score: 0, checks: [], pages: [{ url, title: "", description: "", text: opts.about.trim() }] };
  }
  const ideas = await ideasFor(site, opts);
  return {
    board: {
      url: site.url, domain: site.domain, at: Date.now(), score: opened ? site.score : null,
      pages: opened ? site.pages.map((p) => ({ url: p.url, title: p.title })) : [],
      checks: site.checks.map((c) => ({ id: c.id, label: c.label, passed: c.passed, detail: c.detail })),
      jobs: [...fixJobs(site), ...ideas.jobs], skipped: ideas.skipped,
      ...(ideas.missing ? { ideasMissing: ideas.missing } : {}),
    },
    ...(ideas.profile ? { profile: ideas.profile } : {}),
  };
}
