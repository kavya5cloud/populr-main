// The fixed cast: which agents exist, and which documents they can write.
//
// Data, not behaviour. What each agent suggests today comes from the business's own site, in
// lib/work. The lines here only describe what an agent does.
//
// So every line here describes work the agent WILL do. None of them may report a finding.
// Four used to: "12 pages missing meta descriptions", "Keyword gap: marketing copilot —
// 2.1k/mo, low difficulty", "Perplexity cites 2 competitors for your core query", and "Not
// cited for ai marketing automation in ChatGPT". Nothing counted those pages, looked up that
// volume, or queried either engine — there is no citation check anywhere in the codebase.
// They were the same number shown to every visitor regardless of their site, which on a
// three-page site makes "12 pages" a lie with a decimal point in it.
//
// We spent this week teaching the model not to invent statistics. Shipping invented ones in
// the chrome around it is worse, because the model can at least be told to stop.

import Icon, { type IconName } from "@/app/components/Icon";

/* ---------- static agent + doc definitions ---------- */
export type AgentDef = { id: string; name: string; color: string; sum: string; items: [string, string][]; icon: React.ReactNode };
export const AGENTS: AgentDef[] = [
  { id: "ugc", name: "UGC Videos Agent", color: "#E8843A", sum: "Short videos people film on a phone", items: [["Film the job being done, start to finish", "Write script"], ["Answer the question buyers ask first", "Write script"]], icon: <><rect x="2.8" y="4.8" width="18.4" height="14.4" rx="3" /><path d="M10.2 9.2l4.6 2.8-4.6 2.8V9.2z" fill="currentColor" stroke="none" /></> },
  { id: "reddit", name: "Reddit Agent", color: "#FF4500", sum: "High-intent threads to reply to", items: [["Thread: \"tools for early-stage marketing?\" — high intent", "Draft reply"], ["Thread: \"is SEO dead in 2026?\" — share a practical perspective", "Draft reply"], ["Thread: \"AI CMO tools worth it?\" — direct match", "Draft reply"]], icon: <><ellipse cx="12" cy="14" rx="8" ry="5.6" /><circle cx="19.5" cy="9.5" r="1.6" /><path d="M12 8.4l1.2-4.2 4 1.1" strokeLinecap="round" /><circle cx="9" cy="13.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="13.5" r="1.1" fill="currentColor" stroke="none" /><path d="M9.3 16.3c1.7 1.1 3.7 1.1 5.4 0" strokeLinecap="round" /></> },
  { id: "geo", name: "GEO Agent", color: "#5A8DE8", sum: "AI-search citation checks", items: [["Check whether AI answers name you for your category", "Check"], ["See which competitors get cited instead of you", "Check"]], icon: <><circle cx="12" cy="12" r="8.4" /><ellipse cx="12" cy="12" rx="3.6" ry="8.4" /><path d="M3.8 12h16.4" /></> },
  { id: "seo", name: "SEO Agent", color: "#2f6a4c", sum: "Search fixes & keyword plays", items: [["Find pages missing titles and descriptions", "Review"], ["Look for searches you could rank for and do not", "Review"]], icon: <><circle cx="11" cy="11" r="6.2" /><path d="M15.6 15.6L20 20" /><path d="M8.5 11h5M11 8.5v5" /></> },
  { id: "x", name: "X Agent", color: "#141513", sum: "Post & thread ideas", items: [["Thread idea: \"we skipped 80% of our marketing tasks\"", "Draft"], ["Post: launch-week metrics recap", "Draft"]], icon: <path d="M17.2 3h3l-6.6 7.6L21.5 21h-6.1l-4.8-6.2L5.1 21h-3l7.1-8.1L2.5 3h6.2l4.3 5.7L17.2 3zm-1 16.2h1.7L6.9 4.7H5.1l11.1 14.5z" fill="currentColor" stroke="none" /> },
  { id: "articles", name: "Articles Agent", color: "#9A6AE8", sum: "Long-form topics & outlines", items: [["\"AI CMO vs marketing agency: real math\" — outline ready", "Open"], ["\"how to get cited by ChatGPT\" — research done", "Open"]], icon: <><path d="M4 20l1.2-4.2L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.2 18.8 4 20z" /><path d="M14.5 6.5l3 3" /></> },
  { id: "hn", name: "Hacker News Agent", color: "#FF6600", sum: "Launch post prep", items: [["Show HN: a focused marketing operating system", "Review"]], icon: <><rect x="3" y="3" width="18" height="18" rx="3.5" /><path d="M8.3 7.5l3.7 5.2v4M15.7 7.5L12 12.7" strokeWidth="1.9" strokeLinecap="round" /></> },
  { id: "linkedin", name: "LinkedIn Agent", color: "#0A66C2", sum: "Founder post drafts", items: [["Founder post: why we skip most marketing tasks", "Review"]], icon: <><rect x="3" y="3" width="18" height="18" rx="3.5" /><circle cx="8" cy="8.3" r="1.25" fill="currentColor" stroke="none" /><path d="M8 11.2v6" strokeWidth="2" strokeLinecap="round" /><path d="M12.2 17.2v-6" strokeWidth="2" strokeLinecap="round" /><path d="M12.2 13.6a2.5 2.5 0 0 1 5 0v3.6" strokeWidth="2" strokeLinecap="round" /></> },
  { id: "outreach", name: "Cold Email Agent", color: "#7a5a1e", sum: "First emails to businesses that could buy", items: [["Email one kind of business about the problem you solve", "Write it"]], icon: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 7.4l8 5.8 8-5.8" /></> },
  { id: "infl", name: "Influencer Campaigns", color: "#1d7a58", sum: "Launch your first campaign", items: [["Build a scored creator shortlist for your niche", "Open list"]], icon: <path d="M20 4L7 8.5H4.5A2.5 2.5 0 0 0 2 11v2a2.5 2.5 0 0 0 2.5 2.5H6V19a1.5 1.5 0 0 0 1.5 1.5H9a1 1 0 0 0 1-1v-3.6l10 3.6V4z" /> },
];

export const DOCS: { id: string; name: string; icon: IconName; what: string }[] = [
  { id: "product", name: "Product facts", icon: "doc", what: "What you sell, how to buy it, and what your site leaves out" },
  { id: "compet", name: "Against competitors", icon: "search", what: "What you can point to, and what to look up on their sites" },
  { id: "voice", name: "How you sound", icon: "pen", what: "Your own lines, the words to keep and the ones to drop" },
  { id: "strategy", name: "Next four weeks", icon: "target", what: "Two jobs a week, each from something on your site" },
  { id: "llms", name: "Guide for AI assistants", icon: "queue", what: "The llms.txt file, ready to put on your site" },
];

/**
 * Make a parsed profile safe to render.
 *
 * `extractJson` gives back whatever the model produced. If it omitted `competitors`, or
 * returned a string where an array belonged, the Competitors panel rendered empty with no
 * error anywhere — the analysis "succeeded" and the panel was simply blank, which is the
 * hardest kind of failure to report because nothing looks broken.
 *
 * So: coerce the shape, drop entries that are obviously not company names, and cap the list.
 * Anything genuinely missing stays missing — this fills in structure, never content.
 */
export function normalizeProfile<T extends Record<string, unknown>>(raw: T): T {
  const out = { ...raw } as Record<string, unknown>;

  const comps = out.competitors;
  const list = Array.isArray(comps)
    ? comps
    // Models sometimes return "Stripe, Adyen, Braintree" instead of an array.
    : typeof comps === "string"
      ? comps.split(/[,;]/)
      : [];

  out.competitors = list
    .map((c) => String(c ?? "").trim().replace(/^["'\s-]+|["'\s.]+$/g, ""))
    .filter((c) => c.length > 1 && c.length <= 40)
    // "3-4 names" and friends: the placeholder text coming back as the answer.
    .filter((c) => !/^\d|^(names?|competitors?|none|n\/?a|unknown|tbd)$/i.test(c))
    .slice(0, 4);

  // Coerce text fields rather than dropping them.
  //
  // The first version deleted anything that was not already a string, which threw away good
  // data: asked for "3 adjectives for brand voice", the model returns
  // ["Precise","Modern","Sophisticated"] about half the time. That is the right answer in the
  // wrong container, and deleting it left voice undefined everywhere downstream.
  //
  // Only genuinely unusable shapes — objects, nulls — are dropped, because rendering one
  // into a <p> is a blank panel at best.
  for (const k of ["name", "oneLiner", "audience", "positioning", "voice", "description"]) {
    const v = out[k];
    if (typeof v === "string") continue;
    if (Array.isArray(v)) {
      const joined = v.map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
      if (joined) out[k] = joined; else delete out[k];
      continue;
    }
    if (typeof v === "number" || typeof v === "boolean") { out[k] = String(v); continue; }
    delete out[k];
  }

  return out as T;
}

/** Names a model gave that could be real competitors: not the business itself, and not its notes to self. */
export function realCompetitors(p: { name?: string; competitors?: string[] }): string[] {
  const own = (p.name ?? "").toLowerCase().split(/\s+/)[0];
  return [...new Set(p.competitors ?? [])].filter((c) => !/[?()]/.test(c) && !(own.length > 2 && c.toLowerCase().includes(own)));
}
