import { CRAWLERS, parseRobots, verdictFor, type RobotsGroup } from "../tools/robots";
import { SEPARATORS } from "./llms-format";
import { approxWidth, DESCRIPTION, fitToWidth, TITLE } from "../tools/serp";

// Checking a whole website, the way a crawler meets it.
//
// The pages are read as they're served, not as the source reads: a title built from a
// template, a layout or a CMS is only known once the page is rendered. The same code runs in
// two places: in the Populr SEO extension, against the site on the developer's own machine,
// and on Populr's server for the audit_site tool. It's given a function that fetches, so it
// has no idea which one it's in. Nothing here calls a model and nothing is estimated: a
// problem is something that was read off a page, and the count of checks is a count.
//
// Imports are relative because the extension bundles this file from outside the app.

export type Got = { url: string; status: number; text: string; type?: string; robotsTag?: string };
/** Fetches one address, following redirects. Null when nothing answered. */
export type Getter = (url: string) => Promise<Got | null>;

export type PageFacts = {
  path: string;
  url: string;
  status: number;
  /** The path it redirected to, when that's a different page. */
  redirectedTo: string | null;
  title: string | null;
  description: string | null;
  h1: string[];
  canonical: string | null;
  noindex: boolean;
  lang: string | null;
  viewport: boolean;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  siteName: string | null;
  ldTypes: string[];
  ldErrors: string[];
  /** The src of each image with no alt attribute at all. alt="" is a decision, and counts as one. */
  imagesWithoutAlt: string[];
  images: number;
  links: string[];
  words: number;
  /** The start of the text in the HTML: what a reader that doesn't run JavaScript gets. */
  text: string;
  /** The HTML has scripts and next to no text: the page is drawn in the browser. */
  clientOnly: boolean;
  /** Where a <meta http-equiv="refresh"> sends people straight away. */
  refreshTo: string | null;
  linkedFrom: string[];
};

export type Severity = "error" | "warning" | "tip";

export const RULES = {
  "page-broken": { severity: "error", label: "Broken page" },
  "client-only": { severity: "error", label: "Empty without JavaScript" },
  "noindex": { severity: "tip", label: "Hidden from search" },
  "title-missing": { severity: "error", label: "No title" },
  "title-long": { severity: "warning", label: "Title gets cut off" },
  "title-short": { severity: "tip", label: "Title says very little" },
  "title-duplicate": { severity: "warning", label: "Same title as another page" },
  "description-missing": { severity: "warning", label: "No description" },
  "description-long": { severity: "tip", label: "Description gets cut off" },
  "description-short": { severity: "tip", label: "Description says very little" },
  "description-duplicate": { severity: "warning", label: "Same description as another page" },
  "h1-missing": { severity: "warning", label: "No main heading" },
  "h1-many": { severity: "tip", label: "Several main headings" },
  "canonical-elsewhere": { severity: "warning", label: "Canonical points to another page" },
  "canonical-local": { severity: "error", label: "Canonical points to localhost" },
  "canonical-missing": { severity: "tip", label: "No canonical address" },
  "lang-missing": { severity: "warning", label: "No language set" },
  "viewport-missing": { severity: "error", label: "Not set up for phones" },
  "og-image-missing": { severity: "warning", label: "No picture when shared" },
  "og-image-relative": { severity: "error", label: "Share picture won't load" },
  "jsonld-broken": { severity: "error", label: "Broken structured data" },
  "jsonld-missing": { severity: "warning", label: "No structured data" },
  "image-alt": { severity: "warning", label: "Images with no description" },
  "robots-blocks-site": { severity: "error", label: "robots.txt blocks Google" },
  "robots-blocks-ai": { severity: "warning", label: "robots.txt blocks AI answers" },
  "sitemap-missing": { severity: "warning", label: "No sitemap" },
  "sitemap-wrong": { severity: "warning", label: "Sitemap lists the wrong pages" },
  "sitemap-incomplete": { severity: "tip", label: "Pages missing from the sitemap" },
  "llms-missing": { severity: "tip", label: "No llms.txt" },
} as const satisfies Record<string, { severity: Severity; label: string }>;

export type RuleId = keyof typeof RULES;

export type Problem = {
  rule: RuleId;
  severity: Severity;
  label: string;
  /** The page it's on, or null for a problem with the whole site. */
  path: string | null;
  /** What was found, in one line. */
  found: string;
  why: string;
  fix: string;
  /** Text from the page that helps find it in the source: a title, an image's address. */
  clue?: string;
  /** For a broken page: a page with a link to it, which is where the fix usually goes. */
  linkedFrom?: string;
};

export type SiteFiles = {
  robots: string | null;
  llms: boolean;
  /** `origin` is the public address its links use, when that isn't this machine. */
  sitemap: { found: boolean; paths: string[]; origin: string | null };
};

export type Site = {
  origin: string;
  /** Running on this machine, or read from files: localhost addresses are expected here. */
  local: boolean;
  files: SiteFiles;
  pages: PageFacts[];
  /** How many pages were found but not read, because of the limit. */
  unread: number;
};

export type Report = Site & {
  /** The site's public address, if its pages or sitemap say it. */
  publicOrigin: string | null;
  problems: Problem[];
  checks: { run: number; passed: number };
};

// ── Reading a page ────────────────────────────────────────────────────────────────────

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", middot: "·", bull: "•" };

export function decodeEntities(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[String(name).toLowerCase()] ?? all;
    const n = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
}

const tidy = (s: string) => decodeEntities(s).replace(/\s+/g, " ").trim();
const textOf = (html: string) => tidy(html.replace(/<[^>]*>/g, " "));

/** A tag's attributes. Quoted either way, bare, or with no value at all (`alt`, `hidden`). */
export function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const inside = tag.replace(/^<\/?[a-z][\w:-]*/i, "").replace(/\/?>$/, "");
  for (const m of inside.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g)) {
    const name = m[1].toLowerCase();
    if (!(name in out)) out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

// A ">" inside a quoted value doesn't end the tag: class="[&>svg]:w-4" is common, and valid.
const tagRe = (name: string) => new RegExp(`<${name}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`, "gi");
const tagsOf = (html: string, name: string) => [...html.matchAll(tagRe(name))].map((m) => attrsOf(m[0]));

const NOT_A_PAGE = /\.(xml|jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|gz|dmg|exe|css|js|mjs|json|txt|mp4|webm|mp3|wav|woff2?|ttf|csv|vsix|rss|atom)$/i;
const NOT_CHECKED = /^\/(api|_next|_nuxt|_astro|_app|__nextjs|cdn-cgi|wp-json|wp-admin|wp-content|\.well-known|\.netlify)(\/|$)/i;

/** One path per page: no query, no hash, no trailing slash, no index.html. */
export function cleanPath(pathname: string): string {
  const p = pathname.replace(/\/index\.html?$/i, "/").replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  return p || "/";
}

const isPagePath = (p: string) => !NOT_A_PAGE.test(p) && !NOT_CHECKED.test(p);
const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|.+\.localhost)$/i;

export function readPage(html: string, url: string): Omit<PageFacts, "path" | "status" | "redirectedTo" | "linkedFrom"> {
  const src = html.slice(0, 3_000_000).replace(/<!--[\s\S]*?-->/g, "");
  const ldTypes: string[] = [], ldErrors: string[] = [];
  let scripts = 0;
  // Everything whose text isn't the page's text comes out: code, styles, and drawings, which
  // have <title> elements of their own.
  const doc = src.replace(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi, (_all, attrs: string, body: string) => {
    if ((attrsOf(`<script ${attrs}>`).type ?? "").trim().toLowerCase() !== "application/ld+json") { scripts++; return " "; }
    try {
      const data: unknown = JSON.parse(body.trim());
      const items = (Array.isArray(data) ? data : [data]).flatMap((d) => [d, ...(Array.isArray(d?.["@graph"]) ? d["@graph"] : [])]);
      let typed = false;
      for (const item of items) for (const t of [item?.["@type"]].flat()) if (typeof t === "string") { ldTypes.push(t); typed = true; }
      if (!typed) ldErrors.push("It has no @type, so nothing can tell what it describes");
    } catch (e) {
      ldErrors.push(`It isn't valid JSON${e instanceof Error && e.message ? ` (${e.message.slice(0, 90)})` : ""}`);
    }
    return " ";
  }).replace(/<(style|svg|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");

  const metas = tagsOf(doc, "meta");
  const meta = (...keys: string[]) => {
    for (const k of keys) {
      const t = metas.find((m) => (m.name ?? m.property ?? "").toLowerCase() === k && m.content !== undefined);
      if (t && t.content.trim()) return t.content.replace(/\s+/g, " ").trim();
    }
    return null;
  };
  const title = doc.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1];
  const canonical = tagsOf(doc, "link").find((l) => (l.rel ?? "").toLowerCase().split(/\s+/).includes("canonical"))?.href?.trim();
  const images = tagsOf(doc, "img");
  // A tracking pixel, or an image a screen reader is told to skip, needs no description.
  const needsAlt = (i: Record<string, string>) => !("alt" in i) && i["aria-hidden"] !== "true" && !["presentation", "none"].includes(i.role ?? "") && !(i.width === "1" && i.height === "1");

  const links: string[] = [];
  const here = new URL(url);
  for (const a of tagsOf(doc, "a")) {
    const href = a.href?.trim();
    if (!href || /^(#|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    let u: URL;
    try { u = new URL(href, url); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || bareHost(u.host) !== bareHost(here.host)) continue;
    const p = cleanPath(u.pathname);
    if (isPagePath(p) && !links.includes(p)) links.push(p);
  }

  const body = textOf(doc.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/i, " ").replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, " "));
  const words = body ? body.split(" ").length : 0;
  return {
    url,
    title: title !== undefined ? textOf(title) || null : null,
    description: meta("description"),
    h1: [...doc.matchAll(/<h1(?=[\s>])(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/h1\s*>/gi)].map((m) => textOf(m[1]) || tidy(tagsOf(m[1], "img")[0]?.alt ?? "")),
    canonical: canonical || null,
    noindex: metas.some((m) => /^(robots|googlebot)$/i.test(m.name ?? "") && /\b(noindex|none)\b/i.test(m.content ?? "")),
    lang: tagsOf(doc, "html")[0]?.lang?.trim() || null,
    viewport: meta("viewport") !== null,
    ogTitle: meta("og:title"),
    ogDescription: meta("og:description"),
    ogImage: meta("og:image", "og:image:url", "og:image:secure_url"),
    siteName: meta("og:site_name"),
    ldTypes: [...new Set(ldTypes)],
    ldErrors,
    imagesWithoutAlt: images.filter(needsAlt).map((i) => i.src || i["data-src"] || ""),
    images: images.length,
    links,
    words,
    text: body.slice(0, 1200),
    clientOnly: words < 15 && scripts > 0,
    refreshTo: metas.filter((m) => /^refresh$/i.test(m["http-equiv"] ?? "")).map((m) => (m.content ?? "").match(/^\s*[0-5](?:\.\d+)?\s*[;,]\s*url\s*=\s*['"]?([^'"]+)/i)?.[1]?.trim()).find(Boolean) ?? null,
  };
}

// ── Finding the pages ─────────────────────────────────────────────────────────────────

const looksLikeHtml = (g: Got) => (g.type ? /html/i.test(g.type) : /^\s*(<!doctype|<html|<head|<body)/i.test(g.text));
const locs = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));

export type CheckOptions = {
  maxPages?: number;
  concurrency?: number;
  /** Stop starting new pages after this long. What was read by then is still reported. */
  budgetMs?: number;
  local?: boolean;
  onPage?: (read: number, found: number) => void;
  stopped?: () => boolean;
};

export class SiteCheckError extends Error {}

/** Reads a site: robots.txt, sitemap, llms.txt, and its pages, from the home page outwards. */
export async function readSite(start: string, get: Getter, opts: CheckOptions = {}): Promise<Site> {
  const maxPages = opts.maxPages ?? 60;
  const deadline = Date.now() + (opts.budgetMs ?? 90_000);
  const first = await get(start);
  if (!first) throw new SiteCheckError(`Nothing answered at ${start}.`);
  if (!looksLikeHtml(first)) throw new SiteCheckError(`${start} answered, but not with a web page.`);
  const origin = new URL(first.url).origin;
  const local = opts.local ?? LOCAL_HOST.test(new URL(origin).hostname);

  const [robots, llms] = await Promise.all([get(`${origin}/robots.txt`), get(`${origin}/llms.txt`)]);
  // A site that answers every address with its home page has no robots.txt, whatever the status.
  const plain = (g: Got | null) => (g && g.status === 200 && g.text.trim() && !looksLikeHtml(g) ? g.text : null);
  const robotsText = plain(robots);

  // On a developer's machine the sitemap lists the public address, so only its paths are used.
  const ours = (raw: string): string | null => {
    let u: URL;
    try { u = new URL(raw, origin); } catch { return null; }
    if (!local && bareHost(u.host) !== bareHost(new URL(origin).host)) return null;
    return origin + u.pathname + u.search;
  };
  const named = [...(robotsText ?? "").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => ours(m[1])).filter((u): u is string => !!u);
  const sitemapPaths = new Set<string>();
  let sitemapFound = false;
  let publicFromSitemap: string | null = null;
  const readMap = async (address: string, depth: number): Promise<void> => {
    const got = await get(address);
    if (!got || got.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(got.text)) return;
    sitemapFound = true;
    const list = locs(got.text);
    if (/<sitemapindex\b/i.test(got.text)) {
      if (depth < 1) await Promise.all(list.slice(0, 5).map(ours).filter((u): u is string => !!u).map((u) => readMap(u, depth + 1)));
      return;
    }
    for (const l of list) {
      try {
        const u = new URL(l, origin);
        if (!LOCAL_HOST.test(u.hostname)) publicFromSitemap ??= u.origin;
        if (ours(l)) sitemapPaths.add(cleanPath(u.pathname));
      } catch { /* not an address */ }
    }
  };
  await Promise.all([...new Set(named.length ? named : [`${origin}/sitemap.xml`])].slice(0, 3).map((u) => readMap(u, 0)));

  const groups = parseRobots(robotsText ?? "");
  const siteBlocked = !verdictFor(groups, "Googlebot", "/").allowed;
  // A page robots.txt keeps out is out on purpose. If it blocks everything, that's the
  // problem, and the pages are still worth reading.
  const wanted = (p: string) => isPagePath(p) && (siteBlocked || verdictFor(groups, "Googlebot", p).allowed);

  // The home page's own links first, then the rest, taking turns between sections, so three
  // hundred blog posts don't use up the pages before anything else is read.
  const queue: { path: string; i: number }[] = [];
  const known = new Set<string>();
  const linkedFrom = new Map<string, string[]>();
  const taken = new Map<string, number>();
  const section = (p: string) => (p.split("/").length > 2 ? p.split("/")[1] : "");
  const add = (p: string) => { if (!known.has(p) && wanted(p)) { known.add(p); queue.push({ path: p, i: known.size }); } };
  const next = () => {
    let best = -1;
    const cost = (q: { path: string; i: number }) => (section(q.path) ? taken.get(section(q.path)) ?? 0 : 0) * 1e6 + q.path.split("/").length * 1e4 + q.i;
    for (let k = 0; k < queue.length; k++) if (best < 0 || cost(queue[k]) < cost(queue[best])) best = k;
    const [q] = queue.splice(best, 1);
    taken.set(section(q.path), (taken.get(section(q.path)) ?? 0) + 1);
    return q.path;
  };

  const pages = new Map<string, PageFacts>();
  const keep = (path: string, got: Got) => {
    if (got.status < 400 && !looksLikeHtml(got)) return;
    const landed = cleanPath(new URL(got.url).pathname);
    const facts = readPage(got.text, got.url);
    pages.set(path, {
      ...facts, path, status: got.status, linkedFrom: [],
      redirectedTo: new URL(got.url).origin !== origin ? got.url : landed !== path ? landed : facts.refreshTo,
      noindex: facts.noindex || /\b(noindex|none)\b/i.test(got.robotsTag ?? ""),
    });
    for (const l of facts.links) {
      if (l !== path) linkedFrom.set(l, [...(linkedFrom.get(l) ?? []), path]);
      if (got.status < 400) add(l);
    }
    opts.onPage?.(pages.size, known.size);
  };

  const startPath = cleanPath(new URL(first.url).pathname);
  known.add(startPath);
  keep(startPath, first);
  add("/");
  for (const p of sitemapPaths) add(p);

  let reading = 0;
  const worker = async () => {
    for (;;) {
      if (opts.stopped?.() || Date.now() > deadline || pages.size + reading >= maxPages) return;
      if (!queue.length) {
        // Another worker may be about to find more links.
        if (!reading) return;
        await new Promise((r) => setTimeout(r, 25));
        continue;
      }
      const path = next();
      reading++;
      try {
        const got = await get(origin + path);
        if (got) keep(path, got);
      } finally { reading--; }
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 6 }, worker));

  const list = [...pages.values()].map((p) => ({ ...p, linkedFrom: linkedFrom.get(p.path) ?? [] }));
  list.sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
  const files: SiteFiles = { robots: robotsText, llms: plain(llms) !== null, sitemap: { found: sitemapFound, paths: [...sitemapPaths], origin: publicFromSitemap } };
  return { origin, local, files, pages: list, unread: queue.length };
}

/** Reads one page again, for when its source has just been saved. */
export async function readOne(site: Site, path: string, get: Getter): Promise<PageFacts | null> {
  const got = await get(site.origin + path);
  if (!got || (got.status < 400 && !looksLikeHtml(got))) return null;
  const facts = readPage(got.text, got.url);
  const landed = cleanPath(new URL(got.url).pathname);
  return {
    ...facts, path, status: got.status, linkedFrom: site.pages.find((p) => p.path === path)?.linkedFrom ?? [],
    redirectedTo: landed !== path ? landed : facts.refreshTo,
    noindex: facts.noindex || /\b(noindex|none)\b/i.test(got.robotsTag ?? ""),
  };
}

// ── Judging it ────────────────────────────────────────────────────────────────────────

const width = { title: (t: string) => approxWidth(t, TITLE.sizePx), description: (t: string) => approxWidth(t, DESCRIPTION.sizePx) };
const cutTitle = (t: string) => fitToWidth(t, TITLE.maxPx, width.title);
const cutDescription = (t: string) => fitToWidth(t, DESCRIPTION.maxPx, width.description);

/** How the page's title and description look in a Google result, cut where Google cuts them. */
export function googlePreview(p: Pick<PageFacts, "title" | "description" | "text">): { title: string; description: string; borrowed: boolean } {
  return {
    title: p.title ? cutTitle(p.title).shown : "Untitled",
    description: cutDescription(p.description ?? p.text ?? "").shown,
    borrowed: !p.description,
  };
}

const quote = (s: string, max = 80) => `“${s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s}”`;
const listed = (items: string[], max = 4) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", "));

/** The pages that count: ones that load, stay where they are, and aren't hidden on purpose. */
export const indexable = (p: PageFacts) => p.status < 400 && !p.redirectedTo && !p.noindex;

function publicOriginOf(site: Site): string | null {
  if (!site.local) return site.origin;
  const from = (raw: string | null) => {
    try { const u = new URL(raw ?? ""); return /^https?:$/.test(u.protocol) && !LOCAL_HOST.test(u.hostname) ? u.origin : null; } catch { return null; }
  };
  for (const p of site.pages) { const o = from(p.canonical); if (o) return o; }
  return site.files.sitemap.origin;
}

/** Everything that's wrong, most serious first. `ignore` leaves out rules someone turned off. */
export function judge(site: Site, opts: { ignore?: readonly string[] } = {}): Report {
  const off = new Set(opts.ignore ?? []);
  const problems: Problem[] = [];
  let run = 0;
  // Every rule is counted each time it's looked at, so "checks passed" is a count and not a score.
  const check = (rule: RuleId, path: string | null, wrong: false | null | undefined | { found: string; why: string; fix: string; clue?: string; linkedFrom?: string; severity?: Severity }) => {
    if (off.has(rule)) return;
    run++;
    if (wrong) problems.push({ rule, severity: RULES[rule].severity, label: RULES[rule].label, path, ...wrong });
  };

  const good = site.pages.filter(indexable);
  const firstWith = (key: "title" | "description") => {
    const seen = new Map<string, string>();
    for (const p of good) { const v = p[key]?.toLowerCase(); if (v && !seen.has(v)) seen.set(v, p.path); }
    return seen;
  };
  const titles = firstWith("title"), descriptions = firstWith("description");
  const inSitemap = new Set(site.files.sitemap.paths);

  for (const p of site.pages) {
    // Behind a login: not the site's business to show to a crawler.
    if (p.status === 401 || p.status === 403) continue;
    check("page-broken", p.path, p.status >= 400 && {
      found: `${p.status === 404 || p.status === 410 ? "This page doesn't exist" : `This page fails to load`} (${p.status})${p.linkedFrom.length ? `. Linked from ${listed([...new Set(p.linkedFrom)])}` : inSitemap.has(p.path) ? ". Listed in the sitemap" : ""}`,
      why: "People and search engines that follow the link reach an error.",
      fix: p.status >= 500 ? "Find out why the page crashes and fix it." : "Change the links to a page that exists, or bring the page back.",
      clue: p.path,
      ...(p.linkedFrom[0] ? { linkedFrom: p.linkedFrom[0] } : {}),
    });
    if (p.status >= 400 || p.redirectedTo) continue;
    check("noindex", p.path, p.noindex && {
      found: "The page asks search engines not to show it",
      why: p.path === "/" ? "Your home page can't appear in Google while this is there." : "It can't appear in Google. That's right for a login or thank-you page, and a mistake anywhere else.",
      fix: "Remove noindex if people should be able to find this page.",
      severity: p.path === "/" ? "error" : "tip",
      clue: "noindex",
    });
    if (p.noindex) continue;

    check("client-only", p.path, p.clientOnly && {
      found: `The HTML holds ${p.words === 0 ? "no text" : `only ${p.words} word${p.words === 1 ? "" : "s"}`}. The rest is drawn by JavaScript`,
      why: "Most AI crawlers and every link preview read only the HTML, so to them this page is blank.",
      fix: "Render the page on the server or at build time, so its text is in the HTML.",
    });
    check("title-missing", p.path, !p.title && {
      found: "The page has no title",
      why: "The title is the blue line people click in Google, and the strongest hint about what the page is.",
      fix: "Add a title of up to about 60 characters that says what this page is.",
    });
    if (p.title) {
      const cut = cutTitle(p.title);
      const twin = titles.get(p.title.toLowerCase());
      const copied = twin !== undefined && twin !== p.path;
      // The widths are close, not exact, so a title just over the line isn't worth anyone's time.
      const long = cut.truncated && (p.title.length > 60 || cut.px > TITLE.maxPx * 1.06);
      check("title-long", p.path, long && {
        found: `${p.title.length} characters. Google shows ${quote(cut.shown, 90)}`,
        why: "The end is cut off, so whatever is there isn't read.",
        fix: "Shorten it so it fits, with what matters first. About 60 characters is safe.",
        clue: p.title,
      });
      check("title-short", p.path, !copied && p.title.length < 15 && {
        found: `${quote(p.title)} is ${p.title.length} characters`,
        why: "There's room for about 60 characters to say what the page offers.",
        fix: "Say what the page is and who it's for.",
        clue: p.title,
      });
      check("title-duplicate", p.path, copied && {
        found: `${quote(p.title)} is also the title of ${twin}`,
        why: "Search engines can't tell the pages apart, and may show only one.",
        fix: "Give this page a title of its own.",
        clue: p.title,
      });
    }
    check("description-missing", p.path, !p.description && {
      found: "The page has no description",
      why: "Google picks some text from the page to show under the title, and it's often a menu or a cookie notice.",
      fix: "Add one or two sentences, up to about 155 characters, on what the page offers.",
    });
    if (p.description) {
      const twin = descriptions.get(p.description.toLowerCase());
      const copied = twin !== undefined && twin !== p.path;
      check("description-long", p.path, cutDescription(p.description).truncated && p.description.length > 165 && {
        found: `${p.description.length} characters. The end is cut off in Google`,
        why: "The last words aren't shown.",
        fix: "Shorten it to about 155 characters, or put what matters first.",
        clue: p.description,
      });
      check("description-short", p.path, !copied && p.description.length < 50 && {
        found: `${quote(p.description)} is ${p.description.length} characters`,
        why: "There's room for about 155 characters to give people a reason to click.",
        fix: "Say what the page offers, in one or two sentences.",
        clue: p.description,
      });
      check("description-duplicate", p.path, copied && {
        found: `The same description as ${twin}`,
        why: "It says nothing about this page in particular.",
        fix: "Write a description for this page.",
        clue: p.description,
      });
    }
    if (!p.clientOnly) {
      check("h1-missing", p.path, !p.h1.length && {
        found: "No <h1> on the page",
        why: "The main heading tells people and search engines what the page is about.",
        fix: "Make the page's main heading an <h1>.",
      });
      check("h1-many", p.path, p.h1.length > 1 && {
        found: `${p.h1.length} main headings: ${listed(p.h1.map((h) => quote(h || "empty", 40)), 3)}`,
        why: "Google copes with this, but one main heading makes the subject clear.",
        fix: "Keep one <h1> and make the others <h2>.",
        clue: p.h1[1],
      });
      check("image-alt", p.path, p.imagesWithoutAlt.length > 0 && {
        found: `${p.imagesWithoutAlt.length} of ${p.images} image${p.images === 1 ? "" : "s"} ${p.imagesWithoutAlt.length === 1 ? "has" : "have"} no alt text`,
        why: "Screen readers and image search can't tell what's in the picture.",
        fix: "Add alt text that says what the picture shows, or alt=\"\" if it's only decoration.",
        clue: p.imagesWithoutAlt[0],
      });
    }
    let canonical: URL | null = null;
    try { canonical = p.canonical ? new URL(p.canonical, p.url) : null; } catch { /* not an address */ }
    check("canonical-missing", p.path, !p.canonical && {
      found: "The page doesn't name its own address",
      why: "The same page with ?utm_source= on the end can be treated as a second page.",
      fix: "Add a canonical link with the page's public address.",
    });
    check("canonical-local", p.path, !site.local && !!canonical && LOCAL_HOST.test(canonical.hostname) && {
      found: `The canonical address is ${p.canonical}`,
      why: "It tells search engines the real page is on your own computer.",
      fix: "Set the site's public address in your settings and deploy again.",
      clue: "localhost",
    });
    check("canonical-elsewhere", p.path, !!canonical && !LOCAL_HOST.test(canonical.hostname) && cleanPath(canonical.pathname) !== p.path && {
      found: `The canonical address is ${cleanPath(canonical.pathname)}`,
      why: "It asks search engines to show that page and leave this one out.",
      fix: "Point it at this page, unless this page really is a copy.",
      clue: "canonical",
    });
    check("lang-missing", p.path, !p.lang && {
      found: "The <html> tag has no lang",
      why: "Browsers and screen readers have to guess the language.",
      fix: "Add lang to the <html> tag, like lang=\"en\".",
      clue: "<html",
    });
    check("viewport-missing", p.path, !p.viewport && {
      found: "The page has no viewport setting",
      why: "Phones show it as a tiny desktop page.",
      fix: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.",
      clue: "<head",
    });
    check("og-image-missing", p.path, !p.ogImage && {
      found: "No picture is set for shared links",
      why: "On WhatsApp, LinkedIn and X the link shows with no picture.",
      fix: "Add an og:image, 1200 by 630 pixels.",
    });
    check("og-image-relative", p.path, !!p.ogImage && !/^https?:\/\//i.test(p.ogImage) && {
      found: `The picture's address is ${p.ogImage}`,
      why: "Apps that show link previews need the full address, so they show no picture.",
      fix: "Use the full address, starting with https://.",
      clue: p.ogImage ?? undefined,
    });
    check("jsonld-broken", p.path, p.ldErrors.length > 0 && {
      found: p.ldErrors[0],
      why: "Search engines skip structured data they can't read.",
      fix: "Correct the JSON-LD block.",
      clue: "ld+json",
    });
    if (p.path === "/") {
      check("jsonld-missing", p.path, !p.ldTypes.length && !p.ldErrors.length && {
        found: "The home page has no structured data",
        why: "Google and AI assistants have to guess who runs this site and what it does.",
        fix: "Add JSON-LD that describes the business: its name, what it is, and how to reach it.",
      });
    }
  }

  // ── The whole site
  const groups: RobotsGroup[] = parseRobots(site.files.robots ?? "");
  const blocked = !verdictFor(groups, "Googlebot", "/").allowed;
  check("robots-blocks-site", null, blocked && {
    found: "robots.txt tells Google to stay away from the whole site",
    why: "None of your pages can be read, so none can rank.",
    fix: "Remove the “Disallow: /” line that applies to every crawler.",
    clue: "Disallow",
  });
  const shut = CRAWLERS.filter((c) => c.kind === "answers" && !verdictFor(groups, c.agent, "/").allowed);
  check("robots-blocks-ai", null, !blocked && shut.length > 0 && {
    found: `${listed(shut.map((c) => c.agent))} can't read the site`,
    why: `${listed([...new Set(shut.map((c) => c.owner))])} can't show or quote your pages in answers.`,
    fix: "Allow these crawlers in robots.txt, unless you blocked them on purpose.",
    clue: shut[0]?.agent,
  });
  check("sitemap-missing", null, !site.files.sitemap.found && {
    found: "There's no /sitemap.xml",
    why: "It's how search engines find new pages without waiting to stumble on a link.",
    fix: "Generate a sitemap that lists every public page, and name it in robots.txt.",
  });
  if (site.files.sitemap.found) {
    const wrong = site.pages.filter((p) => inSitemap.has(p.path) && (p.status >= 400 || p.redirectedTo || p.noindex));
    check("sitemap-wrong", null, wrong.length > 0 && {
      found: listed(wrong.map((p) => `${p.path} (${p.status >= 400 ? p.status : p.redirectedTo ? "redirects" : "noindex"})`)),
      why: "A sitemap should list only pages that load and can be shown.",
      fix: "Take these pages out of the sitemap, or fix them.",
    });
    const missing = good.filter((p) => !inSitemap.has(p.path));
    check("sitemap-incomplete", null, missing.length > 0 && {
      found: listed(missing.map((p) => p.path)),
      why: "Search engines may take longer to find them.",
      fix: "Add these pages to the sitemap.",
    });
  }
  check("llms-missing", null, !site.files.llms && {
    found: "There's no /llms.txt",
    why: "It's a plain map of your site that some AI assistants read. It's optional, and quick to add.",
    fix: "Create one with “Populr: Create llms.txt”.",
  });

  const order: Record<Severity, number> = { error: 0, warning: 1, tip: 2 };
  const rank = Object.keys(RULES);
  problems.sort((a, b) => order[a.severity] - order[b.severity] || rank.indexOf(a.rule) - rank.indexOf(b.rule) || (a.path ?? "").localeCompare(b.path ?? ""));
  return { ...site, publicOrigin: publicOriginOf(site), problems, checks: { run, passed: run - problems.length } };
}

/** What the site calls itself: og:site_name, or the part its titles have in common. */
export function brandOf(pages: PageFacts[]): string | null {
  const named = pages.find((p) => p.siteName)?.siteName;
  if (named) return named;
  const seen = new Map<string, number>();
  for (const p of pages) for (const part of new Set((p.title ?? "").split(SEPARATORS).map((s) => s.trim()))) if (part) seen.set(part, (seen.get(part) ?? 0) + 1);
  const [best] = [...seen].filter(([s, n]) => n > 1 && s.length <= 40).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
  return best?.[0] ?? null;
}

/** Problems of one kind together: "No description", on four pages. */
export function byRule(problems: Problem[]): { rule: RuleId; severity: Severity; label: string; items: Problem[] }[] {
  const out = new Map<string, { rule: RuleId; severity: Severity; label: string; items: Problem[] }>();
  for (const p of problems) {
    const key = `${p.severity}:${p.rule}`;
    const g = out.get(key) ?? { rule: p.rule, severity: p.severity, label: p.label, items: [] };
    g.items.push(p);
    out.set(key, g);
  }
  return [...out.values()];
}

export const countOf = (r: Report, s: Severity) => r.problems.filter((p) => p.severity === s).length;

/** The report as text, for an assistant to read and act on. */
export function reportText(r: Report): string {
  const lines = [
    `Checked ${r.pages.length} page${r.pages.length === 1 ? "" : "s"} of ${r.origin}, as served.${r.unread ? ` ${r.unread} more were found and not read.` : ""}`,
    `${r.checks.passed} of ${r.checks.run} checks pass.`,
    "",
  ];
  if (!r.problems.length) return [...lines, "No problems found."].join("\n");
  const heads: Record<Severity, string> = { error: "Fix first", warning: "Worth fixing", tip: "Small improvements" };
  for (const s of ["error", "warning", "tip"] as const) {
    const groups = byRule(r.problems.filter((p) => p.severity === s));
    if (!groups.length) continue;
    lines.push(`## ${heads[s]}`);
    for (const g of groups) {
      lines.push(`- ${g.label}. ${g.items[0].why} ${g.items[0].fix}`);
      for (const i of g.items.slice(0, 15)) lines.push(`  - ${i.path ? `${i.path}: ` : ""}${i.found}`);
      if (g.items.length > 15) lines.push(`  - and ${g.items.length - 15} more pages`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
