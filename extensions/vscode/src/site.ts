import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import {
  byRule, countOf, judge, readOne, readSite, RULES, SiteCheckError,
  type Getter, type PageFacts, type Problem, type Report, type Severity,
} from "../../../lib/seo/site-check";
import { fixPrompt, llmsTxtFor } from "./fix";
import { panelHtml } from "./panel";
import {
  fileFor, isWebProject, likelyPorts, locate, ownPorts, routesOf, SOURCE_EXCLUDE, SOURCE_GLOB, startCommand, wrappersOf,
  type Pkg, type Route,
} from "./source";

// Checking the site in the open project, with no account.
//
// It reads the pages the developer's own server is serving (or a live address, or the HTML
// files themselves), shows what's wrong in a side view, the Problems panel and a report, and
// hands fixes to the editor's own AI. All of it happens on this machine: the only requests
// made are to the site being checked.

const UA = "PopulrSEO/1.2 (+https://www.trypopulr.in/developers)";
const FILES = "your HTML files";
const SEVERITY: Record<Severity, { icon: string; color: string; title: string }> = {
  error: { icon: "error", color: "charts.red", title: "Fix first" },
  warning: { icon: "warning", color: "charts.yellow", title: "Worth fixing" },
  tip: { icon: "lightbulb", color: "charts.blue", title: "Small improvements" },
};

type Node =
  | { kind: "summary" } | { kind: "clean" } | { kind: "keep" } | { kind: "pages" }
  | { kind: "severity"; severity: Severity }
  | { kind: "rule"; severity: Severity; items: Problem[] }
  | { kind: "problem"; problem: Problem; alone: boolean }
  | { kind: "page"; page: PageFacts };

type Place = { file: string; line: number };
type Source = { get: Getter; start: string; local: boolean; label: string; maxPages?: number };

export type SiteDeps = {
  /** Opens the editor's agent with a prompt, or copies the prompt. Says what happened. */
  askAgent: (prompt: string, started: string) => Promise<void>;
  /** The status bar item, shared with the account side. */
  onReport: (report: Report | null) => void;
};

export function registerSite(context: vscode.ExtensionContext, deps: SiteDeps) {
  let report: Report | null = null;
  let source: Source | null = null;
  let root: vscode.Uri | null = null;
  let files: string[] = [];
  let roots: string[] = [""];
  let routes: Route[] = [];
  let mapped = false;
  let places = new Map<Problem, Place>();
  let running = false;

  const refresh = new vscode.EventEmitter<void>();
  const diagnostics = vscode.languages.createDiagnosticCollection("populr");
  context.subscriptions.push(refresh, diagnostics);

  const config = () => vscode.workspace.getConfiguration("populr");
  const ignored = () => config().get<string[]>("ignore") ?? [];
  const uriOf = (file: string) => vscode.Uri.joinPath(root!, ...file.split("/"));
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  const readFile = (file: string) => vscode.workspace.fs.readFile(uriOf(file)).then(decode, () => null);

  // ── Where the site is ──────────────────────────────────────────────────────────────

  const fetcher = (timeoutMs: number): Getter => async (url) => {
    // Node may try only one of localhost's two addresses; dev servers often listen on the other.
    const tries = [url, ...(url.startsWith("http://localhost") ? [url.replace("//localhost", "//127.0.0.1")] : [])];
    for (const u of tries) {
      try {
        const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8" }, signal: AbortSignal.timeout(timeoutMs) });
        const type = r.headers.get("content-type") ?? "";
        if (Number(r.headers.get("content-length") ?? 0) > 8_000_000 || /^(image|video|audio|font)\//i.test(type)) { await r.body?.cancel(); return { url: r.url, status: r.status, text: "", type }; }
        return { url: r.url, status: r.status, text: (await r.text()).slice(0, 4_000_000), type, robotsTag: r.headers.get("x-robots-tag") ?? "" };
      } catch { /* try the next address */ }
    }
    return null;
  };

  const listening = (port: number) => new Promise<boolean>((done) => {
    let left = 2;
    const end = (yes: boolean) => { if (yes) done(true); else if (!--left) done(false); };
    for (const host of ["127.0.0.1", "::1"]) {
      const s = connect({ port, host });
      s.setTimeout(400, () => { s.destroy(); end(false); });
      s.once("connect", () => { s.destroy(); end(true); });
      s.once("error", () => { s.destroy(); end(false); });
    }
  });

  /** A project of plain HTML files needs no server: they are what's served. */
  const fromFiles = (base: string): Getter => async (url) => {
    const path = decodeURIComponent(new URL(url).pathname);
    const clean = path.replace(/^\/+|\/+$/g, "");
    if (clean.split("/").includes("..")) return null;
    const tries = /\.[a-z0-9]+$/i.test(clean) ? [clean] : [clean ? `${clean}/index.html` : "index.html", ...(clean ? [`${clean}.html`] : [])];
    for (const t of tries) {
      const text = await readFile(base + t);
      if (text !== null) return { url, status: 200, text, type: /\.html?$/i.test(t) ? "text/html" : "text/plain" };
    }
    return { url, status: 404, text: "", type: "text/html" };
  };

  const loadProject = async (): Promise<Pkg[]> => {
    root = vscode.workspace.workspaceFolders?.[0]?.uri ?? null;
    if (!root) return [];
    const base = root.path.replace(/\/$/, "") + "/";
    const rel = (u: vscode.Uri) => (u.path.startsWith(base) ? u.path.slice(base.length) : null);
    const [src, named] = await Promise.all([
      vscode.workspace.findFiles(new vscode.RelativePattern(root, SOURCE_GLOB), SOURCE_EXCLUDE, 8000),
      vscode.workspace.findFiles(new vscode.RelativePattern(root, "**/{package.json,robots.txt,sitemap.xml,pnpm-lock.yaml,yarn.lock,bun.lock,bun.lockb,next-sitemap.config.*}"), SOURCE_EXCLUDE, 400),
    ]);
    files = [...src, ...named].map(rel).filter((f): f is string => !!f);
    const manifests = files.filter((f) => /(^|\/)package\.json$/.test(f)).sort((a, b) => a.split("/").length - b.split("/").length).slice(0, 30);
    roots = manifests.map((f) => f.replace(/\/?package\.json$/, ""));
    routes = routesOf(files, roots);
    const pkgs = await Promise.all(manifests.map(async (f) => { try { return JSON.parse((await readFile(f)) ?? "") as Pkg; } catch { return null; } }));
    return pkgs.filter((p): p is Pkg => !!p);
  };

  /** The folder plain HTML files are served from: "" for the project itself. Null for anything with a server. */
  const servedFrom = (): string | null => {
    if (source?.label !== FILES) return null;
    return htmlHome()?.replace(/\/?index\.html$/, "") ?? "";
  };
  const htmlHome = () => files.filter((f) => /^((public|static|www|site|docs|src)\/)?index\.html$/.test(f)).sort((a, b) => a.length - b.length)[0];

  const localSource = (url: string): Source => ({ get: fetcher(45_000), start: url, local: true, label: new URL(url).host });

  /** The project's site: one that's already running, its HTML files, or one we offer to start. */
  const findSite = async (pkgs: Pkg[]): Promise<Source | null> => {
    const web = pkgs.filter(isWebProject);
    if (!web.length) {
      const index = htmlHome();
      if (index) return { get: fromFiles(index.replace(/index\.html$/, "")), start: "http://localhost/", local: true, label: FILES };
    }
    const ports = likelyPorts(web.length ? web : pkgs);
    const open = (await Promise.all(ports.map(async (p) => ((await listening(p)) ? p : null)))).filter((p): p is number => p !== null);
    const found = (await Promise.all(open.slice(0, 8).map(async (port) => {
      const got = await fetcher(45_000)(`http://localhost:${port}/`);
      if (!got || !/html/i.test(got.type ?? "") || got.status === 401 || got.status === 403) return null;
      return { port, title: got.text.match(/<title[^>]*>([^<]*)/i)?.[1]?.trim() ?? "" };
    }))).filter((x): x is { port: number; title: string } => !!x);
    // Something on another port may be a different project, so it's offered, not assumed.
    if (found.length === 1 && ownPorts(web.length ? web : pkgs).includes(found[0].port)) return localSource(`http://localhost:${found[0].port}/`);

    const main = web.find((p) => startCommand(p, files)) ?? pkgs.find((p) => startCommand(p, files));
    const command = main === pkgs[0] && main && vscode.workspace.isTrusted ? startCommand(main, files) : null;
    type Pick = vscode.QuickPickItem & { url?: string; start?: string; live?: boolean };
    const picks: Pick[] = [
      ...found.map((f) => ({ label: `$(globe) localhost:${f.port}`, description: f.title, url: `http://localhost:${f.port}/` })),
      ...(command && !ownPorts(web.length ? web : pkgs).some((p) => open.includes(p)) ? [{ label: `$(play) Start it: ${command}`, description: "Opens a terminal, then checks the site", start: command }] : []),
      { label: "$(link) Check the live website", description: "Enter its address", live: true },
    ];
    const pick = await vscode.window.showQuickPick(picks, {
      title: "Check this site",
      placeHolder: found.length ? "Which of these is this project's site?" : "Your site isn't running yet. How should Populr read it?",
    });
    if (!pick) return null;
    if (pick.url) return localSource(pick.url);
    if (pick.live) return askLive();
    const terminal = vscode.window.createTerminal({ name: "Site", cwd: root ?? undefined });
    terminal.show(true);
    terminal.sendText(pick.start!);
    const port = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Waiting for your site to start…", cancellable: true }, async (_p, stop) => {
      for (let i = 0; i < 90 && !stop.isCancellationRequested; i++) {
        const up = await Promise.all(ports.filter((p) => !open.includes(p)).map(async (p) => ((await listening(p)) ? p : null)));
        const port = up.find((p) => p !== null);
        if (port) return port;
        await new Promise((r) => setTimeout(r, 1000));
      }
      return null;
    });
    if (!port) { void vscode.window.showInformationMessage("The site didn't start. Look in the terminal for the reason, then check again."); return null; }
    return localSource(`http://localhost:${port}/`);
  };

  const askLive = async (one = false): Promise<Source | null> => {
    const raw = await vscode.window.showInputBox({
      title: one ? "Check a page" : "Check a live website",
      prompt: one ? "The page's full address" : "The website's address",
      placeHolder: one ? "https://example.com/about" : "example.com",
      ignoreFocusOut: true,
      validateInput: (v) => (address(v) ? null : "Enter an address, like example.com"),
    });
    const url = raw && address(raw);
    return url ? { get: fetcher(20_000), start: url, local: false, label: new URL(url).host, ...(one ? { maxPages: 1 } : {}) } : null;
  };

  // ── Checking ───────────────────────────────────────────────────────────────────────

  const settle = async (next: Report) => {
    report = next;
    places = new Map();
    if (mapped && root) {
      const cache = new Map<string, Promise<string | null>>();
      const read = (f: string) => { if (!cache.has(f)) cache.set(f, Promise.resolve(readFile(f))); return cache.get(f)!; };
      const found = await Promise.all(next.problems.map((p) => locate(p, routes, files, read)));
      next.problems.forEach((p, i) => { const at = found[i]; if (at) places.set(p, at); });
    }
    if (report !== next) return;
    diagnostics.clear();
    // One layout can cause the same problem on forty pages. It's one thing to fix, so it's marked once.
    const marks = new Map<string, { at: Place; p: Problem; pages: number }>();
    for (const [p, at] of places) {
      if (p.severity === "tip") continue;
      const key = `${at.file}:${at.line}:${p.rule}`;
      const seen = marks.get(key);
      if (seen) seen.pages++; else marks.set(key, { at, p, pages: 1 });
    }
    const perFile = new Map<string, vscode.Diagnostic[]>();
    for (const { at, p, pages } of marks.values()) {
      const on = `${p.path ?? "Whole site"}${pages > 1 ? ` and ${pages - 1} more page${pages > 2 ? "s" : ""}` : ""}`;
      const d = new vscode.Diagnostic(new vscode.Range(at.line, 0, at.line, 400), `${p.label} (${on}). ${p.found}. ${p.fix}`, p.severity === "error" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information);
      d.source = "Populr";
      d.code = p.rule;
      perFile.set(at.file, [...(perFile.get(at.file) ?? []), d]);
    }
    for (const [f, list] of perFile) diagnostics.set(uriOf(f), list);
    refresh.fire();
    deps.onReport(report);
    void vscode.commands.executeCommand("setContext", "populr.checked", true);
    draw();
  };

  const run = async (from: Source, opts: { reveal?: boolean; path?: string } = {}) => {
    if (running) return null;
    running = true;
    try {
      const max = from.maxPages ?? Math.min(300, Math.max(1, config().get<number>("maxPages") ?? 40));
      const site = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Reading ${from.label}`, cancellable: true }, (progress, stop) =>
        readSite(from.start, from.get, {
          maxPages: max, local: from.local, concurrency: from.local ? 4 : 6, budgetMs: from.local ? 180_000 : 90_000,
          stopped: () => stop.isCancellationRequested,
          onPage: (n, of) => progress.report({ message: `${n} of ${Math.min(of, max)} pages` }),
        }));
      source = from;
      // A live site is only tied to this project's files if its pages are this project's pages.
      const known = site.pages.filter((p) => fileFor(p.path, routes)).length;
      // The same goes for whatever is on this port: it could be last week's project.
      const stranger = from.local && routes.length > 1 && site.pages.length > 3 && known / site.pages.length < 0.34;
      mapped = !!root && (from.local ? !stranger : site.pages.length > 2 && known / site.pages.length >= 0.5);
      if (stranger) void vscode.window.showWarningMessage(`The pages on ${from.label} don't match this project's files. Is another site running there?`, "Check again").then((a) => a && vscode.commands.executeCommand("populr.checkSite"));
      const next = judge(site, { ignore: ignored() });
      shown = opts.path ?? worst(next);
      await settle(next);
      if (opts.reveal !== false) void vscode.commands.executeCommand("populr.site.focus").then(undefined, () => undefined);
      return next;
    } catch (e) {
      void vscode.window.showErrorMessage(e instanceof SiteCheckError ? `${e.message} Check the address, and that the site is running.` : "Populr couldn't read the site. Try again in a moment.");
      return null;
    } finally { running = false; }
  };

  const summary = (r: Report) => {
    const n = countOf(r, "error") + countOf(r, "warning");
    return n ? `Populr found ${n} thing${n === 1 ? "" : "s"} to fix on ${r.pages.length} page${r.pages.length === 1 ? "" : "s"}.` : `Populr read ${r.pages.length} page${r.pages.length === 1 ? "" : "s"} and found nothing that needs fixing.`;
  };
  const announce = async (r: Report) => {
    const serious = r.problems.filter((p) => p.severity !== "tip");
    const a = await vscode.window.showInformationMessage(summary(r), ...(serious.length ? ["Fix with AI"] : []), "Open the report");
    if (a === "Fix with AI") await fix(serious);
    if (a === "Open the report") open(shown);
  };

  // ── Fixing ─────────────────────────────────────────────────────────────────────────

  const where = (p: Problem) => { const at = places.get(p); return at ? (at.line ? `${at.file}:${at.line + 1}` : at.file) : null; };
  const fix = async (problems: Problem[]) => {
    if (!report || !problems.length) return;
    if (!mapped) { void vscode.window.showInformationMessage("Open the website's project folder to fix this in its code."); return; }
    await deps.askAgent(fixPrompt(report, problems, where), `Asked your editor's AI to fix ${problems.length === 1 ? "it" : `${problems.length} things`}. Problems clear here as the files are saved.`);
  };
  const problemsOf = (arg: unknown): Problem[] => {
    const n = arg as Node | undefined;
    if (n?.kind === "rule") return n.items;
    if (n?.kind === "problem") return [n.problem];
    if (n?.kind === "page") return report?.problems.filter((p) => p.path === n.page.path) ?? [];
    if (n?.kind === "severity") return report?.problems.filter((p) => p.severity === n.severity) ?? [];
    return report?.problems ?? [];
  };
  const goTo = async (p: Problem) => {
    const at = places.get(p);
    if (!at) { open(p.path ?? shown); return; }
    const editor = await vscode.window.showTextDocument(uriOf(at.file), { preview: true });
    const line = Math.min(at.line, editor.document.lineCount - 1);
    editor.selection = new vscode.Selection(line, 0, line, 0);
    editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  };

  // ── The side view ──────────────────────────────────────────────────────────────────

  const tree = vscode.window.createTreeView<Node>("populr.site", {
    showCollapseAll: true,
    treeDataProvider: {
      onDidChangeTreeData: refresh.event,
      getChildren: (n?: Node): Node[] => {
        if (!report) return [];
        const r = report;
        if (!n) {
          const groups = (["error", "warning", "tip"] as const).filter((s) => countOf(r, s)).map((severity): Node => ({ kind: "severity", severity }));
          return [{ kind: "summary" }, ...(groups.length ? groups : [{ kind: "clean" } as Node]), { kind: "pages" }, ...(mapped ? [{ kind: "keep" } as Node] : [])];
        }
        if (n.kind === "severity") {
          return byRule(r.problems.filter((p) => p.severity === n.severity)).map((g): Node => (g.items.length === 1 ? { kind: "problem", problem: g.items[0], alone: true } : { kind: "rule", severity: g.severity, items: g.items }));
        }
        if (n.kind === "rule") return n.items.map((problem) => ({ kind: "problem", problem, alone: false }));
        if (n.kind === "pages") return r.pages.map((page) => ({ kind: "page", page }));
        return [];
      },
      getTreeItem: (n: Node) => {
        const r = report!;
        const make = (label: string, state = vscode.TreeItemCollapsibleState.None) => new vscode.TreeItem(label, state);
        const icon = (s: Severity) => new vscode.ThemeIcon(SEVERITY[s].icon, new vscode.ThemeColor(SEVERITY[s].color));
        switch (n.kind) {
          case "summary": {
            const t = make(`${r.checks.passed} of ${r.checks.run} checks pass`);
            t.description = `${r.pages.length} page${r.pages.length === 1 ? "" : "s"}, ${new URL(r.origin).host}`;
            t.iconPath = new vscode.ThemeIcon("globe");
            t.command = { command: "populr.openReport", title: "Open the report" };
            t.tooltip = "Open the report";
            return t;
          }
          case "clean": { const t = make("Nothing to fix"); t.iconPath = new vscode.ThemeIcon("pass", new vscode.ThemeColor("charts.green")); return t; }
          case "keep": {
            const t = make("Keep it fixed after you deploy");
            t.iconPath = new vscode.ThemeIcon("sync");
            t.command = { command: "populr.turnOn", title: "Turn on Populr" };
            t.tooltip = "Populr fixes titles and descriptions on the live site as new pages are added. Needs a Populr account. The first 14 days are free.";
            return t;
          }
          case "severity": {
            const t = make(SEVERITY[n.severity].title, n.severity === "tip" ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded);
            t.description = String(countOf(r, n.severity));
            t.contextValue = mapped ? "fixable" : undefined;
            t.id = `s:${n.severity}`;
            return t;
          }
          case "rule": {
            const t = make(n.items[0].label, vscode.TreeItemCollapsibleState.Collapsed);
            t.description = `${n.items.length} pages`;
            t.iconPath = icon(n.severity);
            t.tooltip = `${n.items[0].why} ${n.items[0].fix}`;
            t.contextValue = mapped ? "fixable rule" : "rule";
            t.id = `r:${n.severity}:${n.items[0].rule}`;
            return t;
          }
          case "problem": {
            const p = n.problem;
            const t = make(n.alone ? p.label : p.path ?? "Whole site");
            t.description = n.alone ? p.path ?? undefined : p.found;
            t.iconPath = n.alone ? icon(p.severity) : new vscode.ThemeIcon("file");
            t.tooltip = new vscode.MarkdownString().appendText(`${p.found}.\n\n${p.why} ${p.fix}${where(p) ? `\n\n${where(p)}` : ""}`);
            t.contextValue = `${mapped ? "fixable " : ""}${n.alone ? "rule" : "item"}`;
            t.command = { command: "populr.goTo", title: "Open the file", arguments: [n] };
            return t;
          }
          case "pages": { const t = make("Pages", vscode.TreeItemCollapsibleState.Collapsed); t.description = String(r.pages.length); t.id = "pages"; return t; }
          case "page": {
            const n2 = r.problems.filter((p) => p.path === n.page.path && p.severity !== "tip").length;
            const t = make(n.page.path);
            t.description = n2 ? `${n2} to fix` : n.page.title ?? "";
            t.iconPath = new vscode.ThemeIcon(n2 ? "circle-outline" : "pass");
            t.command = { command: "populr.openReport", title: "Show the page", arguments: [n.page.path] };
            t.contextValue = mapped && r.problems.some((p) => p.path === n.page.path) ? "fixable" : undefined;
            return t;
          }
        }
      },
    },
  });
  context.subscriptions.push(tree);

  // ── The report ─────────────────────────────────────────────────────────────────────

  let panel: vscode.WebviewPanel | null = null;
  let shown = "/";
  // Opens on the page that needs the most attention, so the report starts with something to do.
  const worst = (r: Report) => {
    const weight = (p: PageFacts) => r.problems.filter((x) => x.path === p.path).reduce((n, x) => n + (x.severity === "error" ? 10 : x.severity === "warning" ? 3 : 0), 0);
    return [...r.pages].sort((a, b) => weight(b) - weight(a) || a.path.length - b.path.length)[0]?.path ?? "/";
  };
  const draw = () => {
    if (!panel || !report) return;
    const nonce = randomBytes(16).toString("hex");
    const view = panel.webview;
    const base = servedFrom();
    const asset = base === null ? undefined : (u: URL) => {
      const f = [base, decodeURIComponent(u.pathname).replace(/^\/+/, "")].filter(Boolean).join("/");
      return f.split("/").includes("..") ? null : view.asWebviewUri(uriOf(f)).toString();
    };
    view.html = panelHtml({ report, path: shown, where, nonce, cspSource: view.cspSource, offerKeep: mapped && !countOf(report, "error"), asset });
  };
  const open = (path?: string) => {
    if (!report) return;
    if (path) shown = path;
    if (panel) { panel.reveal(undefined, false); draw(); return; }
    panel = vscode.window.createWebviewPanel("populr.report", "Populr SEO", vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: root && source?.label === FILES ? [root] : [] });
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "media", "icon.png");
    panel.onDidDispose(() => { panel = null; }, null, context.subscriptions);
    panel.webview.onDidReceiveMessage((m: { do?: string; i?: number | null; path?: string }) => {
      const p = typeof m.i === "number" ? report?.problems[m.i] : undefined;
      if (m.do === "page" && typeof m.path === "string") { shown = m.path; draw(); }
      else if (m.do === "fix" && p) void fix([p]);
      else if (m.do === "open" && p) void goTo(p);
      else if (m.do === "fixAll") void fix(report?.problems ?? []);
      else if (m.do === "recheck") void vscode.commands.executeCommand("populr.recheck");
      else if (m.do === "keep") void vscode.commands.executeCommand("populr.turnOn");
    }, null, context.subscriptions);
    draw();
  };

  // ── Checking again as files are saved ──────────────────────────────────────────────

  // Watches the files rather than the editor, so an agent's edits count too, whatever wrote them.
  const touched = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const again = async () => {
    if (!report?.local || !source || !root || running || !config().get<boolean>("recheckOnSave", true)) { touched.clear(); return; }
    const changed = [...touched];
    touched.clear();
    const r = report;
    const affected = r.pages.filter((p) => {
      const own = fileFor(p.path, routes);
      return changed.some((f) => f === own || wrappersOf(own, files).includes(f)) || r.problems.some((x) => x.path === p.path && changed.includes(places.get(x)?.file ?? ""));
    }).map((p) => p.path);
    // A component could be on any page; the one being looked at is the one that matters now.
    const paths = [...new Set(affected.length ? affected : [shown])].slice(0, 25);
    running = true;
    try {
      const fresh = new Map<string, PageFacts>();
      for (let i = 0; i < paths.length; i += 4) {
        await Promise.all(paths.slice(i, i + 4).map(async (p) => { const f = await readOne(r, p, source!.get); if (f) fresh.set(p, f); }));
      }
      if (report !== r || !fresh.size) return;
      const plain = async (name: string) => { const g = await source!.get(`${r.origin}/${name}`); return g && g.status === 200 && g.text.trim() && !/^\s*(<!doctype|<html)/i.test(g.text) ? g.text : null; };
      const [robots, llms] = await Promise.all([plain("robots.txt"), plain("llms.txt")]);
      await settle(judge({ origin: r.origin, local: r.local, unread: r.unread, files: { ...r.files, robots, llms: llms !== null }, pages: r.pages.map((p) => fresh.get(p.path) ?? p) }, { ignore: ignored() }));
    } finally { running = false; if (touched.size) schedule(); }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void again(), 900); };
  const watcher = vscode.workspace.createFileSystemWatcher("**/*.{tsx,jsx,ts,js,mdx,md,astro,svelte,vue,html,txt}");
  const note = (u: vscode.Uri) => {
    if (!report || !root) return;
    const base = root.path.replace(/\/$/, "") + "/";
    if (!u.path.startsWith(base)) return;
    const f = u.path.slice(base.length);
    if (/(^|\/)(node_modules|\.next|\.nuxt|\.output|\.svelte-kit|\.astro|\.git|dist|build|out|coverage|tests?|__tests__)\//.test(f) || /next-env\.d\.ts$|\.(test|spec)\./.test(f)) return;
    if (!files.includes(f)) { files.push(f); routes = routesOf(files, roots); }
    touched.add(f);
    schedule();
  };
  context.subscriptions.push(watcher, watcher.onDidChange(note), watcher.onDidCreate(note), { dispose: () => clearTimeout(timer) });
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration("populr.ignore") && report) void settle(judge(report, { ignore: ignored() }));
  }));

  // ── Quick fixes on the marked lines ────────────────────────────────────────────────

  context.subscriptions.push(vscode.languages.registerCodeActionsProvider({ scheme: "file" }, {
    provideCodeActions(_doc, _range, ctx) {
      const mine = ctx.diagnostics.filter((d) => d.source === "Populr" && typeof d.code === "string");
      return mine.flatMap((d) => {
        const rule = d.code as string;
        const label = RULES[rule as keyof typeof RULES]?.label ?? rule;
        const ask = new vscode.CodeAction(`Fix with AI: ${label}`, vscode.CodeActionKind.QuickFix);
        ask.command = { command: "populr.fixRule", title: ask.title, arguments: [rule] };
        ask.diagnostics = [d];
        const hide = new vscode.CodeAction(`Stop checking: ${label}`, vscode.CodeActionKind.QuickFix);
        hide.command = { command: "populr.ignoreRule", title: hide.title, arguments: [rule] };
        hide.diagnostics = [d];
        return [ask, hide];
      });
    },
  }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }));

  // ── Commands ───────────────────────────────────────────────────────────────────────

  const command = (id: string, fn: (...a: unknown[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  command("populr.checkSite", async () => {
    const pkgs = await loadProject();
    const from = root ? await findSite(pkgs) : await askLive();
    if (!from) return;
    const r = await run(from);
    if (r) void announce(r);
  });
  command("populr.checkLive", async () => {
    const from = await askLive();
    if (!from) return;
    await loadProject();
    const r = await run(from);
    if (r) void announce(r);
  });
  command("populr.auditPage", async () => {
    const from = await askLive(true);
    if (!from) return;
    const r = await run(from, { reveal: false });
    if (r) open(r.pages[0]?.path);
  });
  command("populr.recheck", async () => {
    if (!source) return vscode.commands.executeCommand("populr.checkSite");
    const keep = shown;
    await loadProject();
    const r = await run(source, { reveal: false, path: keep });
    if (r) void vscode.window.setStatusBarMessage(summary(r), 6000);
  });
  command("populr.openReport", async (path) => {
    if (!report) { await vscode.commands.executeCommand("populr.checkSite"); if (!report) return; }
    open(typeof path === "string" ? path : undefined);
  });
  command("populr.goTo", (n) => { const p = problemsOf(n)[0]; if (p) void goTo(p); });
  command("populr.fix", async (n) => {
    if (!report) { await vscode.commands.executeCommand("populr.checkSite"); return; }
    if (!report.problems.length) { void vscode.window.showInformationMessage("There's nothing to fix."); return; }
    await fix(problemsOf(n));
  });
  command("populr.fixRule", (rule) => fix(report?.problems.filter((p) => p.rule === rule) ?? []));
  command("populr.copyFix", async (n) => {
    if (!report?.problems.length) { void vscode.window.showInformationMessage(report ? "There's nothing to fix." : "Check the site first."); return; }
    const list = problemsOf(n);
    await vscode.env.clipboard.writeText(fixPrompt(report, list, where));
    void vscode.window.showInformationMessage("Copied. Paste it into Claude Code, Codex or any other agent.");
  });
  command("populr.ignoreRule", async (arg) => {
    const rule = typeof arg === "string" ? arg : problemsOf(arg)[0]?.rule;
    if (!rule) return;
    const target = vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    await config().update("ignore", [...new Set([...ignored(), rule])], target);
    void vscode.window.showInformationMessage(`Populr won't check this again: ${RULES[rule as keyof typeof RULES]?.label ?? rule}. It's in the setting “populr.ignore”.`);
  });

  return {
    report: () => report,
    servedFrom,
    /** llms.txt from the last check, or from one run now. Null if it was cancelled. */
    llmsTxt: async (): Promise<{ text: string; missing: number } | null> => {
      if (!report || !mapped) { await vscode.commands.executeCommand("populr.checkSite"); if (!report) return null; }
      const r = report;
      let origin = r.publicOrigin;
      if (!origin) {
        const raw = await vscode.window.showInputBox({ title: "Create llms.txt", prompt: "Your website's public address. The links in llms.txt use it.", placeHolder: "https://example.com", ignoreFocusOut: true, validateInput: (v) => (address(v) ? null : "Enter an address, like example.com") });
        const u = raw && address(raw);
        if (!u) return null;
        origin = new URL(u).origin;
      }
      return { text: llmsTxtFor(r, origin), missing: r.pages.filter((p) => p.status < 400 && !p.description && !p.noindex && !p.redirectedTo).length };
    },
  };
}

/** "example.com/about" → "https://example.com/about". Null if it isn't an address. */
export function address(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  const local = /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(s);
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `${local ? "http" : "https"}://${s}`);
    return local || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) ? u.toString() : null;
  } catch { return null; }
}
