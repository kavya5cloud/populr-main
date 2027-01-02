import { CONSTRAINTS, MAYBE_SENT } from "./adapters";
import { appCredential } from "./app-credentials";
import { describeError, isRetryable, request, type HttpResult } from "./http";
import { loadPicture, type LoadPicture } from "./pictures";
import { publicPicture } from "./public-picture";
import type { ConnectionCheck, OAuthToken, PlatformConstraints, PublishRequest, PublishResult, SocialAdapter, SocialPlatform } from "./types";

// Instagram, Facebook Pages and Threads.
//
// Three products of one company that work three different ways:
//   Instagram  takes the address of a picture and comes to fetch it. A post is made, waited for,
//              then published.
//   Facebook   takes the picture itself, and publishes in one go. A post belongs to a Page, and
//              the Page has a token of its own.
//   Threads    works like Instagram, and can also post words alone.
//
// Written against the documentation as it stood in January 2027.
// https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login
// https://developers.facebook.com/docs/graph-api/reference/page/photos/
// https://developers.facebook.com/docs/threads/posts

export const GRAPH = "v27.0";
const IG = `https://graph.instagram.com/${GRAPH}`, FB = `https://graph.facebook.com/${GRAPH}`, TH = "https://graph.threads.com/v1.0";
const DAY = 86_400_000;

type Fields = Record<string, string>;
const query = (base: string, f: Fields) => `${base}?${new URLSearchParams(f)}`;
const form = (f: Fields): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(f).toString() });
/** Ids come back as text, and sometimes as numbers too big for JavaScript to hold. Only the text is trusted. */
const text = (b: unknown, key: string): string => { const v = (b as Record<string, unknown> | null)?.[key]; return typeof v === "string" ? v : ""; };
const num = (b: unknown, key: string): number | null => { const v = (b as Record<string, unknown> | null)?.[key]; return typeof v === "number" ? v : null; };
const silent = (r: HttpResult) => r.status === 0 && !!r.error?.startsWith("no response");

/** What Meta says when a login is no longer good. It answers 400 for this, not 401. */
const loggedOut = (r: HttpResult) => r.status === 401 || (r.body as { error?: { code?: unknown } } | null)?.error?.code === 190;

/** What one post holds. An emoji counts as several characters on Threads. */
export const threadsLength = (s: string): number => [...s].reduce((n, c) => n + (/\p{Extended_Pictographic}/u.test(c) ? Buffer.byteLength(c) : c.length), 0);

abstract class MetaAdapter implements SocialAdapter {
  abstract readonly platform: SocialPlatform;
  protected abstract readonly name: string;
  constructor(protected now: () => number = Date.now, protected load: LoadPicture = loadPicture, protected wait: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms)), protected host: typeof publicPicture = publicPicture) {}

  constraints(): PlatformConstraints {
    // What Populr can send, which is less than they allow: one picture, no video.
    return { platform: this.platform, ...CONSTRAINTS[this.platform], maxAssets: 1, allowsVideo: false };
  }

  protected no(detail: string, again = false): PublishResult { return { ok: false, platform: this.platform, error: again ? `${detail} (retryable)` : detail, at: this.now() }; }
  protected unclear(what: string) { return this.no(`${MAYBE_SENT}: ${what}. Look at the account before you press retry.`); }
  protected refused(r: HttpResult, doing: string) { return this.no(loggedOut(r) ? `${this.name} has signed Populr out. Connect it again.` : `${this.name} didn't take ${doing}: ${describeError(r)}`, isRetryable(r.status)); }

  protected check(req: PublishRequest): string | null {
    const c = this.constraints(), length = this.platform === "threads" ? threadsLength(req.content.text) : req.content.text.length;
    if (!req.content.text.trim() && !req.assets.length) return "nothing to post";
    if (length > c.maxText) return `text exceeds ${c.maxText} characters`;
    if (c.requiresAsset && !req.assets.length) return `${this.name} needs a picture with every post`;
    if (req.assets.length > 1) return `Populr can put one picture on a ${this.name} post`;
    if (req.assets.some((a) => a.kind !== "image")) return `only a picture can go on a ${this.name} post`;
    return null;
  }

  abstract publish(req: PublishRequest, token: OAuthToken): Promise<PublishResult>;
  abstract refreshToken(token: OAuthToken): Promise<OAuthToken>;
  protected abstract me(token: OAuthToken): Promise<HttpResult>;

  async schedule(_req: PublishRequest, _token: OAuthToken, at: number): Promise<PublishResult> {
    return { ok: false, platform: this.platform, error: "native scheduling not supported — Populr will dispatch at time", at };
  }

  async delete(_id: string, _token: OAuthToken): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: `Delete it in the ${this.name} app. ${this.name} doesn't let Populr do that.` };
  }

  async validateConnection(token: OAuthToken): Promise<ConnectionCheck> {
    if (!token.accessToken) return { ok: false, status: "disconnected" };
    if (token.expiresAt != null && token.expiresAt <= this.now()) return { ok: false, status: "expired", detail: "token expired" };
    const r = await this.me(token);
    if (r.ok) return { ok: true, status: "connected" };
    if (loggedOut(r)) return { ok: false, status: "expired", detail: `${this.name} has signed Populr out` };
    // No answer is not a sign that the connection is broken.
    return isRetryable(r.status) ? { ok: true, status: "connected", detail: `could not verify: ${describeError(r)}` } : { ok: false, status: "error", detail: describeError(r) };
  }

  /** Waits for them to fetch the picture and get the post ready. Null when it is. */
  protected async untilReady(ask: () => Promise<HttpResult>, field: string): Promise<PublishResult | null> {
    for (const ms of [1_500, 2_000, 3_000, 4_000, 5_000, 6_000, 8_000]) {
      await this.wait(ms);
      const r = await ask(), state = text(r.body, field);
      if (state === "FINISHED" || state === "PUBLISHED") return null;
      if (state === "ERROR" || state === "EXPIRED") return this.no(`${this.name} couldn't use this picture. Try another one.`);
      if (loggedOut(r)) return this.refused(r, "the post");
    }
    return this.no(`${this.name} is taking a long time with the picture, so nothing was posted yet`, true);
  }

  /** The picture at an address they can fetch. */
  protected async picture(req: PublishRequest): Promise<{ url: string } | PublishResult | null> {
    if (!req.assets.length) return null;
    const p = await this.load(req.tenant, req.assets[0]).catch(() => null);
    if (!p) return this.no("the picture for this post is missing, so nothing was posted");
    try { return { url: await this.host(req.tenant, p.bytes) }; }
    catch { return this.no("the picture couldn't be made ready, so nothing was posted", true); }
  }
}

// ---------------------------------------------------------------- Instagram

export class InstagramAdapter extends MetaAdapter {
  readonly platform: SocialPlatform = "instagram_business";
  protected readonly name = "Instagram";
  /** A login lasts sixty days and is renewed by using it. Somebody who posts once a week must not lose it in between. */
  readonly refreshWithinMs = 45 * DAY;

  async publish(req: PublishRequest, token: OAuthToken): Promise<PublishResult> {
    const wrong = this.check(req);
    if (wrong) return this.no(wrong);
    const picture = await this.picture(req);
    if (!picture) return this.no("Instagram needs a picture with every post");
    if (!("url" in picture)) return picture;
    const key = token.accessToken, asset = req.assets[0];
    const made = await request(`${IG}/${token.externalId}/media`, { ...form({
      image_url: picture.url, caption: req.content.text, access_token: key,
      ...(asset.altText ? { alt_text: asset.altText.slice(0, 1_000) } : {}), ...(asset.madeByAi ? { is_ai_generated: "true" } : {}),
    }), timeoutMs: 30_000 });
    const draft = text(made.body, "id");
    // Nothing has been published yet, so any failure up to here is safe to try again.
    if (!made.ok || !draft) return this.refused(made, "the post");
    const waiting = await this.untilReady(() => request(query(`${IG}/${draft}`, { fields: "status_code", access_token: key })), "status_code");
    if (waiting) return waiting;
    const out = await request(`${IG}/${token.externalId}/media_publish`, { ...form({ creation_id: draft, access_token: key }), timeoutMs: 30_000 });
    if (silent(out)) return this.unclear("Instagram didn't answer in time");
    const id = text(out.body, "id");
    if (!out.ok) return this.refused(out, "the post");
    if (!id) return this.unclear("Instagram accepted the post but returned no id");
    const link = text((await request(query(`${IG}/${id}`, { fields: "permalink", access_token: key }))).body, "permalink");
    return { ok: true, platform: this.platform, externalId: id, permalink: link || `https://www.instagram.com/${token.handle.replace(/^@/, "")}/`, at: this.now() };
  }

  protected me(t: OAuthToken) { return request(query(`${IG}/me`, { fields: "user_id", access_token: t.accessToken })); }
  refreshToken(t: OAuthToken) { return renew(t, query("https://graph.instagram.com/refresh_access_token", { grant_type: "ig_refresh_token", access_token: t.accessToken }), this.now); }
}

// ---------------------------------------------------------------- Threads

export class ThreadsAdapter extends MetaAdapter {
  readonly platform: SocialPlatform = "threads";
  protected readonly name = "Threads";
  readonly refreshWithinMs = 45 * DAY;

  async publish(req: PublishRequest, token: OAuthToken): Promise<PublishResult> {
    const wrong = this.check(req);
    if (wrong) return this.no(wrong);
    const picture = await this.picture(req);
    if (picture && !("url" in picture)) return picture;
    const key = token.accessToken, asset = req.assets[0];
    const made = await request(`${TH}/${token.externalId}/threads`, { ...form({
      media_type: picture ? "IMAGE" : "TEXT", text: req.content.text, access_token: key,
      ...(picture ? { image_url: picture.url } : {}), ...(asset?.altText ? { alt_text: asset.altText.slice(0, 1_000) } : {}), ...(asset?.madeByAi ? { is_made_with_ai: "true" } : {}),
    }), timeoutMs: 30_000 });
    const draft = text(made.body, "id");
    if (!made.ok || !draft) return this.refused(made, "the post");
    const waiting = await this.untilReady(() => request(query(`${TH}/${draft}`, { fields: "status", access_token: key })), "status");
    if (waiting) return waiting;
    const out = await request(`${TH}/${token.externalId}/threads_publish`, { ...form({ creation_id: draft, access_token: key }), timeoutMs: 30_000 });
    if (silent(out)) return this.unclear("Threads didn't answer in time");
    const id = text(out.body, "id");
    if (!out.ok) return this.refused(out, "the post");
    if (!id) return this.unclear("Threads accepted the post but returned no id");
    const link = text((await request(query(`${TH}/${id}`, { fields: "permalink", access_token: key }))).body, "permalink");
    return { ok: true, platform: this.platform, externalId: id, permalink: link || `https://www.threads.com/@${token.handle.replace(/^@/, "")}`, at: this.now() };
  }

  protected me(t: OAuthToken) { return request(query(`${TH}/me`, { fields: "id", access_token: t.accessToken })); }
  refreshToken(t: OAuthToken) { return renew(t, query("https://graph.threads.com/refresh_access_token", { grant_type: "th_refresh_token", access_token: t.accessToken }), this.now); }
}

/** A fresh sixty days. The old login still works if this fails, so it's kept. */
async function renew(token: OAuthToken, url: string, now: () => number): Promise<OAuthToken> {
  const r = await request(url), access = text(r.body, "access_token"), lasts = num(r.body, "expires_in");
  return r.ok && access ? { ...token, accessToken: access, expiresAt: lasts ? now() + lasts * 1000 : token.expiresAt } : token;
}

// ---------------------------------------------------------------- Facebook Pages

export class FacebookPagesAdapter extends MetaAdapter {
  readonly platform: SocialPlatform = "facebook_pages";
  protected readonly name = "Facebook";

  async publish(req: PublishRequest, token: OAuthToken): Promise<PublishResult> {
    const wrong = this.check(req);
    if (wrong) return this.no(wrong);
    let out: HttpResult;
    if (req.assets.length) {
      const p = await this.load(req.tenant, req.assets[0]).catch(() => null);
      if (!p) return this.no("the picture for this post is missing, so nothing was posted");
      const body = new FormData();
      body.set("source", new Blob([p.bytes as BlobPart], { type: p.mime }), p.mime === "image/png" ? "picture.png" : "picture.jpg");
      body.set("caption", req.content.text);
      if (req.assets[0].altText) body.set("alt_text_custom", req.assets[0].altText);
      body.set("access_token", token.accessToken);
      out = await request(`${FB}/${token.externalId}/photos`, { method: "POST", body, timeoutMs: 40_000 });
    } else out = await request(`${FB}/${token.externalId}/feed`, { ...form({ message: req.content.text, access_token: token.accessToken }), timeoutMs: 30_000 });
    // One call does it all here, so no answer could mean it's up.
    if (silent(out)) return this.unclear("Facebook didn't answer in time");
    if (!out.ok) return this.refused(out, "the post");
    const id = text(out.body, "post_id") || text(out.body, "id");
    return id ? { ok: true, platform: this.platform, externalId: id, permalink: `https://www.facebook.com/${id}`, at: this.now() } : this.unclear("Facebook accepted the post but returned no id");
  }

  async delete(id: string, token: OAuthToken): Promise<{ ok: boolean; error?: string }> {
    if (!id) return { ok: false, error: "no post id" };
    const r = await request(query(`${FB}/${id}`, { access_token: token.accessToken }), { method: "DELETE" });
    return r.ok || r.status === 404 ? { ok: true } : { ok: false, error: describeError(r) };
  }

  protected me(t: OAuthToken) { return request(query(`${FB}/${t.externalId}`, { fields: "id", access_token: t.accessToken })); }
  /** A Page's token made from a long-lived login has no end date. When it stops, only the owner can make another. */
  async refreshToken(t: OAuthToken) { return t; }
}

// ---------------------------------------------------------------- Connecting

export const META_SCOPES: Partial<Record<SocialPlatform, string[]>> = {
  instagram_business: ["instagram_business_basic", "instagram_business_content_publish"],
  facebook_pages: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  threads: ["threads_basic", "threads_content_publish"],
};
export const isMeta = (p: SocialPlatform) => p in META_SCOPES;

export function metaAuthUrl(platform: SocialPlatform, o: { clientId: string; uri: string; state: string }): string | null {
  const scope = META_SCOPES[platform]?.join(","), shared = { client_id: o.clientId, redirect_uri: o.uri, response_type: "code", state: o.state };
  if (!scope) return null;
  if (platform === "instagram_business") return query("https://www.instagram.com/oauth/authorize", { ...shared, scope });
  if (platform === "threads") return query("https://threads.com/oauth/authorize", { ...shared, scope });
  // An app set up as Facebook Login for Business names its permissions in a saved setting instead.
  const config = process.env.FACEBOOK_PAGES_CONFIG_ID?.trim();
  return query(`https://www.facebook.com/${GRAPH}/dialog/oauth`, { ...shared, ...(config ? { config_id: config } : { scope }) });
}

type Exchange = { ok: true; token: OAuthToken } | { ok: false; error: string };

/** The code they came back with, turned into a login that lasts. */
export async function metaExchange(platform: SocialPlatform, rawCode: string, uri: string, now: () => number = Date.now): Promise<Exchange> {
  const app = appCredential(platform), code = rawCode.replace(/#_$/, ""), scopes = META_SCOPES[platform] ?? [];
  if (!app) return { ok: false, error: `${platform} has no app credentials configured` };
  const id = { client_id: app.clientId, client_secret: app.clientSecret };

  if (platform === "facebook_pages") {
    const first = await request(query(`${FB}/oauth/access_token`, { ...id, redirect_uri: uri, code })), short = text(first.body, "access_token");
    if (!first.ok || !short) return { ok: false, error: describeError(first) };
    const long = await request(query(`${FB}/oauth/access_token`, { ...id, grant_type: "fb_exchange_token", fb_exchange_token: short })), access = text(long.body, "access_token");
    if (!long.ok || !access) return { ok: false, error: describeError(long) };
    // This is the person's login. Posting needs the Page's: see pagesFor and asPage.
    return { ok: true, token: { accessToken: access, refreshToken: "", expiresAt: null, scopes, externalId: "", handle: "" } };
  }

  const ig = platform === "instagram_business", name = ig ? "Instagram" : "Threads";
  const first = await request(ig ? "https://api.instagram.com/oauth/access_token" : "https://graph.threads.com/oauth/access_token", form({ ...id, grant_type: "authorization_code", redirect_uri: uri, code }));
  const listed = (first.body as { data?: unknown[] } | null)?.data, short = text(Array.isArray(listed) ? listed[0] : first.body, "access_token");
  if (!first.ok || !short) return { ok: false, error: describeError(first) };
  const long = await request(ig
    ? query("https://graph.instagram.com/access_token", { grant_type: "ig_exchange_token", client_secret: app.clientSecret, access_token: short })
    : query("https://graph.threads.com/access_token", { grant_type: "th_exchange_token", client_secret: app.clientSecret, access_token: short }));
  const access = text(long.body, "access_token"), lasts = num(long.body, "expires_in");
  // Without this it would stop working within the hour, and every post after that would fail.
  if (!long.ok || !access) return { ok: false, error: describeError(long) };
  const who = await request(ig ? query(`${IG}/me`, { fields: "user_id,username", access_token: access }) : query(`${TH}/me`, { fields: "id,username", access_token: access }));
  const userId = text(who.body, ig ? "user_id" : "id"), username = text(who.body, "username");
  if (!who.ok || !userId) return { ok: false, error: `connected, but ${name} would not say whose account it is: ${describeError(who)}` };
  return { ok: true, token: { accessToken: access, refreshToken: "", expiresAt: now() + (lasts ?? 60 * 86_400) * 1000, scopes, externalId: userId, handle: username ? `@${username}` : `${name} account` } };
}

export type Page = { id: string; name: string };
type OwnPage = Page & { token: string };

/** The Pages this person shared with Populr and is allowed to post on. */
async function ownPages(login: string): Promise<OwnPage[] | { error: string }> {
  const r = await request(query(`${FB}/me/accounts`, { fields: "id,name,access_token,tasks", limit: "100", access_token: login }));
  if (!r.ok) return { error: describeError(r) };
  const rows = (r.body as { data?: unknown[] } | null)?.data ?? [];
  return rows.flatMap((p) => {
    const tasks = (p as { tasks?: unknown }).tasks, id = text(p, "id"), token = text(p, "access_token");
    return id && token && (!Array.isArray(tasks) || tasks.includes("CREATE_CONTENT")) ? [{ id, token, name: text(p, "name") || "Facebook Page" }] : [];
  });
}

export async function pagesFor(login: string): Promise<Page[] | { error: string }> {
  const all = await ownPages(login);
  return "error" in all ? all : all.map(({ id, name }) => ({ id, name }));
}

/** The login for one Page, which is what posts on it. Null when that Page isn't theirs to post on. */
export async function asPage(login: string, pageId: string): Promise<OAuthToken | null> {
  const all = await ownPages(login), page = "error" in all ? undefined : all.find((p) => p.id === pageId);
  return page ? { accessToken: page.token, refreshToken: "", expiresAt: null, scopes: META_SCOPES.facebook_pages!, externalId: page.id, handle: page.name } : null;
}
