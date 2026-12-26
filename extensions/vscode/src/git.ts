import { execFile } from "node:child_process";

// Turning the fixes into a branch and a commit.
//
// Two promises here: only the files the developer picked are committed, whatever else is staged
// or half-finished, and if anything goes wrong the project is left as it was.

export type Changed = { file: string; state: "new" | "deleted" | "changed" };
export type Remote = { name: string; host: string; owner: string; repo: string };

export class GitError extends Error {}

export const runner = (git: string, cwd: string) => (args: string[], timeout = 120_000): Promise<string> =>
  new Promise((done, fail) => {
    // Never a shell, so a file name is only ever a file name.
    execFile(git, args, { cwd, timeout, maxBuffer: 20_000_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", LC_ALL: "C" } }, (e, out, err) => {
      if (!e) return done(out);
      const said = (err || out).trim().split("\n").filter(Boolean);
      fail(new GitError(said.slice(-3).join(" ").slice(0, 300) || "Git didn't finish."));
    });
  });
export type Git = ReturnType<typeof runner>;

/** Files that shouldn't be offered for a pull request, however they came to be changed. */
export const PRIVATE = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|\.npmrc|\.netrc|\.pypirc|id_[a-z0-9]+|[^/]*\.(pem|key|p12|pfx|keystore|jks|mobileprovision)|[^/]*(secret|credential|service-?account|(api|auth|access|private)[-_]?key|token|_key)[^/]*\.(json|txt|ya?ml|env|csv))$/i;

export async function changedFiles(git: Git): Promise<Changed[]> {
  const parts = (await git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--", "."])).split("\0");
  return parts.filter((p) => p.length > 3).map((p) => {
    const s = p.slice(0, 2);
    return { file: p.slice(3), state: s === "??" || s.includes("A") ? "new" : s.includes("D") ? "deleted" : "changed" } as Changed;
  }).filter((c) => !PRIVATE.test(c.file));
}

/** https and ssh addresses of GitHub, GitLab, Bitbucket and the rest. */
export function parseRemote(name: string, url: string): Remote | null {
  const m = url.trim().match(/^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|git@)([^/:]+)(?::\d+(?=\/))?[/:](.+?)(?:\.git)?\/?$/i);
  if (!m) return null;
  const parts = m[2].split("/").filter(Boolean);
  if (parts.length < 2) return null;
  return { name, host: m[1].toLowerCase(), owner: parts.slice(0, -1).join("/"), repo: parts[parts.length - 1] };
}

export type State = { branch: string | null; base: string; remote: Remote | null; remoteName: string | null; busy: boolean };

export async function stateOf(git: Git): Promise<State> {
  const quiet = (args: string[]) => git(args).then((s) => s.trim(), () => "");
  const [branch, remotes, dir] = await Promise.all([quiet(["symbolic-ref", "--short", "HEAD"]), quiet(["remote"]), quiet(["rev-parse", "--git-dir"])]);
  const names = remotes.split("\n").filter(Boolean);
  const remoteName = names.includes("origin") ? "origin" : names[0] ?? null;
  const url = remoteName ? await quiet(["remote", "get-url", "--push", remoteName]) : "";
  const head = remoteName ? await quiet(["symbolic-ref", "--short", `refs/remotes/${remoteName}/HEAD`]) : "";
  let base = head.slice((remoteName ?? "").length + 1);
  if (!base) for (const b of ["main", "master"]) if (!base && (await quiet(["rev-parse", "--verify", "--quiet", remoteName ? `refs/remotes/${remoteName}/${b}` : `refs/heads/${b}`]))) base = b;
  const merging = await Promise.all(["MERGE_HEAD", "CHERRY_PICK_HEAD", "REBASE_HEAD"].map((r) => quiet(["rev-parse", "--verify", "--quiet", r])));
  return { branch: branch || null, base: base || branch || "main", remote: remoteName && url ? parseRemote(remoteName, url) : null, remoteName, busy: !!dir && merging.some(Boolean) };
}

/** A branch name that isn't taken here or on the remote. */
export async function freeBranch(git: Git, day: string): Promise<string> {
  const taken = new Set((await git(["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"])).split("\n").map((r) => r.replace(/^refs\/(heads|remotes\/[^/]+)\//, "")));
  for (let n = 1; ; n++) { const name = `seo-fixes-${day}${n > 1 ? `-${n}` : ""}`; if (!taken.has(name)) return name; }
}

/**
 * Commits exactly these files, on a new branch when one is given. Anything else that's staged
 * stays staged. If the commit is refused (a hook, no name set), the branch is taken away again.
 */
export async function commitOnly(git: Git, files: Changed[], message: string, newBranch: string | null): Promise<void> {
  const start = newBranch ? ((await git(["symbolic-ref", "--short", "HEAD"]).catch(() => "")).trim() || (await git(["rev-parse", "HEAD"])).trim()) : null;
  const known = new Set((await git(["ls-files", "-z"])).split("\0"));
  const fresh = files.filter((f) => !known.has(f.file) && f.state !== "deleted").map((f) => f.file);
  if (newBranch) await git(["switch", "-c", newBranch]);
  try {
    if (fresh.length) await git(["add", "--intent-to-add", "--", ...fresh]);
    await git(["commit", "--only", "-m", message, "--", ...files.map((f) => f.file)]);
  } catch (e) {
    if (fresh.length) await git(["reset", "-q", "--", ...fresh]).catch(() => undefined);
    if (newBranch && start) { await git(["switch", /^[0-9a-f]{40}$/.test(start) ? "--detach" : "--no-guess", start]).catch(() => undefined); await git(["branch", "-d", newBranch]).catch(() => undefined); }
    throw e;
  }
}

/** The page where the site's host shows the pull request, filled in and ready to be created. */
export function reviewUrl(r: Remote, base: string, branch: string, title: string, body: string): string | null {
  const at = `https://${r.host}/${[...r.owner.split("/"), r.repo].map(encodeURIComponent).join("/")}`;
  const path = (b: string) => b.split("/").map(encodeURIComponent).join("/");
  const make = (text: string) => {
    if (/gitlab/.test(r.host)) return `${at}/-/merge_requests/new?${new URLSearchParams({ "merge_request[source_branch]": branch, "merge_request[target_branch]": base, "merge_request[title]": title, "merge_request[description]": text })}`;
    if (/bitbucket/.test(r.host)) return `${at}/pull-requests/new?${new URLSearchParams({ source: branch, dest: base })}`;
    if (/github/.test(r.host)) return `${at}/compare/${path(base)}...${path(branch)}?${new URLSearchParams({ expand: "1", title, body: text })}`;
    return null;
  };
  // Browsers and GitHub both give up on very long addresses, so a long description is shortened.
  let text = body;
  while ((make(text)?.length ?? 0) > 7_500 && text) text = text.length < 200 ? "" : text.slice(0, Math.floor(text.length * 0.8)).replace(/\n[^\n]*$/, "") ;
  return make(text);
}

/** Creates the pull request on github.com. The token goes nowhere else. */
export async function createPull(token: string, r: Remote, p: { base: string; head: string; title: string; body: string }, send: typeof fetch = fetch): Promise<{ url: string; number: number }> {
  const res = await send(`https://api.github.com/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}/pulls`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "PopulrSEO" },
    body: JSON.stringify(p),
  });
  const said = (await res.json().catch(() => ({}))) as { html_url?: string; number?: number; message?: string; errors?: { message?: string }[] };
  if (!res.ok || !said.html_url || !/^https:\/\/github\.com\//.test(said.html_url)) throw new GitError(said.errors?.find((e) => e.message)?.message ?? said.message ?? `GitHub answered ${res.status}.`);
  return { url: said.html_url, number: said.number ?? 0 };
}
