// Finding the file behind a page.
//
// The check reads pages as they're served; the fix goes in a file. This works out which one,
// from the routing conventions of the frameworks people use, and then which line, by looking
// for the words that were on the page. No `vscode` import, so it's tested in plain Node.
//
// It only ever says "this file, about here". When it can't tell, it says nothing rather than
// opening the wrong file.

import { SEPARATORS } from "../../../lib/seo/llms-format";
import type { Problem, RuleId } from "../../../lib/seo/site-check";

export type Route = { file: string; pattern: RegExp; dynamic: number; example: string };

/** Files worth asking the editor for: anything that could be a page, a layout or a head. */
export const SOURCE_GLOB = "**/*.{tsx,jsx,ts,js,mdx,md,astro,svelte,vue,html}";
/** Files a site is made of, for telling its changes from other work. */
export const SOURCE_FILE = /\.(tsx|jsx|ts|js|mdx?|astro|svelte|vue|html|txt|xml)$/;
export const SOURCE_EXCLUDE = "**/{node_modules,.next,.nuxt,.output,.svelte-kit,.astro,.git,dist,build,out,coverage,vendor,.vercel,.netlify}/**";

const esc = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** Turns route segments into a pattern: [slug], $slug and [...rest] match what they'd match. */
function route(file: string, segments: string[]): Route {
  let source = "", example = "", dynamic = 0;
  for (const s of segments) {
    if (/^\[\[\.\.\..+\]\]$/.test(s)) { source += "(?:/.+)?"; dynamic += 3; }
    else if (/^\[\.\.\..+\]$/.test(s) || s === "$") { source += "/.+"; dynamic += 2; example += "/…"; }
    else if (/^\[\[.+\]\]$/.test(s)) { source += "(?:/[^/]+)?"; dynamic += 1; }
    else if (/\[.+\]/.test(s)) { source += `/${s.split(/\[[^\]]+\]/).map(esc).join("[^/]+")}`; dynamic += 1; example += "/…"; }
    else if (/^\$.+/.test(s) || /^:/.test(s)) { source += "/[^/]+"; dynamic += 1; example += "/…"; }
    else { source += `/${esc(s)}`; example += `/${s}`; }
  }
  return { file, pattern: new RegExp(`^${source || "/"}$`), dynamic, example: example || "/" };
}

const split = (dir: string) => dir.split("/").filter(Boolean);

/** Paths are relative to the project, with forward slashes. `roots` are folders with a package.json. */
export function routesOf(files: string[], roots: string[] = [""]): Route[] {
  const out: Route[] = [];
  const byLength = [...new Set(["", ...roots.map((r) => r.replace(/^\/+|\/+$/g, ""))])].sort((a, b) => b.length - a.length);
  const hasApp = files.some((f) => /(^|\/)app\/(.*\/)?page\.(tsx|jsx|ts|js|mdx?)$/.test(f));
  for (const file of files) {
    const root = byLength.find((r) => !r || file.startsWith(`${r}/`)) ?? "";
    const f = root ? file.slice(root.length + 1) : file;
    let m: RegExpMatchArray | null;

    // Next.js, App Router: (groups) and @slots aren't in the address.
    if ((m = f.match(/^(?:src\/)?app\/((?:.*\/)?)page\.(?:tsx|jsx|ts|js|mdx?)$/))) {
      const parts = split(m[1]);
      if (parts.some((p) => /^\(\.{1,3}\)/.test(p) || p.startsWith("_"))) continue;
      out.push(route(file, parts.filter((p) => !/^\(.+\)$/.test(p) && !p.startsWith("@"))));
      continue;
    }
    // SvelteKit
    if ((m = f.match(/^src\/routes\/((?:.*\/)?)\+page\.(?:svelte|md|svx)$/))) {
      out.push(route(file, split(m[1]).filter((p) => !/^\(.+\)$/.test(p)).map((p) => p.replace(/=[^\]]+/, ""))));
      continue;
    }
    // Remix and React Router: dots are slashes, a leading _ isn't in the address.
    if ((m = f.match(/^app\/routes\/(.+)\.(?:tsx|jsx|mdx)$/)) && !hasApp) {
      const name = m[1].replace(/\/(route|index)$/, "");
      const parts = name.split(/[./]/).filter((p) => p && p !== "_index" && p !== "index" && !p.startsWith("_")).map((p) => p.replace(/_$/, ""));
      out.push(route(file, parts));
      continue;
    }
    // Next.js (pages), Astro, Nuxt and Gatsby: the folder is the address.
    if ((m = f.match(/^(?:src\/|app\/)?pages\/(.+)\.(tsx|jsx|js|ts|mdx?|astro|vue|html)$/))) {
      if (/^(api\/|_app$|_document$|_error$|404$|500$)/.test(m[1]) || (/^(ts|js)$/.test(m[2]) && /\.(xml|json|txt)$/.test(m[1]))) continue;
      out.push(route(file, split(m[1]).filter((p, i, all) => !(p === "index" && i === all.length - 1))));
      continue;
    }
    // Plain HTML. public/ and static/ are served from the root.
    if ((m = f.match(/^(?:(?:public|static|www|site|docs)\/)?(.+)\.html?$/)) && !/^(src|app|tests?|components|templates|partials|_includes|_layouts)\//.test(f)) {
      const parts = split(m[1]);
      const name = parts[parts.length - 1];
      if (name === "index") out.push(route(file, parts.slice(0, -1)));
      else {
        out.push(route(file, parts));
        out.push(route(file, [...parts.slice(0, -1), `${name}.html`]));
      }
    }
  }
  return out;
}

/** The file that makes this page: the most exact route that matches its address. */
export function fileFor(path: string, routes: Route[]): string | null {
  const hits = routes.filter((r) => r.pattern.test(path) || (path !== "/" && r.pattern.test(decodeURIComponent(path))));
  if (!hits.length) return null;
  hits.sort((a, b) => a.dynamic - b.dynamic || a.file.length - b.file.length);
  return hits[0].file;
}

const LAYOUT = /(^|\/)(layout\.(tsx|jsx|ts|js)|\+layout\.svelte)$/;
const ROOT_FILE = /(^|\/)((src\/)?app\.html|index\.html|(src\/|app\/)?pages\/_document\.(tsx|jsx|js)|(src\/|app\/)?pages\/_app\.(tsx|jsx|js)|app\/root\.(tsx|jsx)|nuxt\.config\.(ts|js)|src\/layouts\/[^/]+\.astro|app\.vue)$/;

/** Files that wrap a page, nearest first: its folder's layout, then the ones above it. */
export function wrappersOf(file: string | null, files: string[]): string[] {
  // A plain HTML page is the whole document. Another page's index.html has nothing to do with it.
  if (file && /\.html?$/.test(file)) return [];
  const layouts = file ? files.filter((f) => LAYOUT.test(f) && file.startsWith(f.slice(0, f.lastIndexOf("/") + 1))).sort((a, b) => b.length - a.length) : [];
  const roots = files.filter((f) => ROOT_FILE.test(f) && f !== file && !/(^|\/)(public|static)\//.test(f)).sort((a, b) => a.length - b.length);
  const top = file ? [] : files.filter((f) => /^(src\/)?app\/layout\.(tsx|jsx|js)$/.test(f));
  return [...new Set([...layouts, ...top, ...roots])];
}

// Rules about the document around the page: they're fixed once, in the outermost layout.
const OUTER: ReadonlySet<RuleId> = new Set(["lang-missing", "viewport-missing"]);

/** Files at the site's root that aren't pages. */
export function siteFileFor(rule: RuleId, files: string[]): string | null {
  const find = (re: RegExp) => files.filter((f) => re.test(f)).sort((a, b) => a.length - b.length)[0] ?? null;
  if (rule.startsWith("robots-")) return find(/(^|\/)((public|static)\/robots\.txt|(src\/)?app\/robots\.(ts|js|txt)|robots\.txt)$/);
  if (rule.startsWith("sitemap-") && rule !== "sitemap-missing") return find(/(^|\/)((public|static)\/sitemap\.xml|(src\/)?app\/sitemap\.(ts|js|xml)|sitemap\.xml|next-sitemap\.config\.(js|cjs|mjs|ts))$/);
  return null;
}

/** Where to look for a problem, best guess first. */
export function candidatesFor(p: Problem, routes: Route[], files: string[]): string[] {
  if (p.path === null) { const f = siteFileFor(p.rule, files); return f ? [f] : []; }
  const own = fileFor(p.path, routes);
  if (p.rule === "page-broken") {
    const linking = p.linkedFrom ? fileFor(p.linkedFrom, routes) : null;
    return [...new Set([...(own ? [own] : []), ...(linking ? [linking, ...wrappersOf(linking, files)] : [])])];
  }
  const around = wrappersOf(own, files);
  const list = OUTER.has(p.rule) ? [...around.reverse(), ...(own ? [own] : [])] : [...(own ? [own] : []), ...around];
  return [...new Set(list)];
}

// Where a file says what goes in the page's head. A title anywhere else in the file is a
// heading, a prop or a comment, and pointing at one of those is worse than pointing at nothing.
const HEAD_STARTS = [
  /^export (?:const (?:metadata|generateMetadata|meta|head|Head|frontmatter)|(?:async )?function (?:generateMetadata|meta|Head|head))\b/m,
  /\b(?:useHead|useSeoMeta|useServerSeoMeta|definePageMeta|defineNuxtConfig)\(/, /<svelte:head[\s>]/, /<(?:Head|Helmet)[\s>]/, /<head[\s>]/, /<title[\s>]/, /^---\r?\n/,
];
const headOf = (text: string): number | null => {
  const at = HEAD_STARTS.map((re) => re.exec(text)?.index).filter((i): i is number => i !== undefined);
  return at.length ? Math.min(...at) : null;
};

const TITLE_LINE = [/\btitle\s*[:=]/, /<title/i], DESCRIPTION_LINE = [/\bdescription\s*[:=]/, /name=["']description/i];
const HINTS: Partial<Record<RuleId, RegExp[]>> = {
  "title-long": TITLE_LINE, "title-short": TITLE_LINE, "title-duplicate": TITLE_LINE,
  "description-long": DESCRIPTION_LINE, "description-short": DESCRIPTION_LINE, "description-duplicate": DESCRIPTION_LINE,
  "og-image-missing": [/openGraph\s*:/, /og:title/i],
  "og-image-relative": [/og:image/i, /openGraph\s*:/],
  "canonical-elsewhere": [/canonical/i],
  "canonical-local": [/metadataBase/, /localhost/, /canonical/i],
  "lang-missing": [/<html[\s>]/i],
  "viewport-missing": [/<head[\s>]/i, /<html[\s>]/i],
  "h1-many": [/<h1[\s>]/i],
  "h1-missing": [/<h2[\s>]/i, /<main[\s>]/i, /<body[\s>]/i],
  "jsonld-broken": [/ld\+json/i],
  "image-alt": [/<img(?![^>]*\balt\b)/i, /<Image\b(?![^>]*\balt\b)/],
  "noindex": [/noindex/i, /\bindex\s*:\s*false/],
  "robots-blocks-site": [/^\s*disallow\s*:\s*\/\s*$/im, /disallow\s*:/i],
};

const IN_HEAD = /^(title|description|canonical|og|noindex)/;
/** Fixed by giving this page something of its own, whatever its layouts say. */
const OWN: ReadonlySet<RuleId> = new Set(["title-missing", "title-duplicate", "description-missing", "description-duplicate", "canonical-missing", "canonical-elsewhere", "h1-missing", "jsonld-missing"]);

const COMMENT = /^\s*(\/\/|\/\*|\*|\{\/\*|<!--|#)/;
/** The first line that matches from `from` on, leaving out comments and "not found" branches. */
function lineOf(text: string, from: number, test: (line: string) => boolean): number | null {
  const lines = text.split("\n");
  const first = text.slice(0, from).split("\n").length - 1;
  for (let i = first; i < lines.length; i++) if (!COMMENT.test(lines[i]) && !/\bif \(!/.test(lines[i]) && test(lines[i])) return i;
  return null;
}

const forms = (c: string) => [c, c.replace(/'/g, "\\'"), c.replace(/"/g, '\\"'), c.replace(/'/g, "&apos;"), c.replace(/&/g, "&amp;")];
const imageName = (src: string) => {
  // next/image serves /_next/image?url=%2Fphotos%2Floaf.jpg&w=640
  const real = src.match(/[?&]url=([^&]+)/)?.[1] ?? src;
  try { return decodeURIComponent(real).split(/[?#]/)[0].split("/").pop() ?? ""; } catch { return ""; }
};

/** The line with the page's own words on it: the surest sign there is. */
export function exactLine(p: Problem, text: string): number | null {
  const clue = p.clue ?? "";
  if (p.rule === "page-broken") return lineOf(text, 0, (l) => [`"${clue}"`, `'${clue}'`, `\`${clue}\``, `"${clue}/"`, `(${clue})`].some((f) => l.includes(f)));
  if (p.rule === "image-alt") { const name = imageName(clue); return name.length > 4 ? lineOf(text, 0, (l) => l.includes(name)) : null; }
  if (clue.length < 3) return null;
  const start = IN_HEAD.test(p.rule) ? headOf(text) : 0;
  if (start === null) return null;
  // Titles often have " | Brand" added by a template, so the first part on its own counts too.
  for (const c of [clue, clue.split(SEPARATORS)[0]]) {
    if (c.length < 7 && c !== clue) continue;
    const has = (l: string) => forms(c).some((f) => l.includes(f));
    const label = /^title/.test(p.rule) ? /title/i : /^description/.test(p.rule) ? /desc/i : null;
    const at = (label ? lineOf(text, 0, (l) => label.test(l) && has(l)) : null) ?? lineOf(text, start, has);
    if (at !== null) return at;
  }
  return null;
}

/** Failing that, the line that sets the thing the problem is about. */
export function likelyLine(p: Problem, text: string): number | null {
  const start = IN_HEAD.test(p.rule) ? headOf(text) : 0;
  if (start === null) return null;
  for (const re of HINTS[p.rule] ?? []) { const at = lineOf(text, start, (l) => re.test(l)); if (at !== null) return at; }
  return null;
}

const COMPONENT = /\.(tsx|jsx|vue|svelte|astro|html|mdx?)$/;

/** Finds the file and line. Null when there's nothing honest to point at. */
export async function locate(p: Problem, routes: Route[], files: string[], read: (file: string) => Promise<string | null>): Promise<{ file: string; line: number } | null> {
  const list = candidatesFor(p, routes, files).slice(0, 6);
  const own = p.path === null || p.rule === "page-broken" ? null : fileFor(p.path, routes);

  // A title shared with another page is often one the layout gave them both. The page needs
  // its own, so that's where it goes, wherever the words were found.
  const search = OWN.has(p.rule) && own ? [own] : list;
  for (const look of [exactLine, likelyLine]) {
    for (const file of search) {
      const text = await read(file);
      const line = text === null ? null : look(p, text);
      if (line !== null) return { file, line };
    }
  }
  // Links and pictures are often drawn by a shared header or card.
  if (p.rule === "page-broken" || p.rule === "image-alt") {
    const rest = files.filter((f) => COMPONENT.test(f) && !list.includes(f) && !/(^|\/)(tests?|__tests__|stories|docs)\/|\.(test|spec|stories)\./.test(f));
    rest.sort((a, b) => Number(/component|layout|header|nav|footer/i.test(b)) - Number(/component|layout|header|nav|footer/i.test(a)));
    for (const file of rest.slice(0, 600)) {
      const text = await read(file);
      const line = text === null ? null : exactLine(p, text);
      if (line !== null) return { file, line };
    }
    if (p.rule === "page-broken") return null;
  }
  // The start of the head, in the page's own file or the layout every page shares.
  for (const file of p.rule === "og-image-missing" ? [...search].reverse() : search) {
    const text = await read(file);
    const at = text === null || !IN_HEAD.test(p.rule) ? null : headOf(text);
    if (at !== null) return { file, line: text!.slice(0, at).split("\n").length - 1 };
  }
  return search.length ? { file: search[0], line: 0 } : null;
}

// ── The site on this machine ──────────────────────────────────────────────────────────

export type Pkg = { packageManager?: string; devEngines?: { packageManager?: unknown }; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

const DEFAULT_PORT: [RegExp, number][] = [
  [/^next$/, 3000], [/^nuxt$/, 3000], [/^astro$/, 4321], [/^gatsby$/, 8000], [/^@11ty\/eleventy$/, 8080],
  [/^@docusaurus\/core$/, 3000], [/^react-scripts$/, 3000], [/^@angular\/core$/, 4200], [/^(vite|@sveltejs\/kit|@remix-run\/dev|@react-router\/dev)$/, 5173],
];

/** Ports the project says it uses, or that its framework uses unless told otherwise. */
export function ownPorts(pkgs: Pkg[]): number[] {
  const named: number[] = [], usual: number[] = [];
  for (const p of pkgs) {
    for (const s of Object.values(p.scripts ?? {})) {
      for (const m of s.matchAll(/(?:--port[= ]|-p[= ]?|\bPORT=)(\d{2,5})\b/g)) named.push(Number(m[1]));
    }
    const deps = Object.keys({ ...p.dependencies, ...p.devDependencies });
    for (const [re, port] of DEFAULT_PORT) if (deps.some((d) => re.test(d))) usual.push(port);
  }
  return [...new Set([...named, ...usual])].filter((n) => n > 0 && n < 65536);
}

const run = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
/** Those, then everywhere else a site in development is usually found. */
export const likelyPorts = (pkgs: Pkg[]): number[] =>
  [...new Set([...ownPorts(pkgs), ...run(3000, 21), ...run(5173, 5), ...run(4321, 4), 8080, 8000, 4200, 1313, 4000, 8888])];

export const WEB_DEPS = /^(next|astro|nuxt|gatsby|vite|react-scripts|vue|svelte|@sveltejs\/kit|@remix-run\/react|@react-router\/dev|@11ty\/eleventy|@docusaurus\/core|@angular\/core)$/;
export const isWebProject = (p: Pkg) => Object.keys({ ...p.dependencies, ...p.devDependencies }).some((d) => WEB_DEPS.test(d));

/** The command that starts the project's site, with the package manager it uses. */
export function startCommand(pkg: Pkg, files: string[]): string | null {
  const script = ["dev", "start", "develop", "serve"].find((s) => pkg.scripts?.[s]);
  if (!script) return null;
  const has = (f: string) => files.includes(f);
  if (has("pnpm-lock.yaml")) return `pnpm ${script}`;
  if (has("yarn.lock")) return `yarn ${script}`;
  if (has("bun.lock") || has("bun.lockb")) return `bun run ${script}`;
  return `npm run ${script}`;
}
