import type { Check } from "@/lib/check/checks";
import type { SiteRead } from "./site";
import type { Job } from "./types";

// The two agents that never needed a model: what search engines and AI assistants can and
// can't read on this site, from the checks. Each job says what was measured.

const TITLES: Record<string, string> = {
  title: "Fix your home page title",
  description: "Write a description for Google to show",
  h1: "Give your home page one main heading",
  canonical: "Tell Google which address is the real one",
  viewport: "Make your site fit on phones",
  https: "Move your site to https",
  sitemap: "Publish a list of your pages",
  crawlable: "Let Google read your site",
  jsonld: "Tell search engines what your business is",
  business: "Add your business details for search engines",
  og: "Fix how your links look when shared",
  llms: "Add a short guide for AI assistants",
  "ai-crawlers": "Let AI assistants read your site",
  lang: "Say which language your site is in",
};

/** What being wrong costs, in words an owner would use. */
const COST: Record<string, string> = {
  title: "This is the blue line people click in Google.",
  description: "This is the text under your link in Google.",
  crawlable: "Nothing else matters until this is fixed: Google can't show your site at all.",
  "ai-crawlers": "ChatGPT, Claude and Perplexity can't recommend a site they can't open.",
  og: "WhatsApp, LinkedIn and X show this when someone sends your link.",
  jsonld: "Without it they have to guess what you sell and where you are.",
  business: "Without it they have to guess what you sell and where you are.",
  llms: "It gives them your facts in one place, so they repeat yours and not a guess.",
  https: "Browsers warn people away from sites without it.",
  viewport: "Most people will open it on a phone.",
};

/** Blocking everything outranks a long title, whatever the points say. */
const URGENT = ["crawlable", "ai-crawlers", "https"];
/** A few characters over still reads fine. It's worth listing, and never worth listing first. */
const minor = (c: Check) => c.id === "description" && Math.abs(Number(c.detail.match(/^(\d+) characters/)?.[1] ?? 0) - 170) <= 20;

export function fixJobs(site: SiteRead): Job[] {
  const failed = site.checks.filter((c) => !c.passed);
  const ids = new Set(failed.map((c) => c.id));
  return failed
    // One missing block of business data fails two checks. It's one job.
    .filter((c) => !(c.id === "business" && ids.has("jsonld")))
    .sort((a, b) => Number(URGENT.includes(b.id)) - Number(URGENT.includes(a.id)) || Number(minor(a)) - Number(minor(b)) || b.points - a.points)
    .map((c: Check) => ({
      id: `fix:${c.id}`, agent: c.group === "search" ? "seo" as const : "geo" as const,
      title: TITLES[c.id] ?? c.label, why: [measured(c), COST[c.id]].filter(Boolean).join(" "), check: c.id,
    }));
}

const measured = (c: Check) => {
  const d = c.detail.trim().replace(/[.]+$/, "");
  if (c.id === "title") return /^No /.test(d) ? "Your home page has no title." : `Yours is ${d.match(/(\d+) characters/)?.[1] ?? "?"} characters. Google shows about 60.`;
  if (c.id === "description") return /^None/.test(d) ? "Your home page has none, so Google picks its own words." : `Yours is ${d}. Between 70 and 170 fits.`;
  if (c.id === "h1") return `Your home page has ${d.replace(/ H1 headings?/, "").replace(/^0$/, "none")}.`;
  return `${d}.`;
};
