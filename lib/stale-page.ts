// A tab opened before a release, asking for a file the release replaced.

/** Whether this failure is a missing piece of an older version of the site. */
export function isOldVersion(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  return e?.name === "ChunkLoadError"
    || /loading (?:css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed/i.test(e?.message ?? "");
}

const KEY = "populr.reloaded";

/** Reload, at most once a minute: if reloading doesn't help, the message should stay up. */
export function reloadOnce(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
    location.reload();
    return true;
  } catch {
    return false;
  }
}
