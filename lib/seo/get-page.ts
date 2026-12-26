import type { Getter } from "./site-check";

// How the checker reads pages when it runs on someone's own computer or in their own CI: the
// editor extension, the pull request check and the Mac app. The site itself uses safeFetchText
// instead, which refuses private addresses.

export type WebOptions = { timeoutMs?: number; agent: string; headers?: Record<string, string>; /** Preview sites hide themselves from Google on purpose. */ preview?: boolean };

export const webGetter = ({ timeoutMs = 20_000, agent, headers = {}, preview = false }: WebOptions): Getter => async (url) => {
  // Node may try only one of localhost's two addresses; dev servers often listen on the other.
  const tries = [url, ...(url.startsWith("http://localhost") ? [url.replace("//localhost", "//127.0.0.1")] : [])];
  for (const u of tries) {
    try {
      const r = await fetch(u, { headers: { "User-Agent": agent, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", ...headers }, signal: AbortSignal.timeout(timeoutMs) });
      const type = r.headers.get("content-type") ?? "";
      if (Number(r.headers.get("content-length") ?? 0) > 8_000_000 || /^(image|video|audio|font)\//i.test(type)) { await r.body?.cancel(); return { url: r.url, status: r.status, text: "", type }; }
      return { url: r.url, status: r.status, text: (await r.text()).slice(0, 4_000_000), type, robotsTag: preview ? "" : r.headers.get("x-robots-tag") ?? "" };
    } catch { /* try the next address */ }
  }
  return null;
};

/** A project of plain HTML files needs no server: they are what's served. */
export const fileGetter = (base: string, read: (file: string) => PromiseLike<string | null>): Getter => async (url) => {
  let path: string;
  try { path = decodeURIComponent(new URL(url).pathname); } catch { return null; }
  const clean = path.replace(/^\/+|\/+$/g, "");
  if (clean.split("/").includes("..")) return null;
  const tries = /\.[a-z0-9]+$/i.test(clean) ? [clean] : [clean ? `${clean}/index.html` : "index.html", ...(clean ? [`${clean}.html`] : [])];
  for (const t of tries) {
    const text = await read(base + t);
    if (text !== null) return { url, status: 200, text, type: /\.html?$/i.test(t) ? "text/html" : "text/plain" };
  }
  return { url, status: 404, text: "", type: "text/html" };
};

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
