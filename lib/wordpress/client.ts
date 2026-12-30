import { safeFetchText, safeSend } from "@/lib/net/safe-fetch";

// Talking to somebody's WordPress, through the REST API every WordPress since 5.6 has.
//
// They approve Populr on their own site, which makes a password for Populr alone (WordPress
// calls it an application password). It can be taken back there at any time and never opens the
// login page. We use it for two things: asking whose it is, and saving drafts. Nothing here can
// publish, delete, or change a post we didn't make.

export type Site = {
  /** Where its API answers. Either ".../wp-json/" or ".../?rest_route=/". */
  api: string;
  /** Where its admin pages are. Usually the front page too. */
  home: string;
  name: string;
};
export type Found = Site & { /** Its own page for approving an app, when it is one we can safely send its owner to. */ approve: string | null };
export type Login = { user: string; password: string };

export type WpProblem = "bad_url" | "not_wordpress" | "unreachable" | "no_app_passwords" | "refused" | "blocked" | "no_rights" | "failed";
export class WordPressError extends Error {
  constructor(readonly problem: WpProblem) { super(problem); this.name = "WordPressError"; }
}

export const WP_MESSAGE: Record<WpProblem, string> = {
  bad_url: "Enter your website's address, like example.com.",
  not_wordpress: "We couldn't find WordPress at that address. If your blog lives somewhere else, like example.com/blog, enter that. Sites on WordPress.com's free plan can't be connected this way.",
  unreachable: "That site didn't answer. Check the address and try again.",
  no_app_passwords: "This site has application passwords switched off, usually by a security plugin. Switch them on there, then try again.",
  refused: "WordPress didn't accept that. Check the username, and paste the whole password it showed you, spaces included.",
  blocked: "Your site turned us away before WordPress saw the password. A security plugin or your host is the usual reason. Ask them to allow the WordPress REST API.",
  no_rights: "That WordPress user isn't allowed to write posts. Use one that is a Contributor or above.",
  failed: "WordPress ran into a problem and nothing was saved. Try again in a minute.",
};

type Get = typeof safeFetchText;
type Send = typeof safeSend;

/** An address in this API, whichever of its two forms the site uses. */
export function endpoint(api: string, route: string, query: Record<string, string> = {}): string {
  const u = new URL(api);
  if (u.searchParams.has("rest_route")) u.searchParams.set("rest_route", `/${route}`);
  else u.pathname = `${u.pathname.replace(/\/+$/, "")}/${route}`;
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return u.toString();
}

function parse(text: string): any {
  try { return JSON.parse(text); } catch {
    // Some plugins print a warning before the answer.
    const at = text.search(/[{[]/);
    if (at > 0) try { return JSON.parse(text.slice(at)); } catch { /* not an answer */ }
    return null;
  }
}

/** Their address, kept to where WordPress could be: the path stays, a page or query doesn't. */
function baseOf(raw: string): URL | null {
  const s = raw.trim();
  if (!s || s.length > 300) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) || u.username || u.password) return null;
    u.protocol = "https:"; u.search = ""; u.hash = "";
    u.pathname = u.pathname.replace(/\/(?:wp-admin|wp-login\.php|wp-json|index\.php)(?:\/.*)?$/i, "").replace(/\/+$/, "") + "/";
    return u;
  } catch { return null; }
}

export async function findWordPress(raw: string, get: Get = safeFetchText): Promise<Found> {
  const base = baseOf(raw);
  if (!base) throw new WordPressError("bad_url");
  let answered = false;
  for (const path of ["wp-json/?", "?rest_route=/&"]) {
    let r: Awaited<ReturnType<Get>>;
    try { r = await get(`${base}${path}_fields=name,home,namespaces,authentication`, { timeoutMs: 12_000, maxBytes: 4_000_000, headers: { Accept: "application/json" } }); } catch { continue; }
    answered = true;
    const d = r.status === 200 ? parse(r.text) : null;
    if (!Array.isArray(d?.namespaces) || !d.namespaces.includes("wp/v2")) continue;
    const at = new URL(r.url);
    if (at.protocol !== "https:") continue;   // the password would travel in the open
    if (!d.authentication?.["application-passwords"]) throw new WordPressError("no_app_passwords");
    at.searchParams.delete("_fields");
    const approve = approveUrl(d, at);
    // WordPress can live in a folder of its own, away from the pages it serves. Its approval page
    // says where, and that is where its editor is too.
    const home = approve?.replace(/\/wp-admin\/.*$/, "/") ?? at.origin + at.pathname.replace(/\/wp-json\/?$/, "/");
    return { api: at.toString(), home, name: clean(d.name) || at.hostname, approve };
  }
  throw new WordPressError(answered ? "not_wordpress" : "unreachable");
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/<[^>]*>/g, "").trim().slice(0, 120) : "");

/** Only ever a page on the same site: this is somewhere we send its owner to log in. */
function approveUrl(d: any, at: URL): string | null {
  const raw = d?.authentication?.["application-passwords"]?.endpoints?.authorization;
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw), bare = (h: string) => h.replace(/^www\./, "");
    if (u.protocol !== "https:" || bare(u.hostname) !== bare(at.hostname)) return null;
    // No address to come back to. WordPress would put the new password in it, and an address
    // ends up in logs. Without one it shows the password for them to copy.
    u.searchParams.set("app_name", "Populr");
    return u.toString();
  } catch { return null; }
}

async function call(send: Send, site: Pick<Site, "api">, login: Login, route: string, o: { query?: Record<string, string>; body?: object } = {}): Promise<{ status: number; data: any }> {
  const auth = `Basic ${Buffer.from(`${login.user}:${login.password}`, "utf8").toString("base64")}`;
  let r: { status: number; text: string };
  try {
    r = await send(endpoint(site.api, route, o.query), {
      method: o.body ? "POST" : "GET", body: o.body && JSON.stringify(o.body), timeoutMs: 20_000,
      headers: { Authorization: auth, Accept: "application/json", ...(o.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch { throw new WordPressError("unreachable"); }
  return { status: r.status, data: parse(r.text) };
}

/** What a refusal means. WordPress says why in `code`; a firewall in front of it doesn't. */
function refusal(r: { status: number; data: any }): WpProblem {
  const code = typeof r.data?.code === "string" ? r.data.code : "";
  if (code === "application_passwords_disabled" || code === "application_passwords_disabled_for_user") return "no_app_passwords";
  if (/^(incorrect_password|invalid_username|invalid_email)$/.test(code)) return "refused";
  // It answered as if nobody had logged in: the password was dropped on the way.
  if (code === "rest_not_logged_in") return "blocked";
  if (/^rest_(cannot|forbidden)/.test(code)) return "no_rights";
  return r.status === 401 ? "refused" : r.status === 403 || r.status === 406 || r.status === 429 ? "blocked" : "failed";
}

/** Whose password this is. Throws when it isn't good, or can't write posts. */
export async function whoIs(site: Pick<Site, "api">, login: Login, send: Send = safeSend): Promise<{ name: string }> {
  const r = await call(send, site, login, "wp/v2/users/me", { query: { context: "edit", _fields: "id,name,capabilities" } });
  if (r.status !== 200 || !r.data?.id) throw new WordPressError(refusal(r));
  if (r.data.capabilities?.edit_posts !== true) throw new WordPressError("no_rights");
  return { name: clean(r.data.name) || login.user };
}

export type Draft = { title: string; content: string };
export type Kept = { postId: number; /** When WordPress last saw it change, in its words. */ modified: string };
export type Saved = Kept & { /** new: made. updated: ours, brought up to date. theirs: they've changed or published it, so it was left alone. */ outcome: "new" | "updated" | "theirs"; edit: string };

const FIELDS = "id,status,modified_gmt";
export const editUrl = (home: string, id: number) => `${home.replace(/\/+$/, "")}/wp-admin/post.php?post=${id}&action=edit`;

export async function saveDraft(site: Site, login: Login, draft: Draft, before: Kept | null, send: Send = safeSend): Promise<Saved> {
  const done = (outcome: Saved["outcome"], d: any): Saved => ({ outcome, postId: d.id, modified: String(d.modified_gmt ?? ""), edit: editUrl(site.home, d.id) });
  const post = { title: draft.title, content: draft.content, status: "draft" };

  if (before) {
    const now = await call(send, site, login, `wp/v2/posts/${before.postId}`, { query: { context: "edit", _fields: FIELDS } });
    if (now.status === 200 && now.data?.id) {
      // Their words, once they've touched it. A draft we'd overwrite is work they'd lose.
      if (now.data.status !== "draft" && now.data.status !== "trash") return done("theirs", now.data);
      if (now.data.status === "draft" && String(now.data.modified_gmt) !== before.modified) return done("theirs", now.data);
      if (now.data.status === "draft") {
        const r = await call(send, site, login, `wp/v2/posts/${before.postId}`, { query: { _fields: FIELDS }, body: post });
        if (r.status !== 200 || !r.data?.id) throw new WordPressError(refusal(r));
        return done("updated", r.data);
      }
    } else if (now.status !== 404 && now.status !== 410) throw new WordPressError(refusal(now));
    // In the bin, or gone: they asked for it again, so make it again.
  }
  const r = await call(send, site, login, "wp/v2/posts", { query: { _fields: FIELDS }, body: post });
  if ((r.status !== 201 && r.status !== 200) || !r.data?.id) throw new WordPressError(refusal(r));
  return done("new", r.data);
}
