import { brandOf, byRule, googlePreview, indexable, type PageFacts, type Problem, type Report } from "../../../lib/seo/site-check";

// The report: one page at a time, the way Google, a chat app and an AI assistant each see it.
//
// Plain HTML with the editor's own colours, so it looks right in any theme. Everything from
// the site is escaped, and nothing runs but the one script below.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export type PanelInput = {
  report: Report;
  path: string;
  /** "app/about/page.tsx", when the file behind a problem is known. */
  where: (p: Problem) => string | null;
  nonce: string;
  cspSource: string;
  /** Keeping it fixed is offered once there's nothing serious left. */
  offerKeep: boolean;
  /** Problems fixed since the first check: enough to be worth a pull request. */
  fixed?: number;
  /** Turns a picture's address into one the report can load, for a site read from its files. */
  asset?: (url: URL) => string | null;
};

const HEAD = { error: "Fix first", warning: "Worth fixing", tip: "Small improvements" } as const;

/** Problems of the whole site share the report with those of the page being looked at. */
export function problemsFor(report: Report, path: string): { page: Problem[]; site: Problem[] } {
  return { page: report.problems.filter((p) => p.path === path), site: report.problems.filter((p) => p.path === null) };
}

function crumbs(report: Report, page: PageFacts): { host: string; trail: string } {
  const origin = report.publicOrigin ?? report.origin;
  const host = new URL(origin).host;
  const parts = page.path.split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  return { host, trail: [`${new URL(origin).protocol}//${host}`, ...parts].join(" › ") };
}

// Next.js and others give the share picture the site's public address, where a new one isn't
// up yet. On a developer's machine it's shown from the running site.
function shareImage(report: Report, page: PageFacts, asset: PanelInput["asset"]): string | null {
  if (!page.ogImage) return null;
  try {
    const u = new URL(page.ogImage, page.url);
    if (!/^https?:$/.test(u.protocol)) return null;
    const here = report.local && (u.origin === report.publicOrigin || u.origin === report.origin) ? new URL(report.origin + u.pathname + u.search) : u;
    return (here !== u && asset?.(here)) || here.toString();
  } catch { return null; }
}

export function panelHtml({ report, path, where, nonce, cspSource, offerKeep, fixed = 0, asset }: PanelInput): string {
  const page = report.pages.find((p) => p.path === path) ?? report.pages[0];
  const { page: own, site } = problemsFor(report, page.path);
  const g = googlePreview(page);
  const { host, trail } = crumbs(report, page);
  const name = page.siteName ?? brandOf(report.pages) ?? host.replace(/^www\./, "");
  const img = shareImage(report, page, asset);
  const index = (p: Problem) => report.problems.indexOf(p);
  const count = (p: PageFacts) => report.problems.filter((x) => x.path === p.path && x.severity !== "tip").length;

  const item = (p: Problem) => {
    const file = where(p);
    return `<li class="${p.severity}">
      <h4>${esc(p.label)}</h4>
      <p class="found">${esc(p.found)}</p>
      <p>${esc(p.why)} ${esc(p.fix)}</p>
      <div class="acts">
        <button data-do="fix" data-i="${index(p)}">Fix with AI</button>
        ${file ? `<button class="quiet" data-do="open" data-i="${index(p)}">${esc(file)}</button>` : ""}
      </div>
    </li>`;
  };
  const list = (title: string, items: Problem[], none: string) => `<section>
    <h2>${esc(title)}</h2>
    ${items.length ? (["error", "warning", "tip"] as const).map((s) => {
      const of = items.filter((p) => p.severity === s);
      return of.length ? `<h3 class="${s}">${HEAD[s]}</h3><ul>${byRule(of).flatMap((r) => r.items).map(item).join("")}</ul>` : "";
    }).join("") : `<p class="none">${esc(none)}</p>`}
  </section>`;

  const seen = page.words > 0
    ? `<p class="read">${esc(page.text.slice(0, 420))}${page.text.length > 420 ? "…" : ""}</p><p class="dim">${page.words.toLocaleString("en-US")} words in the HTML</p>`
    : `<p class="read empty">Nothing. This page has no text until its JavaScript runs.</p>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} https: http://localhost:* http://127.0.0.1:* data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Populr SEO</title>
<style nonce="${nonce}">
  :root { --line: var(--vscode-panel-border, rgba(128,128,128,.28)); --dim: var(--vscode-descriptionForeground); --card: var(--vscode-editorWidget-background, rgba(128,128,128,.06)); }
  * { box-sizing: border-box; }
  body { font: 13px/1.55 var(--vscode-font-family); color: var(--vscode-foreground); margin: 0; padding: 24px 28px 48px; max-width: 1180px; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; margin-bottom: 22px; }
  header .sum { flex: 1 1 200px; min-width: 0; }
  header .do { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  h1 { font-size: 20px; font-weight: 600; margin: 0; letter-spacing: -.01em; }
  h2 { font-size: 14px; font-weight: 600; margin: 0 0 10px; }
  h3 { font-size: 12px; font-weight: 600; margin: 18px 0 8px; color: var(--dim); }
  h4 { font-size: 13px; font-weight: 600; margin: 0; }
  p { margin: 0; } .dim { color: var(--dim); }
  select { font: inherit; color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border, var(--line)); border-radius: 4px; padding: 5px 8px; max-width: 340px; }
  button { font: inherit; border: 0; border-radius: 4px; padding: 5px 11px; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.quiet { color: var(--vscode-button-secondaryForeground, inherit); background: var(--vscode-button-secondaryBackground, var(--card)); }
  button.quiet:hover { background: var(--vscode-button-secondaryHoverBackground, var(--card)); }
  :focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
  main { display: grid; grid-template: "google list" auto "share list" auto "read list" 1fr / minmax(0, 1fr) minmax(0, 1fr); gap: 24px 32px; align-items: start; }
  .g { grid-area: google; } .s { grid-area: share; } .r { grid-area: read; } .list { grid-area: list; }
  @media (max-width: 760px) { main { grid-template: "google" "list" "share" "read" / minmax(0, 1fr); } body { padding: 18px 16px 40px; } }
  .card { border: 1px solid var(--line); border-radius: 8px; background: var(--card); padding: 16px 18px; overflow: hidden; }
  .serp { background: #fff; color: #4d5156; font: 14px/1.58 Arial, sans-serif; }
  .serp .who { display: flex; gap: 10px; align-items: center; color: #202124; margin-bottom: 6px; }
  .serp .dot { width: 26px; height: 26px; border-radius: 50%; background: #f1f3f4; color: #5f6368; display: grid; place-items: center; font-size: 12px; font-weight: 700; flex: none; text-transform: uppercase; }
  .serp .who div { min-width: 0; line-height: 1.3; } .serp .url { font-size: 12px; color: #5f6368; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .serp .t { font-size: 20px; line-height: 1.3; color: #1a0dab; margin-bottom: 4px; }
  .serp .hid { color: #b3261e; }
  .vscode-dark .serp, .vscode-high-contrast:not(.vscode-high-contrast-light) .serp { background: #202124; color: #bdc1c6; }
  .vscode-dark .serp .who, .vscode-high-contrast:not(.vscode-high-contrast-light) .serp .who { color: #dadce0; }
  .vscode-dark .serp .url { color: #9aa0a6; } .vscode-dark .serp .dot { background: #303134; color: #bdc1c6; }
  .vscode-dark .serp .t, .vscode-high-contrast:not(.vscode-high-contrast-light) .serp .t { color: #99c3ff; } .vscode-dark .serp .hid { color: #f28b82; }
  .share { padding: 0; max-width: 360px; }
  .share .pic { aspect-ratio: 1.91; background: rgba(128,128,128,.14); display: grid; place-items: center; color: var(--dim); }
  .share img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .share .txt { padding: 11px 14px 13px; } .share .txt b { display: block; font-weight: 600; } .share .txt span { font-size: 12px; }
  .share .clip { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .read { overflow-wrap: anywhere; } .read + .dim { margin-top: 8px; font-size: 12px; } .read.empty { color: var(--vscode-errorForeground); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
  li { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; background: var(--card); }
  li .found { margin: 2px 0 6px; overflow-wrap: anywhere; } li p:not(.found) { color: var(--dim); }
  li h4::before { content: ""; display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; background: var(--vscode-charts-blue, #3794ff); }
  li.error h4::before { background: var(--vscode-charts-red, #f14c4c); } li.warning h4::before { background: var(--vscode-charts-yellow, #cca700); }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .none { color: var(--dim); } section + section { margin-top: 28px; } section h2 + h3 { margin-top: 0; }
  .keep { margin-top: 32px; border-top: 1px solid var(--line); padding-top: 20px; display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; } .keep p { flex: 1 1 320px; }
</style></head>
<body>
<header>
  <div class="sum"><h1>${report.checks.passed.toLocaleString("en-US")} of ${report.checks.run.toLocaleString("en-US")} checks pass</h1>
  <p class="dim">${report.pages.length} page${report.pages.length === 1 ? "" : "s"} read from ${esc(new URL(report.origin).host)}${report.unread ? `, ${report.unread} more not read` : ""}</p></div>
  <div class="do">
  ${report.pages.length > 1 ? `<select id="page" aria-label="Page">${report.pages.map((p) => `<option value="${esc(p.path)}"${p.path === page.path ? " selected" : ""}>${esc(p.path)}${count(p) ? ` (${count(p)})` : ""}</option>`).join("")}</select>` : ""}
  ${fixed ? `<button data-do="pull">Open a pull request (${fixed} fixed)</button>` : ""}
  ${report.problems.length ? `<button${fixed ? ` class="quiet"` : ""} data-do="fixAll">Fix everything with AI</button>` : ""}
  <button class="quiet" data-do="recheck">Check again</button>
  </div>
</header>
<main>
    <div class="g"><h2>On Google</h2>
      <div class="card serp">
        ${page.status >= 400 ? `<p class="hid">This page answers with an error (${page.status}), so it can't be shown.</p>` : !indexable(page) ? `<p class="hid">${page.redirectedTo ? `This page sends people to ${esc(page.redirectedTo)}.` : "This page asks Google not to show it."}</p>` : `
        <div class="who"><span class="dot" aria-hidden="true">${esc(name.slice(0, 1))}</span><div><div>${esc(name)}</div><div class="url">${esc(trail)}</div></div></div>
        <div class="t">${esc(g.title)}</div>
        <div>${g.description ? esc(g.description) : "Google will pick some text from the page."}</div>`}
      </div>
      ${g.borrowed && g.description && indexable(page) ? `<p class="dim">There's no description, so this is the first text on the page. Google picks its own.</p>` : ""}
    </div>
    <div class="s"><h2>When someone shares it</h2>
      <div class="card share">
        <div class="pic">${img ? `<img src="${esc(img)}" alt="The page's share picture">` : "No picture"}</div>
        <div class="txt"><span class="dim">${esc(host.replace(/^www\./, ""))}</span><b class="clip">${esc(page.ogTitle ?? page.title ?? host)}</b>${page.ogDescription ?? page.description ? `<span class="dim clip">${esc(page.ogDescription ?? page.description ?? "")}</span>` : ""}</div>
      </div>
    </div>
    <div class="r"><h2>What most AI assistants read</h2><div class="card">${seen}</div></div>
  <div class="list">
    ${list(page.path === "/" ? "This page (home)" : `This page (${page.path})`, own, "Nothing to fix on this page.")}
    ${list("The whole site", site, "robots.txt, the sitemap and llms.txt are all fine.")}
  </div>
</main>
${offerKeep ? `<div class="keep"><p>New pages bring new problems. Populr can keep fixing titles and descriptions on the live site after you deploy. It needs a Populr account, and the first 14 days are free.</p><button class="quiet" data-do="keep">Keep it fixed</button></div>` : ""}
<script nonce="${nonce}">
  const api = acquireVsCodeApi();
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-do]");
    if (b) api.postMessage({ do: b.dataset.do, i: b.dataset.i === undefined ? null : Number(b.dataset.i) });
  });
  const page = document.getElementById("page");
  if (page) page.addEventListener("change", () => api.postMessage({ do: "page", path: page.value }));
  for (const img of document.images) img.addEventListener("error", () => { img.parentElement.textContent = "The picture didn't load"; });
</script>
</body></html>`;
}
