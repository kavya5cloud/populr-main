import * as vscode from "vscode";
import { compare, count, pullRequest } from "../../../lib/seo/compare";
import type { Report } from "../../../lib/seo/site-check";
import { changedFiles, commitOnly, createPull, freeBranch, GitError, reviewUrl, runner, stateOf, type Changed } from "./git";
import { SOURCE_FILE, type Pkg } from "./source";
import { previewOf, workflowFor, WORKFLOW_FILE, type Preview } from "./workflow";

// The fixes as a pull request, and a check on every pull request after that.
//
// Nothing leaves the computer until the developer has picked the files and how to open it. The
// push goes through the editor's own Git, with whatever sign-in it already has.

type GitApi = { git: { path: string }; getRepository(u: vscode.Uri): { rootUri: vscode.Uri; status(): Promise<void>; push(remote?: string, branch?: string, upstream?: boolean): Promise<void> } | null };

export type PullDeps = {
  /** The site before the fixes and as it is now, and the files changed in between. */
  progress: () => Promise<{ before: Report; after: Report; edited: Set<string>; root: vscode.Uri } | null>;
  /** A pull request was opened, so the next one is measured from here. */
  opened: () => void;
  project: () => Promise<{ root: vscode.Uri; pkgs: Pkg[]; files: string[] } | null>;
};

export function registerPull(context: vscode.ExtensionContext, deps: PullDeps) {
  const command = (id: string, fn: (...a: unknown[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  const say = (m: string, ...a: string[]) => vscode.window.showInformationMessage(m, ...a);

  const gitApi = async (): Promise<GitApi | null> => {
    const ext = vscode.extensions.getExtension<{ enabled: boolean; getAPI(v: 1): GitApi }>("vscode.git");
    if (!ext) return null;
    const exports = ext.isActive ? ext.exports : await ext.activate();
    return exports.enabled ? exports.getAPI(1) : null;
  };

  let busy = false;
  command("populr.openPullRequest", async () => {
    if (busy) return;
    busy = true;
    try { await open(); }
    catch (e) { void vscode.window.showErrorMessage(e instanceof GitError ? `The pull request wasn't opened. ${e.message}` : "The pull request wasn't opened. Try again, or open it from Source Control."); }
    finally { busy = false; }
  });

  const open = async () => {
    await vscode.workspace.saveAll(false);
    const at = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "Looking at the changes" }, () => deps.progress());
    if (!at) { const a = await say("Check the site and fix something first. Then Populr can put the fixes in a pull request.", "Check this site"); if (a) await vscode.commands.executeCommand("populr.checkSite"); return; }
    const api = await gitApi();
    const repo = api?.getRepository(at.root);
    if (!api || !repo) { void say("This project isn't in a Git repository yet, so there's nowhere to open a pull request."); return; }
    const git = runner(api.git.path, repo.rootUri.fsPath);
    const [state, changed] = await Promise.all([stateOf(git), changedFiles(git)]);
    if (state.busy) { void say("Git is in the middle of a merge or rebase. Finish that first."); return; }
    if (!changed.length) { void say("No files have changed since the last commit. Fix something first."); return; }
    if (!state.remoteName) { void say("This repository isn't on GitHub yet. Publish it from Source Control, then try again."); return; }

    // The files that were edited since the check are ticked. Anything else is there to pick, not assumed.
    const rootPath = at.root.path.replace(/\/$/, "").slice(repo.rootUri.path.replace(/\/$/, "").length).replace(/^\//, "");
    const mine = (c: Changed) => { const f = rootPath && c.file.startsWith(rootPath + "/") ? c.file.slice(rootPath.length + 1) : c.file; return at.edited.size ? at.edited.has(f) : SOURCE_FILE.test(f); };
    const label = { new: "new file", deleted: "deleted", changed: "" };
    const picks = changed.slice(0, 500).map((c) => ({ label: c.file, description: label[c.state], picked: mine(c), change: c })).sort((a, b) => Number(b.picked) - Number(a.picked));
    const d = compare(at.before, at.after);
    const files = await vscode.window.showQuickPick(picks, {
      canPickMany: true, title: "Open a pull request",
      placeHolder: d.fixed.length ? `${count(d.fixed.length, "problem")} fixed. Which files go in?` : "Which files go in?", ignoreFocusOut: true,
    });
    if (!files?.length) return;

    const onBase = !state.branch || state.branch === state.base;
    const branch = onBase ? await freeBranch(git, new Date().toISOString().slice(0, 10)) : state.branch!;
    const { title, body } = pullRequest(at.before, at.after);
    const direct = state.remote?.host === "github.com";
    const web = state.remote ? reviewUrl(state.remote, state.base, branch, title, body) : null;
    type How = vscode.QuickPickItem & { how: "web" | "api" | "push" };
    const ways: How[] = [
      ...(web ? [{ label: "$(link-external) Review it in the browser first", description: "You press Create there", how: "web" } as How] : []),
      ...(direct ? [{ label: "$(git-pull-request) Create it now", description: "Uses the GitHub sign-in in this editor", how: "api" } as How] : []),
      ...(!web ? [{ label: "$(repo-push) Push the branch", description: "Then open the pull request where your code is hosted", how: "push" } as How] : []),
    ];
    const way = await vscode.window.showQuickPick(ways, { title, placeHolder: `Commits ${count(files.length, "file")} to ${branch} and pushes it to ${state.remote ? `${state.remote.owner}/${state.remote.repo}` : state.remoteName}`, ignoreFocusOut: true });
    if (!way) return;
    // Asked for before anything is committed, so saying no leaves nothing half done.
    const session = way.how === "api" ? await vscode.authentication.getSession("github", ["repo"], { createIfNone: true }).then((s) => s, () => null) : null;
    if (way.how === "api" && !session) return;

    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Opening the pull request" }, async (p) => {
      p.report({ message: "saving the changes to a branch" });
      await commitOnly(git, files.map((f) => f.change), title, onBase ? branch : null);
      await repo.status();
      p.report({ message: "pushing it" });
      try { await repo.push(state.remoteName!, branch, true); }
      catch { throw new GitError(`Your changes are saved on the branch ${branch}, but pushing it was refused. Check that you can push to this repository, then push the branch from Source Control.`); }
      if (way.how === "api") {
        p.report({ message: "asking GitHub" });
        const pr = await createPull(session!.accessToken, state.remote!, { base: state.base, head: branch, title, body }).catch((e: Error) => { throw new GitError(`The branch ${branch} is pushed, but GitHub said: ${e.message}`); });
        deps.opened();
        void say(`Pull request #${pr.number} is open.`, "See it").then((a) => { if (a) void vscode.env.openExternal(vscode.Uri.parse(pr.url)); });
      } else {
        deps.opened();
        if (web) await vscode.env.openExternal(vscode.Uri.parse(web, true));
        else void say(`Pushed to ${branch}. Open the pull request where your code is hosted.`);
      }
    });
    void offerCheck(at.root);
  };

  // ── A check on every pull request ──────────────────────────────────────────────────

  const exists = (u: vscode.Uri) => vscode.workspace.fs.stat(u).then(() => true, () => false);
  const offerCheck = async (root: vscode.Uri) => {
    if (context.workspaceState.get("populr.prCheckOffered") || (await exists(vscode.Uri.joinPath(root, WORKFLOW_FILE)))) return;
    await context.workspaceState.update("populr.prCheckOffered", true);
    const a = await say("Want every pull request checked like this? Populr comments when a change would hurt the site's SEO. It's free and runs on GitHub.", "Set it up", "Not now");
    if (a === "Set it up") await vscode.commands.executeCommand("populr.checkPullRequests");
  };

  command("populr.checkPullRequests", async () => {
    const project = await deps.project();
    if (!project) { void say("Open your website's project folder first."); return; }
    const { root, pkgs } = project;
    const target = vscode.Uri.joinPath(root, WORKFLOW_FILE);
    if (await exists(target)) { await vscode.window.showTextDocument(target); void say("This project already has the pull request check."); return; }
    const extra = await Promise.all(["vercel.json", "vercel.ts", "netlify.toml", ".vercel/project.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"].map(async (f) => ((await exists(vscode.Uri.joinPath(root, f))) ? f : null)));
    const files = [...project.files, ...extra.filter((f): f is string => !!f)];
    const main = pkgs.find((p) => p.scripts?.build && (p.scripts.start || p.scripts.preview));
    const start = main?.scripts?.start ? "start" : main ? "preview" : null;
    const uses = (re: RegExp) => Object.keys({ ...main?.dependencies, ...main?.devDependencies }).some((d) => re.test(d));
    const port = uses(/^astro$/) ? 4321 : start === "preview" && !uses(/^nuxt$/) ? 4173 : 3000;
    const index = files.filter((f) => /^((public|static|www|site|docs|src)\/)?index\.html$/.test(f)).sort((a, b) => a.length - b.length)[0];
    const guess = previewOf(files, !!start);
    type Pick = vscode.QuickPickItem & { kind2: Preview };
    const all: Pick[] = [
      { label: "$(rocket) Read Vercel's preview", description: "For sites on Vercel", kind2: "vercel" },
      { label: "$(rocket) Read Netlify's preview", description: "For sites on Netlify", kind2: "netlify" },
      ...(start ? [{ label: "$(gear) Build and start it on GitHub", description: "For any other host", kind2: "build" } as Pick] : []),
      ...(index ? [{ label: "$(file-code) Read the HTML files", description: "No build needed", kind2: "files" } as Pick] : []),
    ];
    all.sort((a, b) => Number(b.kind2 === guess) - Number(a.kind2 === guess));
    const pick = await vscode.window.showQuickPick(all, { title: "Check every pull request", placeHolder: "How can Populr see a pull request's version of the site?" });
    if (!pick) return;
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(root, ".github/workflows"));
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(workflowFor(pick.kind2, { files, start, port, pinned: !!(pkgs[0]?.packageManager || pkgs[0]?.devEngines?.packageManager), folder: index?.replace(/\/?index\.html$/, "") })));
    await vscode.window.showTextDocument(target);
    void say(`Wrote ${WORKFLOW_FILE}. ${pick.kind2 === "vercel" || pick.kind2 === "netlify" ? "It starts working once it's on your main branch." : "Commit it, and the next pull request is checked."}`);
  });
}
