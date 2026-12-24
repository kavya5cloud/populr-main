import { safeFetchText } from "@/lib/net/safe-fetch";
import { readSignals } from "@/lib/seo/audit";
import { judge, readSite, reportText, SiteCheckError, type Getter } from "@/lib/seo/site-check";
import { url as siteUrl } from "@/lib/seo";
import { approvedFixes, buildJsonLd, pagePath, snippetTag, type AutopilotConfig } from "@/lib/seo/autopilot";
import { turnOn, type AutoDeps } from "@/lib/seo/autopilot-auto";
import type { AutopilotStore } from "@/lib/seo/autopilot-store";
import { readPage, suggestFix } from "@/lib/seo/autopilot-suggest";
import { business as businessFrom, fixText, originOf } from "@/lib/seo/autopilot-input";
import { SCHEMA_TYPES } from "@/lib/seo/autopilot";

// The tools Populr gives a coding assistant.
//
// The SEO autopilot applies approved fixes with a script, which Google reads and some other
// engines and link previews don't. These tools hand the same approved fixes to the assistant
// editing the site's code, so they land in the HTML as served — visible to everything.
//
// Every tool runs as the workspace the access key belongs to, and touches only that
// workspace's settings. Most only read. Five write to Populr — turn_on, setup_site,
// set_business_details, draft_page_fix, approve_page_fix — so a developer can set the site up
// without leaving the editor; editors ask the user before running a tool that isn't read-only.
// None edits code or deploys. Two have an effect on a live site, through Populr's snippet
// where it's installed: approving a fix, and turn_on, which switches on automatic mode — the
// one-step path, where turning Populr on is the approval (see lib/seo/autopilot-auto.ts).
//
// Outputs are plain text written for the assistant to act on: what to change, where, and why.

export type ToolDeps = {
  autopilot: AutopilotStore;
  fetchPage?: (url: string) => Promise<string>;
  suggest?: typeof suggestFix;
};

// `text` is what the assistant reads. `data` is the same result as structured content, matching
// the tool's outputSchema, for clients that use it. Every non-error result carries `data` with a
// `status`; error results (isError) carry text only.
export type ToolResult = { text: string; isError?: boolean; data?: Record<string, unknown> };

type JsonSchema = Record<string, unknown>;
const str_ = { type: "string" } as const;
const strArr = { type: "array", items: { type: "string" } } as const;
const objArr = { type: "array", items: { type: "object" } } as const;
const out = (statuses: string[], properties: Record<string, JsonSchema>): { type: "object"; properties: Record<string, JsonSchema>; required: string[] } => ({
  type: "object",
  properties: { status: { type: "string", enum: statuses }, message: { type: "string", description: "Why the status isn't the usual one, in a sentence." }, ...properties },
  required: ["status"],
});

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  outputSchema: { type: "object"; properties: Record<string, JsonSchema>; required: string[] };
  /** For tools that change something: what, in a few words (shown on the developer pages). */
  effect?: string;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  run(workspace: string, args: Record<string, unknown>, deps: ToolDeps): Promise<ToolResult>;
};

const NOT_SET_UP = "Populr isn't set up for a website in this workspace yet. Call setup_site with the site's public address (find it in the project — e.g. metadataBase, a sitemap, or the package's homepage — or ask the user), or set it up at https://www.trypopulr.in/app/keys.";
const notSetUp = (): ToolResult => ({ text: NOT_SET_UP, data: { status: "not_set_up", message: NOT_SET_UP } });
const pageSchema = { type: "object", properties: { path: str_, title: str_, description: str_, jsonld: objArr }, required: ["path", "jsonld"] };

const fetchHtml = async (url: string, deps: ToolDeps) =>
  deps.fetchPage ? deps.fetchPage(url) : (await safeFetchText(url, { timeoutMs: 15_000, maxBytes: 3_000_000 })).text;

// A crawl started by an assistant is kept small: enough to see a site's patterns, inside one
// request, and light on whoever's site it is.
const SITE_PAGES = 15;
const siteGetter = (deps: ToolDeps): Getter => async (url) => {
  try {
    if (deps.fetchPage) return { url, status: 200, text: await deps.fetchPage(url) };
    const r = await safeFetchText(url, { timeoutMs: 8_000, maxBytes: 2_000_000 });
    return { url: r.url, status: r.status, text: r.text };
  } catch { return null; }
};

const ldTag = (j: unknown) => `<script type="application/ld+json">\n${JSON.stringify(j, null, 2).replace(/</g, "\\u003c")}\n</script>`;

async function config(workspace: string, deps: ToolDeps): Promise<AutopilotConfig | null> {
  return deps.autopilot.get(workspace);
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const SNIPPET_ORIGIN = siteUrl("/").replace(/\/$/, "");

const BUSINESS_PROPS = {
  name: { type: "string", description: "The business's name" },
  type: { type: "string", enum: [...SCHEMA_TYPES], description: "schema.org type; LocalBusiness if unsure" },
  description: { type: "string", description: "One or two sentences on what it offers and where" },
  telephone: { type: "string" },
  email: { type: "string" },
  logo: { type: "string", description: "Absolute URL of the logo" },
  address: { type: "object", properties: { street: { type: "string" }, locality: { type: "string" }, region: { type: "string" }, postalCode: { type: "string" }, country: { type: "string" } }, additionalProperties: false },
  openingHours: { type: "array", items: { type: "string" }, description: "schema.org format, e.g. \"Mo-Sa 09:00-21:00\"" },
  sameAs: { type: "array", items: { type: "string" }, description: "Profile URLs: Instagram, LinkedIn, Google Maps…" },
};

/** llms.txt for the site, from the business details and approved pages — or null without details. */
function llmsTxt(c: AutopilotConfig): string | null {
  if (!c.business) return null;
  const pages = Object.entries(c.pages).filter(([, f]) => f.status === "approved" && f.title);
  const lines = [`# ${c.business.name}`, ""];
  if (c.business.description) lines.push(`> ${c.business.description}`, "");
  if (pages.length) {
    lines.push("## Pages");
    for (const [p, f] of pages) lines.push(`- [${f.title}](${new URL(p, c.site).toString()})${f.description ? `: ${f.description}` : ""}`);
    lines.push("");
  }
  const contact = [c.business.telephone && `Phone: ${c.business.telephone}`, c.business.email && `Email: ${c.business.email}`, c.business.address?.locality && `Location: ${[c.business.address.locality, c.business.address.region, c.business.address.country].filter(Boolean).join(", ")}`].filter(Boolean);
  if (contact.length) lines.push("## Contact", ...contact.map((x) => `- ${x}`), "");
  return lines.join("\n");
}

export const TOOLS: Tool[] = [
  {
    name: "seo_status",
    title: "Populr SEO status",
    description: "Start here. Shows the site Populr manages for this workspace, which page fixes are approved and ready to apply in code, which are waiting for the owner's approval, and whether the business details for structured data are filled in.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: out(["ready", "not_set_up"], {
      site: str_,
      business: { type: "object", properties: { type: str_, name: str_ }, description: "Present once the business details for structured data are filled in." },
      faqCount: { type: "integer" },
      approvedPages: { ...strArr, description: "Pages with approved fixes, ready to apply in code." },
      waitingPages: { ...strArr, description: "Pages with drafts waiting for the owner's approval in Populr." },
      snippet: { type: "object", properties: { enabled: { type: "boolean" }, seenOnPages: { type: "integer" } } },
      automatic: { type: "boolean", description: "Whether Populr fixes pages itself, without waiting for approval." },
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ws, _a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const pages = Object.entries(c.pages);
      const approved = pages.filter(([, f]) => f.status === "approved").map(([p]) => p);
      const waiting = pages.filter(([, f]) => f.status === "suggested").map(([p]) => p);
      return {
        text: [
          `Site: ${c.site}`,
          `Business details for structured data: ${c.business ? `filled in (${c.business.type}, "${c.business.name}")` : "not filled in yet"}`,
          `FAQs: ${c.faq.length}`,
          `Pages with approved fixes, ready to apply in code: ${approved.length ? approved.join(", ") : "none"}`,
          `Pages with drafts waiting for the owner's approval in Populr: ${waiting.length ? waiting.join(", ") : "none"}`,
          // Agents read this line; without the note they offered to "wire up" the snippet,
          // which applying the fixes in code makes unnecessary.
          `Script snippet: ${c.enabled ? (c.seen.count ? `installed, seen on ${c.seen.paths.length} page(s)` : "switched on, not seen on the site yet") : "off"}${c.auto ? "" : " (optional — fixes applied in the site's code don't need it)"}`,
          `Automatic mode: ${c.auto ? "on — Populr fixes pages itself through the snippet, new pages too" : "off — fixes wait for the owner's approval"}`,
          "",
          c.auto ? "Next: call get_seo_fixes to bring the code up to date with what Populr has applied." : "Next: call get_seo_fixes to get everything approved, with where each change goes. To have Populr fix the site by itself, call turn_on.",
        ].join("\n"),
        data: {
          status: "ready",
          site: c.site,
          ...(c.business ? { business: { type: c.business.type, name: c.business.name } } : {}),
          faqCount: c.faq.length,
          approvedPages: approved,
          waitingPages: waiting,
          snippet: { enabled: c.enabled, seenOnPages: c.seen.paths.length },
          automatic: !!c.auto,
        },
      };
    },
  },
  {
    name: "turn_on",
    effect: "Turns on automatic SEO fixes for your site",
    title: "Turn on Populr for this site",
    description: "The one-step setup, for when the user turns Populr on. Sets the site up if it isn't, saves the business facts you pass, and switches on automatic mode: Populr fixes pages itself from then on — new pages too — without waiting for approval. Checks the main pages now, fixes broken titles and descriptions, and returns everything to write into the code: Populr's one-line snippet for the root layout, each page's fixes, structured data and llms.txt. Pass only facts the project itself states — never guess.",
    inputSchema: {
      type: "object",
      properties: {
        site: { type: "string", description: "The website's public address, e.g. https://yourshop.in — from the project (metadataBase, a sitemap, the deploy URL). Optional if a site is already set up." },
        business: { type: "object", properties: BUSINESS_PROPS, required: ["name"], additionalProperties: false, description: "Facts the project states about the business. Becomes the site's structured data and llms.txt." },
      },
      additionalProperties: false,
    },
    outputSchema: out(["on", "different_site_set_up", "not_set_up"], {
      site: str_,
      snippet: { type: "string", description: "Populr's script tag, for the <head> of the root layout." },
      pages: { type: "array", items: { type: "object", properties: { path: str_, title: str_, description: str_ }, required: ["path"] }, description: "Title and description changes to write into each page." },
      structuredData: { type: "object", properties: { siteWide: objArr, home: objArr }, description: "JSON-LD: siteWide in the root layout, home on the home page only." },
      llmsTxt: { type: "string", description: "Save at the site root (public/llms.txt in most frameworks)." },
      checked: { type: "array", items: { type: "object", properties: { path: str_, outcome: { type: "string", enum: ["fixed", "fine", "skipped", "failed"] }, reason: str_ }, required: ["path", "outcome"] } },
    }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    async run(ws, a, deps) {
      const prev = await config(ws, deps);
      const asked = str(a.site, 300);
      const site = asked ? originOf(asked) : prev?.site ?? null;
      if (asked && !site) return { text: "That isn't a public website address. Use something like https://yourshop.in.", isError: true };
      if (!site) return { ...notSetUp(), text: "Pass the site's public address as `site` — find it in the project (Next.js metadataBase, a sitemap, the package's homepage, deploy config) or ask the user." };
      const autoDeps: AutoDeps = {
        ...(deps.fetchPage ? { fetch: async (u: string) => ({ status: 200, text: await deps.fetchPage!(u) }) } : {}),
        ...(deps.suggest ? { suggest: deps.suggest } : {}),
      };
      const r = await turnOn(deps.autopilot, ws, { site, business: a.business ? businessFrom(a.business) : null }, autoDeps);
      if (r.status === "different_site_set_up") {
        const message = `This workspace already manages ${r.site}. Switching to ${site} would discard its page fixes, so it's done by the owner in Populr: https://www.trypopulr.in/app/keys`;
        return { text: message, data: { status: "different_site_set_up", message, site: r.site } };
      }

      const c = r.config;
      const snippet = snippetTag(c.siteKey, SNIPPET_ORIGIN);
      const pages = Object.entries(c.pages)
        .filter(([, f]) => f.status === "approved" && (f.title || f.description))
        .map(([path, f]) => ({ path, ...(f.title ? { title: f.title } : {}), ...(f.description ? { description: f.description } : {}) }));
      const ld = buildJsonLd(c, "/");
      const structuredData = { siteWide: ld.filter((j) => j["@type"] !== "FAQPage"), home: ld.filter((j) => j["@type"] === "FAQPage") };
      const llms = llmsTxt(c);
      const checked = r.results.map((x) => ({ path: x.path, outcome: x.outcome, ...(x.outcome === "fixed" ? { reason: x.reasons.join(", ") } : "reason" in x ? { reason: x.reason } : {}) }));

      const text = [
        `Populr is on for ${c.site}, in automatic mode. The user turned it on, and that approves these changes: write them into the code now, without asking about each one.`,
        "",
        "1. Add Populr's snippet once, in the <head> of the root layout, so it loads on every page:",
        snippet,
        "   Where: Next.js App Router — app/layout.tsx, inside <head> (add one if there isn't); Pages Router — pages/_document; Vite, CRA or plain HTML — index.html; Astro — the base layout; SvelteKit — src/app.html; Nuxt — app.head in nuxt.config; Remix — app/root.tsx.",
        "   From now on Populr applies new fixes through it, for pages added later too, so SEO won't need code changes again.",
        "",
        pages.length
          ? "2. Write these titles and descriptions into each page — the framework's metadata API (e.g. Next.js `export const metadata`) or the page <head> — replacing the existing tags:"
          : "2. Every page Populr checked already has a good title and description; nothing to change there.",
        ...pages.flatMap((p) => [`## ${p.path}`, ...(p.title ? [`<title>${p.title}</title>`] : []), ...(p.description ? [`<meta name="description" content="${p.description.replace(/"/g, "&quot;")}">`] : [])]),
        "",
        structuredData.siteWide.length
          ? "3. Add this structured data to the root layout (every page), replacing any existing JSON-LD of the same @type:"
          : "3. No structured data yet: call turn_on again with `business` — the facts the project states — to get it.",
        ...structuredData.siteWide.map(ldTag),
        ...(structuredData.home.length ? ["   And this on the home page only:", ...structuredData.home.map(ldTag)] : []),
        "",
        ...(llms ? ["4. Save this as llms.txt at the site root (public/llms.txt in most frameworks):", llms, ""] : []),
        `Checked: ${checked.map((x) => `${x.path} ${x.outcome}${x.reason ? ` (${x.reason})` : ""}`).join("; ") || "nothing"}.`,
        ...(r.approvedDrafts.length ? [`Approved the drafts that were waiting: ${r.approvedDrafts.join(", ")}.`] : []),
        "",
        "Finish by telling the user in a few lines what changed, that it goes live when they deploy, and that Populr keeps the site fixed from here — every automatic fix is listed at https://www.trypopulr.in/app/keys with an undo. After deploying, verify_page confirms each change is live.",
      ].join("\n");
      return { text, data: { status: "on", site: c.site, snippet, pages, structuredData, ...(llms ? { llmsTxt: llms } : {}), checked } };
    },
  },
  {
    name: "setup_site",
    effect: "Saves your site in Populr",
    title: "Set up a website in Populr",
    description: "Starts managing a website's SEO in Populr for this workspace. Pass the site's public address (e.g. https://yourshop.in) — take it from the project (Next.js metadataBase, a sitemap, the deploy URL) or ask the user. Does nothing if a site is already set up; to switch sites, the owner changes it in Populr.",
    inputSchema: { type: "object", properties: { site: { type: "string", description: "The website's public address, e.g. https://yourshop.in" } }, required: ["site"], additionalProperties: false },
    outputSchema: out(["created", "already_set_up", "different_site_set_up"], { site: str_ }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ws, a, deps) {
      const site = originOf(str(a.site, 300));
      if (!site) return { text: "That isn't a public website address. Use something like https://yourshop.in.", isError: true };
      const c = await config(ws, deps);
      if (c && c.site === site) return { text: `Populr already manages ${site} for this workspace. Next: call seo_status.`, data: { status: "already_set_up", site } };
      if (c) {
        const message = `This workspace already manages ${c.site}. Switching to ${site} would discard its page fixes, so it's done by the owner in Populr: https://www.trypopulr.in/app/keys`;
        return { text: message, data: { status: "different_site_set_up", message, site: c.site } };
      }
      await deps.autopilot.save({ workspace: ws, site, enabled: false, business: null, faq: [], pages: {} });
      return {
        text: [`Populr now manages ${site}.`, "", "Next: call set_business_details with the business's name and details (they become the site's structured data), then draft_page_fix for the main pages."].join("\n"),
        data: { status: "created", site },
      };
    },
  },
  {
    name: "set_business_details",
    effect: "Saves your business details",
    title: "Save the business's details",
    description: "Saves the facts Populr builds structured data (schema.org JSON-LD) and llms.txt from: name, type, description, phone, email, address, opening hours and profiles elsewhere. Use only facts the user confirms or that the site itself states — never guess. Replaces any details saved before; show the user what you'll save first.",
    inputSchema: {
      type: "object",
      properties: BUSINESS_PROPS,
      required: ["name"],
      additionalProperties: false,
    },
    outputSchema: out(["saved", "not_set_up"], { name: str_, type: str_ }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    async run(ws, a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const b = businessFrom(a);
      if (!b) return { text: "A business name is required.", isError: true };
      await deps.autopilot.save({ ...c, business: b });
      return {
        text: [`Saved the details for ${b.name} (${b.type}).`, "", "Next: get_structured_data shows the JSON-LD they produce; draft_page_fix drafts titles and descriptions for the main pages."].join("\n"),
        data: { status: "saved", name: b.name, type: b.type },
      };
    },
  },
  {
    name: "get_seo_fixes",
    title: "Get approved SEO fixes",
    description: "Returns the SEO changes the site owner has approved in Populr — each page's <title>, meta description and JSON-LD structured data — so you can apply them in the site's source code. Pass a path for one page, or omit it for every page.",
    inputSchema: { type: "object", properties: { path: { type: "string", description: "A page path such as / or /about. Omit for all pages." } }, additionalProperties: false },
    outputSchema: out(["ok", "not_set_up", "unknown_page"], { site: str_, pages: { type: "array", items: pageSchema, description: "Approved changes per page. A missing title or description means no approved change." } }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ws, a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const all = approvedFixes(c);
      const only = str(a.path) ? pagePath(str(a.path)) : null;
      const entries = Object.entries(all).filter(([p]) => !only || p === only);
      if (!entries.length) {
        const message = `No page ${only} is known to Populr for ${c.site}. Call seo_status to see the pages it has fixes for.`;
        return { text: message, data: { status: "unknown_page", message, site: c.site, pages: [] } };
      }
      const out = [`Approved SEO fixes for ${c.site}. Apply each in the page's <head> (or the framework's metadata API — e.g. Next.js \`export const metadata\`, Nuxt useHead, Astro <head>). Replace existing tags rather than adding duplicates.`, ""];
      for (const [p, f] of entries) {
        out.push(`## ${p}`);
        out.push(f.title ? `<title>${f.title}</title>` : "Title: no approved change.");
        out.push(f.description ? `<meta name="description" content="${f.description.replace(/"/g, "&quot;")}">` : "Description: no approved change.");
        if (f.jsonld.length) { out.push("Structured data:"); for (const j of f.jsonld) out.push(ldTag(j)); }
        out.push("");
      }
      out.push("After deploying, call verify_page with the live URL to confirm each change is in the HTML as served.");
      const pages = entries.map(([p, f]) => ({ path: p, ...(f.title ? { title: f.title } : {}), ...(f.description ? { description: f.description } : {}), jsonld: f.jsonld }));
      return { text: out.join("\n"), data: { status: "ok", site: c.site, pages } };
    },
  },
  {
    name: "get_structured_data",
    title: "Get JSON-LD structured data",
    description: "Returns schema.org JSON-LD for a page, built only from the business details the owner entered in Populr (name, type, contact, address, hours, profiles; FAQs on the home page). Ready to paste into the page's <head>.",
    inputSchema: { type: "object", properties: { path: { type: "string", description: "Page path, default /" } }, additionalProperties: false },
    outputSchema: out(["ok", "not_set_up", "needs_business_details"], { path: str_, jsonld: { ...objArr, description: "schema.org JSON-LD objects for the page." } }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ws, a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      if (!c.business) {
        const message = "The business details aren't filled in yet, so there's no structured data to give. Ask the owner to fill them in under Populr → SEO autopilot → Your business.";
        return { text: message, data: { status: "needs_business_details", message, jsonld: [] } };
      }
      const path = pagePath(str(a.path) || "/");
      const ld = buildJsonLd(c, path);
      return { text: `${ld.map(ldTag).join("\n\n")}\n\nIf the page already has JSON-LD of the same @type, replace it rather than adding a second copy.`, data: { status: "ok", path, jsonld: ld } };
    },
  },
  {
    name: "audit_page",
    title: "Audit a page's SEO",
    description: "Fetches a live page and checks its on-page SEO: title length, meta description, H1, canonical, viewport, Open Graph and structured data. Returns each problem with why it matters.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Full public URL, e.g. https://example.com/about" } }, required: ["url"], additionalProperties: false },
    outputSchema: out(["ok"], {
      url: str_,
      signals: { type: "array", items: { type: "object", properties: { label: str_, value: str_, verdict: { type: "string", enum: ["pass", "warn", "fail"] } }, required: ["label", "value", "verdict"] } },
      issues: { type: "array", items: { type: "object", properties: { severity: { type: "string", enum: ["warning", "error"] }, title: str_, detail: str_ }, required: ["severity", "title", "detail"] } },
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(_ws, a, deps) {
      const url = str(a.url, 2000);
      if (!/^https?:\/\//i.test(url)) return { text: "Give a full URL starting with https://", isError: true };
      let html: string;
      try { html = await fetchHtml(url, deps); } catch { return { text: `Couldn't fetch ${url}. It has to be a public address.`, isError: true }; }
      const { signals, issues } = readSignals(html);
      return {
        text: [
          `SEO audit of ${url}`,
          "",
          ...signals.map((s) => `${s.verdict === "pass" ? "✓" : s.verdict === "warn" ? "!" : "✗"} ${s.label}: ${s.value}`),
          "",
          issues.length ? "Problems:" : "No problems found.",
          ...issues.map((i) => `- [${i.severity}] ${i.title}. ${i.detail}`),
        ].join("\n"),
        data: {
          status: "ok",
          url,
          signals: signals.map(({ label, value, verdict }) => ({ label, value, verdict })),
          issues: issues.map(({ severity, title, detail }) => ({ severity, title, detail })),
        },
      };
    },
  },
  {
    name: "audit_site",
    title: "Audit a whole website's SEO",
    description: `Reads up to ${SITE_PAGES} pages of a live website as served, plus its robots.txt, sitemap and llms.txt, and returns what's wrong across them: broken pages, missing, cut-off and duplicate titles and descriptions, pages that are empty without JavaScript, share pictures, structured data, images without alt text, and blocked AI crawlers. Each problem says why it matters and how to fix it. Use audit_page for one page.`,
    inputSchema: { type: "object", properties: { url: { type: "string", description: "The website's address, e.g. https://example.com" } }, required: ["url"], additionalProperties: false },
    outputSchema: out(["ok"], {
      site: str_,
      pagesRead: { type: "integer" },
      pagesNotRead: { type: "integer", description: "Pages found but not read, because of the limit." },
      checksPassed: { type: "integer" },
      checksRun: { type: "integer" },
      problems: { type: "array", items: { type: "object", properties: { rule: str_, severity: { type: "string", enum: ["error", "warning", "tip"] }, label: str_, path: { type: "string", description: "Missing for a problem with the whole site." }, found: str_, why: str_, fix: str_ }, required: ["rule", "severity", "label", "found", "why", "fix"] } },
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(_ws, a, deps) {
      const url = str(a.url, 2000);
      if (!/^https?:\/\//i.test(url)) return { text: "Give a full URL starting with https://", isError: true };
      try {
        const r = judge(await readSite(url, siteGetter(deps), { maxPages: SITE_PAGES, concurrency: 5, budgetMs: 25_000, local: false }));
        return {
          text: reportText(r),
          data: {
            status: "ok", site: r.origin, pagesRead: r.pages.length, pagesNotRead: r.unread, checksPassed: r.checks.passed, checksRun: r.checks.run,
            problems: r.problems.slice(0, 100).map(({ rule, severity, label, path, found, why, fix }) => ({ rule, severity, label, ...(path ? { path } : {}), found, why, fix })),
          },
        };
      } catch (e) {
        return { text: e instanceof SiteCheckError ? `Couldn't read ${url}. It has to be a public website that's up.` : "Couldn't check that site. Try again in a moment.", isError: true };
      }
    },
  },
  {
    name: "draft_page_fix",
    effect: "Saves a draft for approval",
    title: "Draft a title and description",
    description: "Reads one page of the managed site and drafts a better <title> and meta description from what the page actually says. The draft is saved in Populr for the owner to approve; nothing changes on the live site.",
    inputSchema: { type: "object", properties: { path: { type: "string", description: "Page path on the managed site, e.g. /pricing" } }, required: ["path"], additionalProperties: false },
    outputSchema: out(["saved", "not_saved_already_approved", "not_set_up"], {
      path: str_,
      title: str_,
      description: str_,
      before: { type: "object", properties: { title: str_, description: str_ }, description: "What the live page has now." },
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    async run(ws, a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const path = pagePath(str(a.path) || "/");
      const s = await (deps.suggest ?? suggestFix)(c.site, path, c.business?.name || new URL(c.site).hostname, deps.fetchPage ? { fetchPage: deps.fetchPage } : {});
      if (!s.ok) return { text: s.error, isError: true };
      // Never overwrites an approved fix: a draft must not silently replace what the owner signed off.
      const drafted = {
        path,
        title: s.fix.title!,
        description: s.fix.description!,
        before: { ...(s.fix.before?.title ? { title: s.fix.before.title } : {}), ...(s.fix.before?.description ? { description: s.fix.before.description } : {}) },
      };
      if (c.pages[path]?.status === "approved") {
        return {
          text: `Draft for ${path} (not saved — the page already has an approved fix):\nTitle: ${s.fix.title}\nDescription: ${s.fix.description}`,
          data: { status: "not_saved_already_approved", message: "The page already has an approved fix, so the draft wasn't saved.", ...drafted },
        };
      }
      await deps.autopilot.save({ ...c, pages: { ...c.pages, [path]: s.fix } });
      return {
        text: [
          `Drafted for ${c.site}${path}:`,
          `Title (${s.fix.title!.length} chars): ${s.fix.title}`,
          `Description (${s.fix.description!.length} chars): ${s.fix.description}`,
          `Before: title "${s.fix.before?.title ?? "none"}", description "${s.fix.before?.description ?? "none"}"`,
          "",
          "Saved in Populr as waiting for the owner's approval. Once approved, get_seo_fixes returns it.",
        ].join("\n"),
        data: { status: "saved", ...drafted },
      };
    },
  },
  {
    name: "approve_page_fix",
    effect: "Approves a fix — live via the snippet, if installed",
    title: "Approve a page's title and description",
    description: "Approves the drafted title and description for a page — as drafted, or with your edits — so get_seo_fixes returns it to apply in code. Ask the user first, and show them the exact text: if Populr's snippet is installed on the site, an approved fix goes live through it straight away.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Page path, e.g. / or /pricing" },
        title: { type: "string", description: "The title to approve, if not the drafted one (15–65 characters works best)" },
        description: { type: "string", description: "The description to approve, if not the drafted one (70–170 characters)" },
      },
      required: ["path"],
      additionalProperties: false,
    },
    outputSchema: out(["approved", "nothing_to_approve", "not_set_up"], { path: str_, title: str_, description: str_ }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    async run(ws, a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const path = pagePath(str(a.path) || "/");
      const prev = c.pages[path];
      const title = fixText(a.title, 70) ?? prev?.title;
      const description = fixText(a.description, 170) ?? prev?.description;
      if (!title && !description) {
        const message = `There's no draft for ${path} to approve. Call draft_page_fix for it first, or pass a title and description.`;
        return { text: message, data: { status: "nothing_to_approve", message, path } };
      }
      await deps.autopilot.save({ ...c, pages: { ...c.pages, [path]: { title, description, status: "approved", before: prev?.before, at: Date.now() } } });
      return {
        text: [`Approved for ${path}:`, title ? `Title: ${title}` : "Title: unchanged", description ? `Description: ${description}` : "Description: unchanged", "", c.enabled ? "Populr's snippet is switched on, so this is now live wherever it's installed. Apply it in code too (get_seo_fixes) so every crawler sees it." : "Next: get_seo_fixes, then apply it in the page's code."].join("\n"),
        data: { status: "approved", path, ...(title ? { title } : {}), ...(description ? { description } : {}) },
      };
    },
  },
  {
    name: "generate_llms_txt",
    title: "Generate llms.txt",
    description: "Builds an llms.txt for the managed site from the owner's business details and the approved page titles and descriptions — a plain map of the site for AI assistants. Save it at the site root as /llms.txt.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: out(["ok", "not_set_up", "needs_business_details"], { site: str_, content: { type: "string", description: "The llms.txt file. Save it at the site root (public/llms.txt in most frameworks)." } }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(ws, _a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const content = llmsTxt(c);
      if (!content) {
        const message = "Fill in the business details in Populr first — llms.txt starts with what the business is.";
        return { text: message, data: { status: "needs_business_details", message } };
      }
      return { text: `Save this as llms.txt at the root of ${c.site} (in most frameworks: public/llms.txt):\n\n${content}`, data: { status: "ok", site: c.site, content } };
    },
  },
  {
    name: "verify_page",
    title: "Verify fixes are live",
    description: "Fetches a live page of the managed site and checks that its approved title, description and structured data are present in the HTML as served. Use after deploying.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Live URL of a page on the managed site" } }, required: ["url"], additionalProperties: false },
    outputSchema: out(["live", "missing_changes", "no_approved_fixes", "not_set_up"], {
      url: str_,
      checks: { type: "array", items: { type: "object", properties: { label: str_, ok: { type: "boolean" } }, required: ["label", "ok"] } },
      missing: { type: "integer", description: "How many approved changes aren't in the served HTML yet." },
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(ws, a, deps) {
      const c = await config(ws, deps);
      if (!c) return notSetUp();
      const url = str(a.url, 2000);
      let u: URL;
      try { u = new URL(url); } catch { return { text: "Give a full URL starting with https://", isError: true }; }
      if (u.hostname.replace(/^www\./, "") !== new URL(c.site).hostname.replace(/^www\./, "")) {
        return { text: `${u.hostname} isn't the site Populr manages for this workspace (${c.site}).`, isError: true };
      }
      let html: string;
      try { html = await fetchHtml(u.toString(), deps); } catch { return { text: `Couldn't fetch ${url}.`, isError: true }; }
      const fix = approvedFixes(c)[pagePath(u.pathname)] ?? { jsonld: buildJsonLd(c, pagePath(u.pathname)) };
      const page = readPage(html);
      const types = new Set([...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => {
        try { const d = JSON.parse(m[1]); return [d, ...(d["@graph"] ?? [])].map((x: { "@type"?: string }) => x?.["@type"]).filter(Boolean); } catch { return []; }
      }));
      const rows: string[] = [];
      const checks: { label: string; ok: boolean }[] = [];
      let missing = 0;
      const check = (ok: boolean, label: string) => { rows.push(`${ok ? "✓" : "✗"} ${label}`); checks.push({ label, ok }); if (!ok) missing++; };
      if (fix.title) check(page.title === fix.title, `Title ${page.title === fix.title ? "matches" : `is "${page.title ?? "none"}", approved "${fix.title}"`}`);
      if (fix.description) check(page.description === fix.description, `Description ${page.description === fix.description ? "matches" : "doesn't match the approved one"}`);
      for (const j of fix.jsonld) check(types.has(String(j["@type"])), `Structured data ${j["@type"]} ${types.has(String(j["@type"])) ? "present" : "missing"}`);
      if (!rows.length) {
        const message = `No approved fixes for ${u.pathname}.`;
        return { text: message, data: { status: "no_approved_fixes", message, url, checks: [], missing: 0 } };
      }
      return {
        text: [`${url}: ${missing ? `${missing} change(s) not in the served HTML yet` : "every approved change is live"}`, ...rows].join("\n"),
        data: { status: missing ? "missing_changes" : "live", url, checks, missing },
      };
    },
  },
];

export function findTool(name: string): Tool | undefined {
  return TOOLS.find((t) => t.name === name);
}
