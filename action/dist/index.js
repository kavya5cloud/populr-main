//#region \0rolldown/runtime.js
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
		key = keys[i];
		if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
			get: ((k) => from[k]).bind(null, key),
			enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
		});
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));
//#endregion
let node_child_process = require("node:child_process");
let node_fs = require("node:fs");
let node_fs_promises = require("node:fs/promises");
let node_path = require("node:path");
node_path = __toESM(node_path);
//#region lib/tools/robots.ts
function parseRobots(text) {
	const groups = [];
	let current = null;
	for (const raw of text.split(/\r?\n/)) {
		const m = raw.replace(/#.*$/, "").trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
		if (!m) continue;
		const field = m[1].toLowerCase(), value = m[2].trim();
		if (field === "user-agent") {
			if (!current || current.rules.length) {
				current = {
					agents: [],
					rules: []
				};
				groups.push(current);
			}
			current.agents.push(value.toLowerCase());
		} else if (current && (field === "allow" || field === "disallow")) {
			if (value) current.rules.push({
				allow: field === "allow",
				path: value
			});
		}
	}
	return groups;
}
/** The rules a crawler with this product token obeys. */
function rulesFor(groups, agent) {
	const token = agent.toLowerCase();
	const own = groups.filter((g) => g.agents.includes(token));
	if (own.length) return {
		rules: own.flatMap((g) => g.rules),
		matchedBy: agent
	};
	const star = groups.filter((g) => g.agents.includes("*"));
	return {
		rules: star.flatMap((g) => g.rules),
		matchedBy: star.length ? "*" : null
	};
}
function patternMatches(pattern, path) {
	const anchored = pattern.endsWith("$");
	const re = (anchored ? pattern.slice(0, -1) : pattern).split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
	return new RegExp(`^${re}${anchored ? "$" : ""}`).test(path);
}
/** Whether a crawler may fetch this path, and which line decided it. */
function verdictFor(groups, agent, path = "/") {
	const { rules, matchedBy } = rulesFor(groups, agent);
	let best = null;
	for (const r of rules) {
		if (!patternMatches(r.path, path)) continue;
		if (!best || r.path.length > best.path.length || r.path.length === best.path.length && r.allow && !best.allow) best = r;
	}
	return {
		allowed: best ? best.allow : true,
		rule: best ? `${best.allow ? "Allow" : "Disallow"}: ${best.path}` : null,
		matchedBy
	};
}
const CRAWLERS = [
	{
		agent: "OAI-SearchBot",
		owner: "OpenAI",
		kind: "answers",
		purpose: "Finds pages to show and link in ChatGPT search"
	},
	{
		agent: "ChatGPT-User",
		owner: "OpenAI",
		kind: "answers",
		purpose: "Opens a page when someone asks ChatGPT to",
		mayIgnore: true
	},
	{
		agent: "Claude-SearchBot",
		owner: "Anthropic",
		kind: "answers",
		purpose: "Finds pages for Claude's search results"
	},
	{
		agent: "Claude-User",
		owner: "Anthropic",
		kind: "answers",
		purpose: "Opens a page when someone asks Claude to"
	},
	{
		agent: "PerplexityBot",
		owner: "Perplexity",
		kind: "answers",
		purpose: "Indexes pages Perplexity cites in its answers"
	},
	{
		agent: "Perplexity-User",
		owner: "Perplexity",
		kind: "answers",
		purpose: "Opens a page when someone asks Perplexity to",
		mayIgnore: true
	},
	{
		agent: "DuckAssistBot",
		owner: "DuckDuckGo",
		kind: "answers",
		purpose: "Finds pages for DuckDuckGo's AI answers"
	},
	{
		agent: "GPTBot",
		owner: "OpenAI",
		kind: "training",
		purpose: "Collects pages to train OpenAI's models"
	},
	{
		agent: "ClaudeBot",
		owner: "Anthropic",
		kind: "training",
		purpose: "Collects pages to train Anthropic's models"
	},
	{
		agent: "Google-Extended",
		owner: "Google",
		kind: "training",
		purpose: "Controls use in Gemini — not a crawler, and doesn't affect Google Search"
	},
	{
		agent: "Applebot-Extended",
		owner: "Apple",
		kind: "training",
		purpose: "Controls use in Apple's AI models — doesn't affect Siri or Spotlight search"
	},
	{
		agent: "CCBot",
		owner: "Common Crawl",
		kind: "training",
		purpose: "Builds the open web archive many AI models are trained on"
	},
	{
		agent: "Meta-ExternalAgent",
		owner: "Meta",
		kind: "training",
		purpose: "Collects pages to train Meta's AI models"
	},
	{
		agent: "Bytespider",
		owner: "ByteDance",
		kind: "training",
		purpose: "Collects pages for ByteDance's AI models"
	},
	{
		agent: "Googlebot",
		owner: "Google",
		kind: "search",
		purpose: "Google Search — and the pages Google's AI Overviews draw on"
	},
	{
		agent: "Bingbot",
		owner: "Microsoft",
		kind: "search",
		purpose: "Bing — which also feeds Microsoft Copilot's answers"
	}
];
CRAWLERS.filter((c) => c.kind === "answers");
//#endregion
//#region lib/seo/llms-format.ts
const SEPARATORS = /\s+[|–—·•:-]\s+/;
//#endregion
//#region lib/tools/serp.ts
const TITLE = {
	maxPx: 600,
	font: "20px Arial",
	sizePx: 20
};
const DESCRIPTION = {
	maxPx: 920,
	font: "14px Arial",
	sizePx: 14
};
/** Arial's widths by character class, as a fraction of the font size. Close, not exact. */
function approxWidth(text, sizePx) {
	let em = 0;
	for (const ch of text) if (/[ijlI.,;:!|'`]/.test(ch)) em += .26;
	else if (/[ fJrt()[\]{}\-/"]/.test(ch)) em += .33;
	else if (/[mwMW@%]/.test(ch)) em += .86;
	else if (/[A-Z]/.test(ch)) em += .68;
	else if (/[0-9]/.test(ch)) em += .56;
	else if (/[a-z]/.test(ch)) em += .52;
	else em += .6;
	return em * sizePx;
}
/** The text as Google would show it: whole if it fits, else cut at a word with "…". */
function fitToWidth(text, maxPx, measure) {
	const clean = text.replace(/\s+/g, " ").trim();
	const px = measure(clean);
	if (px <= maxPx) return {
		shown: clean,
		truncated: false,
		px
	};
	let lo = 0, hi = clean.length;
	while (lo < hi) {
		const mid = Math.ceil((lo + hi) / 2);
		if (measure(clean.slice(0, mid).trimEnd() + " …") <= maxPx) lo = mid;
		else hi = mid - 1;
	}
	let cut = clean.slice(0, lo);
	const space = cut.lastIndexOf(" ");
	if (space > lo * .6) cut = cut.slice(0, space);
	return {
		shown: cut.replace(/[\s,.;:–—-]+$/, "") + " …",
		truncated: true,
		px
	};
}
//#endregion
//#region lib/seo/site-check.ts
const RULES = {
	"page-broken": {
		severity: "error",
		label: "Broken page"
	},
	"client-only": {
		severity: "error",
		label: "Empty without JavaScript"
	},
	"noindex": {
		severity: "tip",
		label: "Hidden from search"
	},
	"title-missing": {
		severity: "error",
		label: "No title"
	},
	"title-long": {
		severity: "warning",
		label: "Title gets cut off"
	},
	"title-short": {
		severity: "tip",
		label: "Title says very little"
	},
	"title-duplicate": {
		severity: "warning",
		label: "Same title as another page"
	},
	"description-missing": {
		severity: "warning",
		label: "No description"
	},
	"description-long": {
		severity: "tip",
		label: "Description gets cut off"
	},
	"description-short": {
		severity: "tip",
		label: "Description says very little"
	},
	"description-duplicate": {
		severity: "warning",
		label: "Same description as another page"
	},
	"h1-missing": {
		severity: "warning",
		label: "No main heading"
	},
	"h1-many": {
		severity: "tip",
		label: "Several main headings"
	},
	"canonical-elsewhere": {
		severity: "warning",
		label: "Canonical points to another page"
	},
	"canonical-local": {
		severity: "error",
		label: "Canonical points to localhost"
	},
	"canonical-missing": {
		severity: "tip",
		label: "No canonical address"
	},
	"lang-missing": {
		severity: "warning",
		label: "No language set"
	},
	"viewport-missing": {
		severity: "error",
		label: "Not set up for phones"
	},
	"og-image-missing": {
		severity: "warning",
		label: "No picture when shared"
	},
	"og-image-relative": {
		severity: "error",
		label: "Share picture won't load"
	},
	"jsonld-broken": {
		severity: "error",
		label: "Broken structured data"
	},
	"jsonld-missing": {
		severity: "warning",
		label: "No structured data"
	},
	"image-alt": {
		severity: "warning",
		label: "Images with no description"
	},
	"robots-blocks-site": {
		severity: "error",
		label: "robots.txt blocks Google"
	},
	"robots-blocks-ai": {
		severity: "warning",
		label: "robots.txt blocks AI answers"
	},
	"sitemap-missing": {
		severity: "warning",
		label: "No sitemap"
	},
	"sitemap-wrong": {
		severity: "warning",
		label: "Sitemap lists the wrong pages"
	},
	"sitemap-incomplete": {
		severity: "tip",
		label: "Pages missing from the sitemap"
	},
	"llms-missing": {
		severity: "tip",
		label: "No llms.txt"
	}
};
const NAMED = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: "\"",
	apos: "'",
	nbsp: " ",
	ndash: "–",
	mdash: "—",
	hellip: "…",
	rsquo: "’",
	lsquo: "‘",
	rdquo: "”",
	ldquo: "“",
	copy: "©",
	middot: "·",
	bull: "•"
};
function decodeEntities(s) {
	return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hex, dec, name) => {
		if (name) return NAMED[String(name).toLowerCase()] ?? all;
		const n = hex ? parseInt(hex, 16) : parseInt(dec, 10);
		return n > 0 && n <= 1114111 && !(n >= 55296 && n <= 57343) ? String.fromCodePoint(n) : "";
	});
}
const tidy = (s) => decodeEntities(s).replace(/\s+/g, " ").trim();
const textOf = (html) => tidy(html.replace(/<[^>]*>/g, " "));
/** A tag's attributes. Quoted either way, bare, or with no value at all (`alt`, `hidden`). */
function attrsOf(tag) {
	const out = {};
	const inside = tag.replace(/^<\/?[a-z][\w:-]*/i, "").replace(/\/?>$/, "");
	for (const m of inside.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g)) {
		const name = m[1].toLowerCase();
		if (!(name in out)) out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
	}
	return out;
}
const tagRe = (name) => new RegExp(`<${name}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`, "gi");
const tagsOf = (html, name) => [...html.matchAll(tagRe(name))].map((m) => attrsOf(m[0]));
const NOT_A_PAGE = /\.(xml|jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|gz|dmg|exe|css|js|mjs|json|txt|mp4|webm|mp3|wav|woff2?|ttf|csv|vsix|rss|atom)$/i;
const NOT_CHECKED = /^\/(api|_next|_nuxt|_astro|_app|__nextjs|cdn-cgi|wp-json|wp-admin|wp-content|\.well-known|\.netlify)(\/|$)/i;
/** One path per page: no query, no hash, no trailing slash, no index.html. */
function cleanPath(pathname) {
	return pathname.replace(/\/index\.html?$/i, "/").replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
}
const isPagePath = (p) => !NOT_A_PAGE.test(p) && !NOT_CHECKED.test(p);
const bareHost = (h) => h.toLowerCase().replace(/^www\./, "");
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|.+\.localhost)$/i;
function readPage(html, url) {
	const src = html.slice(0, 3e6).replace(/<!--[\s\S]*?-->/g, "");
	const ldTypes = [], ldErrors = [];
	let scripts = 0;
	const doc = src.replace(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi, (_all, attrs, body) => {
		if ((attrsOf(`<script ${attrs}>`).type ?? "").trim().toLowerCase() !== "application/ld+json") {
			scripts++;
			return " ";
		}
		try {
			const data = JSON.parse(body.trim());
			const items = (Array.isArray(data) ? data : [data]).flatMap((d) => [d, ...Array.isArray(d?.["@graph"]) ? d["@graph"] : []]);
			let typed = false;
			for (const item of items) for (const t of [item?.["@type"]].flat()) if (typeof t === "string") {
				ldTypes.push(t);
				typed = true;
			}
			if (!typed) ldErrors.push("It has no @type, so nothing can tell what it describes");
		} catch (e) {
			ldErrors.push(`It isn't valid JSON${e instanceof Error && e.message ? ` (${e.message.slice(0, 90)})` : ""}`);
		}
		return " ";
	}).replace(/<(style|svg|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
	const metas = tagsOf(doc, "meta");
	const meta = (...keys) => {
		for (const k of keys) {
			const t = metas.find((m) => (m.name ?? m.property ?? "").toLowerCase() === k && m.content !== void 0);
			if (t && t.content.trim()) return t.content.replace(/\s+/g, " ").trim();
		}
		return null;
	};
	const title = doc.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1];
	const canonical = tagsOf(doc, "link").find((l) => (l.rel ?? "").toLowerCase().split(/\s+/).includes("canonical"))?.href?.trim();
	const images = tagsOf(doc, "img");
	const needsAlt = (i) => !("alt" in i) && i["aria-hidden"] !== "true" && !["presentation", "none"].includes(i.role ?? "") && !(i.width === "1" && i.height === "1");
	const links = [];
	const here = new URL(url);
	for (const a of tagsOf(doc, "a")) {
		const href = a.href?.trim();
		if (!href || /^(#|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
		let u;
		try {
			u = new URL(href, url);
		} catch {
			continue;
		}
		if (!/^https?:$/.test(u.protocol) || bareHost(u.host) !== bareHost(here.host)) continue;
		const p = cleanPath(u.pathname);
		if (isPagePath(p) && !links.includes(p)) links.push(p);
	}
	const body = textOf(doc.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/i, " ").replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi, " "));
	const words = body ? body.split(" ").length : 0;
	return {
		url,
		title: title !== void 0 ? textOf(title) || null : null,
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
		refreshTo: metas.filter((m) => /^refresh$/i.test(m["http-equiv"] ?? "")).map((m) => (m.content ?? "").match(/^\s*[0-5](?:\.\d+)?\s*[;,]\s*url\s*=\s*['"]?([^'"]+)/i)?.[1]?.trim()).find(Boolean) ?? null
	};
}
const looksLikeHtml = (g) => g.type ? /html/i.test(g.type) : /^\s*(<!doctype|<html|<head|<body)/i.test(g.text);
const locs = (xml) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
var SiteCheckError = class extends Error {};
/** Reads a site: robots.txt, sitemap, llms.txt, and its pages, from the home page outwards. */
async function readSite(start, get, opts = {}) {
	const maxPages = opts.maxPages ?? 60;
	const deadline = Date.now() + (opts.budgetMs ?? 9e4);
	const first = await get(start);
	if (!first) throw new SiteCheckError(`Nothing answered at ${start}.`);
	if (!looksLikeHtml(first)) throw new SiteCheckError(`${start} answered, but not with a web page.`);
	const origin = new URL(first.url).origin;
	const local = opts.local ?? LOCAL_HOST.test(new URL(origin).hostname);
	const [robots, llms] = await Promise.all([get(`${origin}/robots.txt`), get(`${origin}/llms.txt`)]);
	const plain = (g) => g && g.status === 200 && g.text.trim() && !looksLikeHtml(g) ? g.text : null;
	const robotsText = plain(robots);
	const ours = (raw) => {
		let u;
		try {
			u = new URL(raw, origin);
		} catch {
			return null;
		}
		if (!local && bareHost(u.host) !== bareHost(new URL(origin).host)) return null;
		return origin + u.pathname + u.search;
	};
	const named = [...(robotsText ?? "").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => ours(m[1])).filter((u) => !!u);
	const sitemapPaths = /* @__PURE__ */ new Set();
	let sitemapFound = false;
	let publicFromSitemap = null;
	const readMap = async (address, depth) => {
		const got = await get(address);
		if (!got || got.status !== 200 || !/<(urlset|sitemapindex)\b/i.test(got.text)) return;
		sitemapFound = true;
		const list = locs(got.text);
		if (/<sitemapindex\b/i.test(got.text)) {
			if (depth < 1) await Promise.all(list.slice(0, 5).map(ours).filter((u) => !!u).map((u) => readMap(u, depth + 1)));
			return;
		}
		for (const l of list) try {
			const u = new URL(l, origin);
			if (!LOCAL_HOST.test(u.hostname)) publicFromSitemap ??= u.origin;
			if (ours(l)) sitemapPaths.add(cleanPath(u.pathname));
		} catch {}
	};
	await Promise.all([...new Set(named.length ? named : [`${origin}/sitemap.xml`])].slice(0, 3).map((u) => readMap(u, 0)));
	const groups = parseRobots(robotsText ?? "");
	const siteBlocked = !verdictFor(groups, "Googlebot", "/").allowed;
	const wanted = (p) => isPagePath(p) && (siteBlocked || verdictFor(groups, "Googlebot", p).allowed);
	const queue = [];
	const known = /* @__PURE__ */ new Set();
	const linkedFrom = /* @__PURE__ */ new Map();
	const taken = /* @__PURE__ */ new Map();
	const section = (p) => p.split("/").length > 2 ? p.split("/")[1] : "";
	const add = (p) => {
		if (!known.has(p) && wanted(p)) {
			known.add(p);
			queue.push({
				path: p,
				i: known.size
			});
		}
	};
	const next = () => {
		let best = -1;
		const cost = (q) => (section(q.path) ? taken.get(section(q.path)) ?? 0 : 0) * 1e6 + q.path.split("/").length * 1e4 + q.i;
		for (let k = 0; k < queue.length; k++) if (best < 0 || cost(queue[k]) < cost(queue[best])) best = k;
		const [q] = queue.splice(best, 1);
		taken.set(section(q.path), (taken.get(section(q.path)) ?? 0) + 1);
		return q.path;
	};
	const pages = /* @__PURE__ */ new Map();
	const keep = (path, got) => {
		if (got.status < 400 && !looksLikeHtml(got)) return;
		const landed = cleanPath(new URL(got.url).pathname);
		const facts = readPage(got.text, got.url);
		pages.set(path, {
			...facts,
			path,
			status: got.status,
			linkedFrom: [],
			redirectedTo: new URL(got.url).origin !== origin ? got.url : landed !== path ? landed : facts.refreshTo,
			noindex: facts.noindex || /\b(noindex|none)\b/i.test(got.robotsTag ?? "")
		});
		for (const l of facts.links) {
			if (l !== path) linkedFrom.set(l, [...linkedFrom.get(l) ?? [], path]);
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
				if (!reading) return;
				await new Promise((r) => setTimeout(r, 25));
				continue;
			}
			const path = next();
			reading++;
			try {
				const got = await get(origin + path);
				if (got) keep(path, got);
			} finally {
				reading--;
			}
		}
	};
	await Promise.all(Array.from({ length: opts.concurrency ?? 6 }, worker));
	const list = [...pages.values()].map((p) => ({
		...p,
		linkedFrom: linkedFrom.get(p.path) ?? []
	}));
	list.sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
	return {
		origin,
		local,
		files: {
			robots: robotsText,
			llms: plain(llms) !== null,
			sitemap: {
				found: sitemapFound,
				paths: [...sitemapPaths],
				origin: publicFromSitemap
			}
		},
		pages: list,
		unread: queue.length
	};
}
/** Reads one page again, for when its source has just been saved. */
async function readOne(site, path, get) {
	const got = await get(site.origin + path);
	if (!got || got.status < 400 && !looksLikeHtml(got)) return null;
	const facts = readPage(got.text, got.url);
	const landed = cleanPath(new URL(got.url).pathname);
	return {
		...facts,
		path,
		status: got.status,
		linkedFrom: site.pages.find((p) => p.path === path)?.linkedFrom ?? [],
		redirectedTo: landed !== path ? landed : facts.refreshTo,
		noindex: facts.noindex || /\b(noindex|none)\b/i.test(got.robotsTag ?? "")
	};
}
const width = {
	title: (t) => approxWidth(t, TITLE.sizePx),
	description: (t) => approxWidth(t, DESCRIPTION.sizePx)
};
const cutTitle = (t) => fitToWidth(t, TITLE.maxPx, width.title);
const cutDescription = (t) => fitToWidth(t, DESCRIPTION.maxPx, width.description);
const quote = (s, max = 80) => `“${s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s}”`;
const listed$1 = (items, max = 4) => items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", ");
/** The pages that count: ones that load, stay where they are, and aren't hidden on purpose. */
const indexable = (p) => p.status < 400 && !p.redirectedTo && !p.noindex;
function publicOriginOf(site) {
	if (!site.local) return site.origin;
	const from = (raw) => {
		try {
			const u = new URL(raw ?? "");
			return /^https?:$/.test(u.protocol) && !LOCAL_HOST.test(u.hostname) ? u.origin : null;
		} catch {
			return null;
		}
	};
	for (const p of site.pages) {
		const o = from(p.canonical);
		if (o) return o;
	}
	return site.files.sitemap.origin;
}
/** Everything that's wrong, most serious first. `ignore` leaves out rules someone turned off. */
function judge(site, opts = {}) {
	const off = new Set(opts.ignore ?? []);
	const problems = [];
	let run = 0;
	const check = (rule, path, wrong) => {
		if (off.has(rule)) return;
		run++;
		if (wrong) problems.push({
			rule,
			severity: RULES[rule].severity,
			label: RULES[rule].label,
			path,
			...wrong
		});
	};
	const good = site.pages.filter(indexable);
	const firstWith = (key) => {
		const seen = /* @__PURE__ */ new Map();
		for (const p of good) {
			const v = p[key]?.toLowerCase();
			if (v && !seen.has(v)) seen.set(v, p.path);
		}
		return seen;
	};
	const titles = firstWith("title"), descriptions = firstWith("description");
	const inSitemap = new Set(site.files.sitemap.paths);
	for (const p of site.pages) {
		if (p.status === 401 || p.status === 403) continue;
		check("page-broken", p.path, p.status >= 400 && {
			found: `${p.status === 404 || p.status === 410 ? "This page doesn't exist" : `This page fails to load`} (${p.status})${p.linkedFrom.length ? `. Linked from ${listed$1([...new Set(p.linkedFrom)])}` : inSitemap.has(p.path) ? ". Listed in the sitemap" : ""}`,
			why: "People and search engines that follow the link reach an error.",
			fix: p.status >= 500 ? "Find out why the page crashes and fix it." : "Change the links to a page that exists, or bring the page back.",
			clue: p.path,
			...p.linkedFrom[0] ? { linkedFrom: p.linkedFrom[0] } : {}
		});
		if (p.status >= 400 || p.redirectedTo) continue;
		check("noindex", p.path, p.noindex && {
			found: "The page asks search engines not to show it",
			why: p.path === "/" ? "Your home page can't appear in Google while this is there." : "It can't appear in Google. That's right for a login or thank-you page, and a mistake anywhere else.",
			fix: "Remove noindex if people should be able to find this page.",
			severity: p.path === "/" ? "error" : "tip",
			clue: "noindex"
		});
		if (p.noindex) continue;
		check("client-only", p.path, p.clientOnly && {
			found: `The HTML holds ${p.words === 0 ? "no text" : `only ${p.words} word${p.words === 1 ? "" : "s"}`}. The rest is drawn by JavaScript`,
			why: "Most AI crawlers and every link preview read only the HTML, so to them this page is blank.",
			fix: "Render the page on the server or at build time, so its text is in the HTML."
		});
		check("title-missing", p.path, !p.title && {
			found: "The page has no title",
			why: "The title is the blue line people click in Google, and the strongest hint about what the page is.",
			fix: "Add a title of up to about 60 characters that says what this page is."
		});
		if (p.title) {
			const cut = cutTitle(p.title);
			const twin = titles.get(p.title.toLowerCase());
			const copied = twin !== void 0 && twin !== p.path;
			const long = cut.truncated && (p.title.length > 60 || cut.px > TITLE.maxPx * 1.06);
			check("title-long", p.path, long && {
				found: `${p.title.length} characters. Google shows ${quote(cut.shown, 90)}`,
				why: "The end is cut off, so whatever is there isn't read.",
				fix: "Shorten it so it fits, with what matters first. About 60 characters is safe.",
				clue: p.title
			});
			check("title-short", p.path, !copied && p.title.length < 15 && {
				found: `${quote(p.title)} is ${p.title.length} characters`,
				why: "There's room for about 60 characters to say what the page offers.",
				fix: "Say what the page is and who it's for.",
				clue: p.title
			});
			check("title-duplicate", p.path, copied && {
				found: `${quote(p.title)} is also the title of ${twin}`,
				why: "Search engines can't tell the pages apart, and may show only one.",
				fix: "Give this page a title of its own.",
				clue: p.title
			});
		}
		check("description-missing", p.path, !p.description && {
			found: "The page has no description",
			why: "Google picks some text from the page to show under the title, and it's often a menu or a cookie notice.",
			fix: "Add one or two sentences, up to about 155 characters, on what the page offers."
		});
		if (p.description) {
			const twin = descriptions.get(p.description.toLowerCase());
			const copied = twin !== void 0 && twin !== p.path;
			check("description-long", p.path, cutDescription(p.description).truncated && p.description.length > 165 && {
				found: `${p.description.length} characters. The end is cut off in Google`,
				why: "The last words aren't shown.",
				fix: "Shorten it to about 155 characters, or put what matters first.",
				clue: p.description
			});
			check("description-short", p.path, !copied && p.description.length < 50 && {
				found: `${quote(p.description)} is ${p.description.length} characters`,
				why: "There's room for about 155 characters to give people a reason to click.",
				fix: "Say what the page offers, in one or two sentences.",
				clue: p.description
			});
			check("description-duplicate", p.path, copied && {
				found: `The same description as ${twin}`,
				why: "It says nothing about this page in particular.",
				fix: "Write a description for this page.",
				clue: p.description
			});
		}
		if (!p.clientOnly) {
			check("h1-missing", p.path, !p.h1.length && {
				found: "No <h1> on the page",
				why: "The main heading tells people and search engines what the page is about.",
				fix: "Make the page's main heading an <h1>."
			});
			check("h1-many", p.path, p.h1.length > 1 && {
				found: `${p.h1.length} main headings: ${listed$1(p.h1.map((h) => quote(h || "empty", 40)), 3)}`,
				why: "Google copes with this, but one main heading makes the subject clear.",
				fix: "Keep one <h1> and make the others <h2>.",
				clue: p.h1[1]
			});
			check("image-alt", p.path, p.imagesWithoutAlt.length > 0 && {
				found: `${p.imagesWithoutAlt.length} of ${p.images} image${p.images === 1 ? "" : "s"} ${p.imagesWithoutAlt.length === 1 ? "has" : "have"} no alt text`,
				why: "Screen readers and image search can't tell what's in the picture.",
				fix: "Add alt text that says what the picture shows, or alt=\"\" if it's only decoration.",
				clue: p.imagesWithoutAlt[0]
			});
		}
		let canonical = null;
		try {
			canonical = p.canonical ? new URL(p.canonical, p.url) : null;
		} catch {}
		check("canonical-missing", p.path, !p.canonical && {
			found: "The page doesn't name its own address",
			why: "The same page with ?utm_source= on the end can be treated as a second page.",
			fix: "Add a canonical link with the page's public address."
		});
		check("canonical-local", p.path, !site.local && !!canonical && LOCAL_HOST.test(canonical.hostname) && {
			found: `The canonical address is ${p.canonical}`,
			why: "It tells search engines the real page is on your own computer.",
			fix: "Set the site's public address in your settings and deploy again.",
			clue: "localhost"
		});
		check("canonical-elsewhere", p.path, !!canonical && !LOCAL_HOST.test(canonical.hostname) && cleanPath(canonical.pathname) !== p.path && {
			found: `The canonical address is ${cleanPath(canonical.pathname)}`,
			why: "It asks search engines to show that page and leave this one out.",
			fix: "Point it at this page, unless this page really is a copy.",
			clue: "canonical"
		});
		check("lang-missing", p.path, !p.lang && {
			found: "The <html> tag has no lang",
			why: "Browsers and screen readers have to guess the language.",
			fix: "Add lang to the <html> tag, like lang=\"en\".",
			clue: "<html"
		});
		check("viewport-missing", p.path, !p.viewport && {
			found: "The page has no viewport setting",
			why: "Phones show it as a tiny desktop page.",
			fix: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">.",
			clue: "<head"
		});
		check("og-image-missing", p.path, !p.ogImage && {
			found: "No picture is set for shared links",
			why: "On WhatsApp, LinkedIn and X the link shows with no picture.",
			fix: "Add an og:image, 1200 by 630 pixels."
		});
		check("og-image-relative", p.path, !!p.ogImage && !/^https?:\/\//i.test(p.ogImage) && {
			found: `The picture's address is ${p.ogImage}`,
			why: "Apps that show link previews need the full address, so they show no picture.",
			fix: "Use the full address, starting with https://.",
			clue: p.ogImage ?? void 0
		});
		check("jsonld-broken", p.path, p.ldErrors.length > 0 && {
			found: p.ldErrors[0],
			why: "Search engines skip structured data they can't read.",
			fix: "Correct the JSON-LD block.",
			clue: "ld+json"
		});
		if (p.path === "/") check("jsonld-missing", p.path, !p.ldTypes.length && !p.ldErrors.length && {
			found: "The home page has no structured data",
			why: "Google and AI assistants have to guess who runs this site and what it does.",
			fix: "Add JSON-LD that describes the business: its name, what it is, and how to reach it."
		});
	}
	const groups = parseRobots(site.files.robots ?? "");
	const blocked = !verdictFor(groups, "Googlebot", "/").allowed;
	check("robots-blocks-site", null, blocked && {
		found: "robots.txt tells Google to stay away from the whole site",
		why: "None of your pages can be read, so none can rank.",
		fix: "Remove the “Disallow: /” line that applies to every crawler.",
		clue: "Disallow"
	});
	const shut = CRAWLERS.filter((c) => c.kind === "answers" && !verdictFor(groups, c.agent, "/").allowed);
	check("robots-blocks-ai", null, !blocked && shut.length > 0 && {
		found: `${listed$1(shut.map((c) => c.agent))} can't read the site`,
		why: `${listed$1([...new Set(shut.map((c) => c.owner))])} can't show or quote your pages in answers.`,
		fix: "Allow these crawlers in robots.txt, unless you blocked them on purpose.",
		clue: shut[0]?.agent
	});
	check("sitemap-missing", null, !site.files.sitemap.found && {
		found: "There's no /sitemap.xml",
		why: "It's how search engines find new pages without waiting to stumble on a link.",
		fix: "Generate a sitemap that lists every public page, and name it in robots.txt."
	});
	if (site.files.sitemap.found) {
		const wrong = site.pages.filter((p) => inSitemap.has(p.path) && (p.status >= 400 || p.redirectedTo || p.noindex));
		check("sitemap-wrong", null, wrong.length > 0 && {
			found: listed$1(wrong.map((p) => `${p.path} (${p.status >= 400 ? p.status : p.redirectedTo ? "redirects" : "noindex"})`)),
			why: "A sitemap should list only pages that load and can be shown.",
			fix: "Take these pages out of the sitemap, or fix them."
		});
		const missing = good.filter((p) => !inSitemap.has(p.path));
		check("sitemap-incomplete", null, missing.length > 0 && {
			found: listed$1(missing.map((p) => p.path)),
			why: "Search engines may take longer to find them.",
			fix: "Add these pages to the sitemap."
		});
	}
	check("llms-missing", null, !site.files.llms && {
		found: "There's no /llms.txt",
		why: "It's a plain map of your site that some AI assistants read. It's optional, and quick to add.",
		fix: "Create one with “Populr: Create llms.txt”."
	});
	const order = {
		error: 0,
		warning: 1,
		tip: 2
	};
	const rank = Object.keys(RULES);
	problems.sort((a, b) => order[a.severity] - order[b.severity] || rank.indexOf(a.rule) - rank.indexOf(b.rule) || (a.path ?? "").localeCompare(b.path ?? ""));
	return {
		...site,
		publicOrigin: publicOriginOf(site),
		problems,
		checks: {
			run,
			passed: run - problems.length
		}
	};
}
/** Problems of one kind together: "No description", on four pages. */
function byRule(problems) {
	const out = /* @__PURE__ */ new Map();
	for (const p of problems) {
		const key = `${p.severity}:${p.rule}`;
		const g = out.get(key) ?? {
			rule: p.rule,
			severity: p.severity,
			label: p.label,
			items: []
		};
		g.items.push(p);
		out.set(key, g);
	}
	return [...out.values()];
}
//#endregion
//#region lib/seo/compare.ts
const key = (p) => `${p.rule}|${p.path ?? ""}`;
function compare(before, after) {
	const was = new Set(before.problems.map(key));
	const is = new Set(after.problems.map(key));
	const readBefore = new Map(before.pages.map((p) => [p.path, p]));
	const readAfter = new Set(after.pages.map((p) => p.path));
	const looked = (p) => p.path === null || readAfter.has(p.path) || p.rule === "page-broken" && !after.unread;
	const changes = [];
	for (const p of after.pages) {
		const old = readBefore.get(p.path);
		if (!old || old.status >= 400 || p.status >= 400 || old.redirectedTo || p.redirectedTo) continue;
		if (old.title !== p.title) changes.push({
			path: p.path,
			what: "Title",
			before: old.title,
			after: p.title
		});
		if (old.description !== p.description) changes.push({
			path: p.path,
			what: "Description",
			before: old.description,
			after: p.description
		});
	}
	return {
		fixed: before.problems.filter((p) => !is.has(key(p)) && looked(p)),
		added: after.problems.filter((p) => !was.has(key(p))),
		left: after.problems.filter((p) => was.has(key(p))),
		changes,
		newPages: after.pages.filter((p) => !readBefore.has(p.path) && p.status < 400 && !p.redirectedTo).map((p) => p.path)
	};
}
/** Text from a website as inline code that can't break out of a Markdown table or ping anyone. */
function code(s, max = 170) {
	const plain = s.replace(/[\s\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/g, " ").replace(/`/g, "'").trim();
	const cut = plain.length > max ? plain.slice(0, max - 1).trimEnd() + "…" : plain;
	return cut ? `\`${cut.replace(/\|/g, "\\|")}\`` : "(empty)";
}
const some = (list, max = 6) => list.slice(0, max).join(", ") + (list.length > max ? ` and ${list.length - max} more` : "");
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** One line per kind of problem, naming the pages. */
function listed(problems, detail = false, where = () => null) {
	return byRule(problems).flatMap((g) => {
		const pages = g.items.filter((p) => p.path !== null).map((p) => code(p.path, 90));
		const head = `- **${g.label}**${pages.length ? `: ${some(pages)}` : ""}`;
		if (!detail) return [head];
		return [`${head}. ${g.items[0].why} ${g.items[0].fix}`, ...g.items.slice(0, 5).map((p) => `  - ${p.path === null ? "" : `${code(p.path, 90)}: `}${code(p.found)}${where(p) ? ` in ${code(where(p), 120)}` : ""}`)];
	});
}
function changeTable(changes, max = 20) {
	if (!changes.length) return [];
	const cell = (v) => v ? code(v) : "none";
	return [
		"| Page | | Before | After |",
		"| --- | --- | --- | --- |",
		...changes.slice(0, max).map((c) => `| ${code(c.path, 90)} | ${c.what} | ${cell(c.before)} | ${cell(c.after)} |`),
		...changes.length > max ? ["", `And ${changes.length - max} more.`] : []
	];
}
const passing = (r) => `${r.checks.passed} of ${r.checks.run}`;
const SIGNED = (medium) => `<sub>Checked with [Populr SEO](https://www.trypopulr.in/developers?utm_source=github&utm_medium=${medium}), which reads the site the way Google and AI assistants do.</sub>`;
const MARK = "<!-- populr-seo -->";
/** The comment left on a pull request. `before` is the live site, when there is one to compare with. */
function reviewComment({ before, after, where, note }) {
	const d = before ? compare(before, after) : null;
	const added = d ? d.added : after.problems;
	const real = added.filter((p) => p.severity !== "tip");
	const headline = !d ? real.length ? `${count(real.length, "thing")} to fix` : "nothing to fix" : real.length ? `this change adds ${count(real.length, "problem")}${d.fixed.length ? ` and fixes ${d.fixed.length}` : ""}` : d.fixed.length ? `this change fixes ${count(d.fixed.length, "problem")}` : "nothing got worse";
	const tips = added.filter((p) => p.severity === "tip");
	const lines = [
		MARK,
		`### SEO check: ${headline}`,
		...real.length ? ["", ...listed(real, true, where)] : [],
		...d?.fixed.length ? [
			"",
			"**Fixed**",
			...listed(d.fixed)
		] : [],
		...d?.changes.length ? [
			"",
			"**What people will see**",
			...changeTable(d.changes)
		] : [],
		...d?.newPages.length ? ["", `**New pages:** ${some(d.newPages.map((p) => code(p, 90)), 10)}`] : [],
		...tips.length ? [
			"",
			`<details><summary>${count(tips.length, "small improvement")}</summary>`,
			"",
			...listed(tips),
			"",
			"</details>"
		] : [],
		...d?.left.length ? [
			"",
			`<details><summary>${count(d.left.length, "thing")} already on the live site</summary>`,
			"",
			...listed(d.left),
			"",
			"</details>"
		] : [],
		"",
		`${passing(after)} checks pass on ${count(after.pages.length, "page")}.${after.unread ? ` ${count(after.unread, "more page")} not read.` : ""}${before ? ` Compared with ${code(new URL(before.origin).host)}.` : ""}${note ? ` ${note}` : ""}`,
		"",
		SIGNED("pr_check")
	];
	const body = lines.join("\n");
	return {
		headline,
		added,
		body: body.length < 6e4 ? body : `${lines.slice(0, 2).join("\n")}\n\n${listed(real).join("\n").slice(0, 5e4)}\n\n${SIGNED("pr_check")}`
	};
}
//#endregion
//#region lib/seo/get-page.ts
const webGetter = ({ timeoutMs = 2e4, agent, headers = {}, preview = false }) => async (url) => {
	const tries = [url, ...url.startsWith("http://localhost") ? [url.replace("//localhost", "//127.0.0.1")] : []];
	for (const u of tries) try {
		const r = await fetch(u, {
			headers: {
				"User-Agent": agent,
				Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
				...headers
			},
			signal: AbortSignal.timeout(timeoutMs)
		});
		const type = r.headers.get("content-type") ?? "";
		if (Number(r.headers.get("content-length") ?? 0) > 8e6 || /^(image|video|audio|font)\//i.test(type)) {
			await r.body?.cancel();
			return {
				url: r.url,
				status: r.status,
				text: "",
				type
			};
		}
		return {
			url: r.url,
			status: r.status,
			text: (await r.text()).slice(0, 4e6),
			type,
			robotsTag: preview ? "" : r.headers.get("x-robots-tag") ?? ""
		};
	} catch {}
	return null;
};
/** A project of plain HTML files needs no server: they are what's served. */
const fileGetter = (base, read) => async (url) => {
	let path;
	try {
		path = decodeURIComponent(new URL(url).pathname);
	} catch {
		return null;
	}
	const clean = path.replace(/^\/+|\/+$/g, "");
	if (clean.split("/").includes("..")) return null;
	const tries = /\.[a-z0-9]+$/i.test(clean) ? [clean] : [clean ? `${clean}/index.html` : "index.html", ...clean ? [`${clean}.html`] : []];
	for (const t of tries) {
		const text = await read(base + t);
		if (text !== null) return {
			url,
			status: 200,
			text,
			type: /\.html?$/i.test(t) ? "text/html" : "text/plain"
		};
	}
	return {
		url,
		status: 404,
		text: "",
		type: "text/html"
	};
};
//#endregion
//#region extensions/vscode/src/source.ts
/** Files a site is made of, for telling its changes from other work. */
const SOURCE_FILE = /\.(tsx|jsx|ts|js|mdx?|astro|svelte|vue|html|txt|xml)$/;
const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
/** Turns route segments into a pattern: [slug], $slug and [...rest] match what they'd match. */
function route(file, segments) {
	let source = "", example = "", dynamic = 0;
	for (const s of segments) if (/^\[\[\.\.\..+\]\]$/.test(s)) {
		source += "(?:/.+)?";
		dynamic += 3;
	} else if (/^\[\.\.\..+\]$/.test(s) || s === "$") {
		source += "/.+";
		dynamic += 2;
		example += "/…";
	} else if (/^\[\[.+\]\]$/.test(s)) {
		source += "(?:/[^/]+)?";
		dynamic += 1;
	} else if (/\[.+\]/.test(s)) {
		source += `/${s.split(/\[[^\]]+\]/).map(esc).join("[^/]+")}`;
		dynamic += 1;
		example += "/…";
	} else if (/^\$.+/.test(s) || /^:/.test(s)) {
		source += "/[^/]+";
		dynamic += 1;
		example += "/…";
	} else {
		source += `/${esc(s)}`;
		example += `/${s}`;
	}
	return {
		file,
		pattern: new RegExp(`^${source || "/"}$`),
		dynamic,
		example: example || "/"
	};
}
const split = (dir) => dir.split("/").filter(Boolean);
/** Paths are relative to the project, with forward slashes. `roots` are folders with a package.json. */
function routesOf(files, roots = [""]) {
	const out = [];
	const byLength = [.../* @__PURE__ */ new Set(["", ...roots.map((r) => r.replace(/^\/+|\/+$/g, ""))])].sort((a, b) => b.length - a.length);
	const hasApp = files.some((f) => /(^|\/)app\/(.*\/)?page\.(tsx|jsx|ts|js|mdx?)$/.test(f));
	for (const file of files) {
		const root = byLength.find((r) => !r || file.startsWith(`${r}/`)) ?? "";
		const f = root ? file.slice(root.length + 1) : file;
		let m;
		if (m = f.match(/^(?:src\/)?app\/((?:.*\/)?)page\.(?:tsx|jsx|ts|js|mdx?)$/)) {
			const parts = split(m[1]);
			if (parts.some((p) => /^\(\.{1,3}\)/.test(p) || p.startsWith("_"))) continue;
			out.push(route(file, parts.filter((p) => !/^\(.+\)$/.test(p) && !p.startsWith("@"))));
			continue;
		}
		if (m = f.match(/^src\/routes\/((?:.*\/)?)\+page\.(?:svelte|md|svx)$/)) {
			out.push(route(file, split(m[1]).filter((p) => !/^\(.+\)$/.test(p)).map((p) => p.replace(/=[^\]]+/, ""))));
			continue;
		}
		if ((m = f.match(/^app\/routes\/(.+)\.(?:tsx|jsx|mdx)$/)) && !hasApp) {
			const parts = m[1].replace(/\/(route|index)$/, "").split(/[./]/).filter((p) => p && p !== "_index" && p !== "index" && !p.startsWith("_")).map((p) => p.replace(/_$/, ""));
			out.push(route(file, parts));
			continue;
		}
		if (m = f.match(/^(?:src\/|app\/)?pages\/(.+)\.(tsx|jsx|js|ts|mdx?|astro|vue|html)$/)) {
			if (/^(api\/|_app$|_document$|_error$|404$|500$)/.test(m[1]) || /^(ts|js)$/.test(m[2]) && /\.(xml|json|txt)$/.test(m[1])) continue;
			out.push(route(file, split(m[1]).filter((p, i, all) => !(p === "index" && i === all.length - 1))));
			continue;
		}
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
function fileFor(path, routes) {
	const hits = routes.filter((r) => r.pattern.test(path) || path !== "/" && r.pattern.test(decodeURIComponent(path)));
	if (!hits.length) return null;
	hits.sort((a, b) => a.dynamic - b.dynamic || a.file.length - b.file.length);
	return hits[0].file;
}
const LAYOUT = /(^|\/)(layout\.(tsx|jsx|ts|js)|\+layout\.svelte)$/;
const ROOT_FILE = /(^|\/)((src\/)?app\.html|index\.html|(src\/|app\/)?pages\/_document\.(tsx|jsx|js)|(src\/|app\/)?pages\/_app\.(tsx|jsx|js)|app\/root\.(tsx|jsx)|nuxt\.config\.(ts|js)|src\/layouts\/[^/]+\.astro|app\.vue)$/;
/** Files that wrap a page, nearest first: its folder's layout, then the ones above it. */
function wrappersOf(file, files) {
	if (file && /\.html?$/.test(file)) return [];
	const layouts = file ? files.filter((f) => LAYOUT.test(f) && file.startsWith(f.slice(0, f.lastIndexOf("/") + 1))).sort((a, b) => b.length - a.length) : [];
	const roots = files.filter((f) => ROOT_FILE.test(f) && f !== file && !/(^|\/)(public|static)\//.test(f)).sort((a, b) => a.length - b.length);
	const top = file ? [] : files.filter((f) => /^(src\/)?app\/layout\.(tsx|jsx|js)$/.test(f));
	return [.../* @__PURE__ */ new Set([
		...layouts,
		...top,
		...roots
	])];
}
const OUTER = /* @__PURE__ */ new Set(["lang-missing", "viewport-missing"]);
/** Files at the site's root that aren't pages. */
function siteFileFor(rule, files) {
	const find = (re) => files.filter((f) => re.test(f)).sort((a, b) => a.length - b.length)[0] ?? null;
	if (rule.startsWith("robots-")) return find(/(^|\/)((public|static)\/robots\.txt|(src\/)?app\/robots\.(ts|js|txt)|robots\.txt)$/);
	if (rule.startsWith("sitemap-") && rule !== "sitemap-missing") return find(/(^|\/)((public|static)\/sitemap\.xml|(src\/)?app\/sitemap\.(ts|js|xml)|sitemap\.xml|next-sitemap\.config\.(js|cjs|mjs|ts))$/);
	return null;
}
/** Where to look for a problem, best guess first. */
function candidatesFor(p, routes, files) {
	if (p.path === null) {
		const f = siteFileFor(p.rule, files);
		return f ? [f] : [];
	}
	const own = fileFor(p.path, routes);
	if (p.rule === "page-broken") {
		const linking = p.linkedFrom ? fileFor(p.linkedFrom, routes) : null;
		return [.../* @__PURE__ */ new Set([...own ? [own] : [], ...linking ? [linking, ...wrappersOf(linking, files)] : []])];
	}
	const around = wrappersOf(own, files);
	const list = OUTER.has(p.rule) ? [...around.reverse(), ...own ? [own] : []] : [...own ? [own] : [], ...around];
	return [...new Set(list)];
}
const HEAD_STARTS = [
	/^export (?:const (?:metadata|generateMetadata|meta|head|Head|frontmatter)|(?:async )?function (?:generateMetadata|meta|Head|head))\b/m,
	/\b(?:useHead|useSeoMeta|useServerSeoMeta|definePageMeta|defineNuxtConfig)\(/,
	/<svelte:head[\s>]/,
	/<(?:Head|Helmet)[\s>]/,
	/<head[\s>]/,
	/<title[\s>]/,
	/^---\r?\n/
];
const headOf = (text) => {
	const at = HEAD_STARTS.map((re) => re.exec(text)?.index).filter((i) => i !== void 0);
	return at.length ? Math.min(...at) : null;
};
const TITLE_LINE = [/\btitle\s*[:=]/, /<title/i];
const DESCRIPTION_LINE = [/\bdescription\s*[:=]/, /name=["']description/i];
const HINTS = {
	"title-long": TITLE_LINE,
	"title-short": TITLE_LINE,
	"title-duplicate": TITLE_LINE,
	"description-long": DESCRIPTION_LINE,
	"description-short": DESCRIPTION_LINE,
	"description-duplicate": DESCRIPTION_LINE,
	"og-image-missing": [/openGraph\s*:/, /og:title/i],
	"og-image-relative": [/og:image/i, /openGraph\s*:/],
	"canonical-elsewhere": [/canonical/i],
	"canonical-local": [
		/metadataBase/,
		/localhost/,
		/canonical/i
	],
	"lang-missing": [/<html[\s>]/i],
	"viewport-missing": [/<head[\s>]/i, /<html[\s>]/i],
	"h1-many": [/<h1[\s>]/i],
	"h1-missing": [
		/<h2[\s>]/i,
		/<main[\s>]/i,
		/<body[\s>]/i
	],
	"jsonld-broken": [/ld\+json/i],
	"image-alt": [/<img(?![^>]*\balt\b)/i, /<Image\b(?![^>]*\balt\b)/],
	"noindex": [/noindex/i, /\bindex\s*:\s*false/],
	"robots-blocks-site": [/^\s*disallow\s*:\s*\/\s*$/im, /disallow\s*:/i]
};
const IN_HEAD = /^(title|description|canonical|og|noindex)/;
/** Fixed by giving this page something of its own, whatever its layouts say. */
const OWN = /* @__PURE__ */ new Set([
	"title-missing",
	"title-duplicate",
	"description-missing",
	"description-duplicate",
	"canonical-missing",
	"canonical-elsewhere",
	"h1-missing",
	"jsonld-missing"
]);
const COMMENT = /^\s*(\/\/|\/\*|\*|\{\/\*|<!--|#)/;
/** The first line that matches from `from` on, leaving out comments and "not found" branches. */
function lineOf(text, from, test) {
	const lines = text.split("\n");
	const first = text.slice(0, from).split("\n").length - 1;
	for (let i = first; i < lines.length; i++) if (!COMMENT.test(lines[i]) && !/\bif \(!/.test(lines[i]) && test(lines[i])) return i;
	return null;
}
const forms = (c) => [
	c,
	c.replace(/'/g, "\\'"),
	c.replace(/"/g, "\\\""),
	c.replace(/'/g, "&apos;"),
	c.replace(/&/g, "&amp;")
];
const imageName = (src) => {
	const real = src.match(/[?&]url=([^&]+)/)?.[1] ?? src;
	try {
		return decodeURIComponent(real).split(/[?#]/)[0].split("/").pop() ?? "";
	} catch {
		return "";
	}
};
/** The line with the page's own words on it: the surest sign there is. */
function exactLine(p, text) {
	const clue = p.clue ?? "";
	if (p.rule === "page-broken") return lineOf(text, 0, (l) => [
		`"${clue}"`,
		`'${clue}'`,
		`\`${clue}\``,
		`"${clue}/"`,
		`(${clue})`
	].some((f) => l.includes(f)));
	if (p.rule === "image-alt") {
		const name = imageName(clue);
		return name.length > 4 ? lineOf(text, 0, (l) => l.includes(name)) : null;
	}
	if (clue.length < 3) return null;
	const start = IN_HEAD.test(p.rule) ? headOf(text) : 0;
	if (start === null) return null;
	for (const c of [clue, clue.split(SEPARATORS)[0]]) {
		if (c.length < 7 && c !== clue) continue;
		const has = (l) => forms(c).some((f) => l.includes(f));
		const label = /^title/.test(p.rule) ? /title/i : /^description/.test(p.rule) ? /desc/i : null;
		const at = (label ? lineOf(text, 0, (l) => label.test(l) && has(l)) : null) ?? lineOf(text, start, has);
		if (at !== null) return at;
	}
	return null;
}
/** Failing that, the line that sets the thing the problem is about. */
function likelyLine(p, text) {
	const start = IN_HEAD.test(p.rule) ? headOf(text) : 0;
	if (start === null) return null;
	for (const re of HINTS[p.rule] ?? []) {
		const at = lineOf(text, start, (l) => re.test(l));
		if (at !== null) return at;
	}
	return null;
}
const COMPONENT = /\.(tsx|jsx|vue|svelte|astro|html|mdx?)$/;
/** Finds the file and line. Null when there's nothing honest to point at. */
async function locate(p, routes, files, read) {
	const list = candidatesFor(p, routes, files).slice(0, 6);
	const own = p.path === null || p.rule === "page-broken" ? null : fileFor(p.path, routes);
	const search = OWN.has(p.rule) && own ? [own] : list;
	for (const look of [exactLine, likelyLine]) for (const file of search) {
		const text = await read(file);
		const line = text === null ? null : look(p, text);
		if (line !== null) return {
			file,
			line
		};
	}
	if (p.rule === "page-broken" || p.rule === "image-alt") {
		const rest = files.filter((f) => COMPONENT.test(f) && !list.includes(f) && !/(^|\/)(tests?|__tests__|stories|docs)\/|\.(test|spec|stories)\./.test(f));
		rest.sort((a, b) => Number(/component|layout|header|nav|footer/i.test(b)) - Number(/component|layout|header|nav|footer/i.test(a)));
		for (const file of rest.slice(0, 600)) {
			const text = await read(file);
			const line = text === null ? null : exactLine(p, text);
			if (line !== null) return {
				file,
				line
			};
		}
		if (p.rule === "page-broken") return null;
	}
	for (const file of p.rule === "og-image-missing" ? [...search].reverse() : search) {
		const text = await read(file);
		const at = text === null || !IN_HEAD.test(p.rule) ? null : headOf(text);
		if (at !== null) return {
			file,
			line: text.slice(0, at).split("\n").length - 1
		};
	}
	return search.length ? {
		file: search[0],
		line: 0
	} : null;
}
//#endregion
//#region action/src/main.ts
const AGENT = "PopulrSEO-PR/1 (+https://www.trypopulr.in/developers)";
const env = process.env;
const input = (name) => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
const say = (s) => console.log(s);
const field = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const prop = (s) => field(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
var Stop = class extends Error {};
const event = env.GITHUB_EVENT_PATH && (0, node_fs.existsSync)(env.GITHUB_EVENT_PATH) ? JSON.parse((0, node_fs.readFileSync)(env.GITHUB_EVENT_PATH, "utf8")) : {};
const repo = env.GITHUB_REPOSITORY ?? event.repository?.full_name ?? "";
const root = env.GITHUB_WORKSPACE ?? process.cwd();
async function github(method, at, body) {
	const r = await fetch(`${env.GITHUB_API_URL ?? "https://api.github.com"}${at}`, {
		method,
		signal: AbortSignal.timeout(2e4),
		headers: {
			Authorization: `Bearer ${input("token")}`,
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": AGENT,
			...body ? { "Content-Type": "application/json" } : {}
		},
		...body ? { body: JSON.stringify(body) } : {}
	});
	return {
		status: r.status,
		data: await r.json().catch(() => null)
	};
}
const web = (url) => {
	try {
		const u = new URL(/^https?:/i.test(url) ? url : `https://${url}`);
		return /^https?:$/.test(u.protocol) ? u.toString() : null;
	} catch {
		return null;
	}
};
/** The project's files, for pointing at the one behind each problem. */
function projectFiles() {
	const out = [];
	const skip = /^(node_modules|\.next|\.nuxt|\.output|\.svelte-kit|\.astro|\.git|dist|build|out|coverage|vendor|\.vercel|\.netlify)$/;
	const walk = (dir, depth) => {
		if (depth > 12 || out.length > 12e3) return;
		for (const e of (0, node_fs.readdirSync)(node_path.default.join(root, dir), { withFileTypes: true })) if (e.isDirectory()) {
			if (!skip.test(e.name)) walk(node_path.default.posix.join(dir, e.name), depth + 1);
		} else if (e.isFile() && (SOURCE_FILE.test(e.name) || /^(package\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(e.name))) out.push(node_path.default.posix.join(dir, e.name));
	};
	try {
		walk("", 0);
	} catch {}
	return out;
}
async function started(command, url) {
	say(`Starting the site: ${command}`);
	const child = (0, node_child_process.spawn)(command, {
		shell: true,
		cwd: root,
		stdio: "inherit",
		detached: true,
		env: {
			...env,
			INPUT_TOKEN: "",
			"INPUT_VERCEL-BYPASS": ""
		}
	});
	let ended = false;
	child.once("exit", () => {
		ended = true;
	});
	const get = webGetter({
		agent: AGENT,
		timeoutMs: 1e4
	});
	for (let i = 0; i < 120; i++) {
		const got = await get(url);
		if (got && got.status < 500) return child;
		if (ended) throw new Stop(`"${command}" stopped before the site was up. Its messages are above.`);
		await new Promise((r) => setTimeout(r, 1e3));
	}
	stop(child);
	throw new Stop(`Nothing answered at ${url} two minutes after "${command}".`);
}
const stop = (child) => {
	if (child?.pid) try {
		process.kill(-child.pid, "SIGTERM");
	} catch {}
};
/** The live site's version of the same pages, so only what this change does is counted. */
async function live(address, now, max, ignore) {
	const get = webGetter({
		agent: AGENT,
		timeoutMs: 2e4
	});
	try {
		const site = await readSite(address, get, {
			maxPages: max,
			budgetMs: 9e4
		});
		const have = new Set(site.pages.map((p) => p.path));
		const more = now.pages.map((p) => p.path).filter((p) => !have.has(p)).slice(0, max);
		const pages = [...site.pages];
		for (let i = 0; i < more.length; i += 6) for (const p of await Promise.all(more.slice(i, i + 6).map((m) => readOne(site, m, get)))) if (p && p.status < 400) pages.push(p);
		return judge({
			...site,
			pages
		}, { ignore });
	} catch (e) {
		say(`The live site couldn't be read (${e instanceof Error ? e.message : "no answer"}), so everything found is listed.`);
		return null;
	}
}
async function pullNumber() {
	if (event.pull_request) return event.pull_request.number;
	const sha = event.deployment?.sha ?? event.sha ?? env.GITHUB_SHA;
	if (!sha || !repo || !input("token")) return null;
	const { data } = await github("GET", `/repos/${repo}/commits/${sha}/pulls`);
	return Array.isArray(data) ? data.find((p) => p.state === "open")?.number ?? null : null;
}
/** One comment for each pull request, kept up to date instead of repeated. */
async function comment(pull, body) {
	for (let page = 1; page <= 5; page++) {
		const { data } = await github("GET", `/repos/${repo}/issues/${pull}/comments?per_page=100&page=${page}`);
		const mine = Array.isArray(data) ? data.find((c) => c.user?.type === "Bot" && c.body?.startsWith("<!-- populr-seo -->")) : void 0;
		if (mine) {
			if ((await github("PATCH", `/repos/${repo}/issues/comments/${mine.id}`, { body })).status < 300) return;
			break;
		}
		if (!Array.isArray(data) || data.length < 100) break;
	}
	const r = await github("POST", `/repos/${repo}/issues/${pull}/comments`, { body });
	if (r.status === 403 || r.status === 404) say("GitHub didn't allow a comment here, which is normal for a pull request from a fork. The result is in this run's summary.");
	else if (r.status >= 300) say(`The comment wasn't left: GitHub answered ${r.status}.`);
}
async function main() {
	const folder = input("folder");
	const max = Math.min(200, Math.max(1, Number(input("max-pages")) || 30));
	const ignore = input("ignore").split(/[\s,]+/).filter(Boolean);
	const failOn = input("fail-on") || "never";
	if (!/^(never|error|warning)$/.test(failOn)) throw new Stop(`fail-on is "${failOn}". Use never, error or warning.`);
	const posted = event.deployment_status?.environment_url || event.deployment_status?.target_url || event.target_url || "";
	const url = folder ? "http://localhost/" : web(input("url") || posted);
	if (!url) throw new Stop("There's no address to read. Set url, or folder for plain HTML files, or run this when a preview is up.");
	let child = null;
	try {
		if (input("start")) child = await started(input("start"), url);
		const bypass = input("vercel-bypass");
		const base = folder ? node_path.default.posix.normalize(folder).replace(/^\.\/?$/, "").replace(/^\.\//, "").replace(/([^/])$/, "$1/") : "";
		if (folder && (node_path.default.isAbsolute(folder) || base.startsWith(".."))) throw new Stop("folder has to be inside the project.");
		const origin = new URL(url).origin;
		const plain = webGetter({
			agent: AGENT,
			timeoutMs: 3e4,
			preview: true
		});
		const withKey = bypass ? webGetter({
			agent: AGENT,
			timeoutMs: 3e4,
			preview: true,
			headers: { "x-vercel-protection-bypass": bypass }
		}) : plain;
		const get = folder ? fileGetter(base, (f) => (0, node_fs_promises.readFile)(node_path.default.join(root, f), "utf8").then((t) => t, () => null)) : (u) => new URL(u).origin === origin ? withKey(u) : plain(u);
		const first = await get(url);
		if (first && (first.status === 401 || first.status === 403 || new URL(first.url).hostname === "vercel.com")) throw new Stop(`The preview at ${origin} asks for a sign-in, so it can't be read. On Vercel, turn on Protection Bypass for Automation and pass its secret as vercel-bypass.`);
		say(`Reading ${folder ? `the HTML files in ${folder}` : origin}`);
		const after = judge(await readSite(url, get, {
			maxPages: max,
			local: true,
			budgetMs: 18e4,
			concurrency: 4
		}), { ignore });
		const wanted = input("live");
		const address = wanted.toLowerCase() === "none" ? null : web(wanted || after.publicOrigin || "");
		const before = address && new URL(address).origin !== origin ? await live(address, after, max, ignore) : null;
		const files = projectFiles();
		const routes = routesOf(files, files.filter((f) => /(^|\/)package\.json$/.test(f)).map((f) => f.replace(/\/?package\.json$/, "")));
		const cache = /* @__PURE__ */ new Map();
		const read = (f) => {
			if (!cache.has(f)) cache.set(f, (0, node_fs_promises.readFile)(node_path.default.join(root, f), "utf8").then((t) => t, () => null));
			return cache.get(f);
		};
		const d = before ? compare(before, after) : {
			added: after.problems,
			fixed: []
		};
		const places = /* @__PURE__ */ new Map();
		for (const p of d.added.slice(0, 200)) {
			const at = await locate(p, routes, files, read);
			if (at) places.set(p, at);
		}
		const where = (p) => {
			const at = places.get(p);
			return at ? at.line ? `${at.file}:${at.line + 1}` : at.file : null;
		};
		const { headline, body, added } = reviewComment({
			before,
			after,
			where,
			note: !before && address ? "The live site couldn't be read, so everything found is listed." : !before && !address && wanted.toLowerCase() !== "none" ? "There was no live address to compare with, so everything found is listed. Set live to compare." : void 0
		});
		const real = added.filter((p) => p.severity !== "tip");
		say(`SEO check: ${headline}. ${after.checks.passed} of ${after.checks.run} checks pass on ${count(after.pages.length, "page")}.`);
		for (const p of real.filter((x) => places.has(x)).slice(0, 10)) {
			const at = places.get(p);
			say(`::warning file=${prop(at.file)},line=${at.line + 1},title=${prop(p.label)}::${field(`${p.path ?? "Whole site"}: ${p.found}. ${p.fix}`)}`);
		}
		if (env.GITHUB_STEP_SUMMARY) (0, node_fs.appendFileSync)(env.GITHUB_STEP_SUMMARY, body + "\n");
		if (env.GITHUB_OUTPUT) (0, node_fs.appendFileSync)(env.GITHUB_OUTPUT, `added=${real.length}\nfixed=${d.fixed.length}\npassed=${after.checks.passed}\nrun=${after.checks.run}\n`);
		if (input("comment").toLowerCase() !== "false" && input("token") && repo) {
			const pull = await pullNumber();
			if (pull) await comment(pull, body);
			else say("There's no open pull request for this commit, so no comment was left.");
		}
		const bad = failOn === "never" ? [] : real.filter((p) => failOn === "warning" || p.severity === "error");
		if (bad.length) {
			say(`::error::${field(`${count(bad.length, "new problem")}: ${[...new Set(bad.map((p) => p.label))].join(", ")}`)}`);
			return 1;
		}
		return 0;
	} finally {
		stop(child);
	}
}
main().then((c) => process.exit(c), (e) => {
	say(`::error::${field(e instanceof Error ? e.message : String(e))}`);
	process.exit(1);
});
//#endregion
