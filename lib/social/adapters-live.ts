import { CONSTRAINTS, MAYBE_SENT } from "./adapters";
import { describeError, isRetryable, redact, request, type HttpResult } from "./http";
import type {
  ConnectionCheck, OAuthToken, PlatformConstraints, PublishRequest, PublishResult,
  SocialAdapter, SocialPlatform,
} from "./types";
import { appCredential } from "./app-credentials";
import { LINKEDIN_VERSION } from "./linkedin-pages";
import { FacebookPagesAdapter, InstagramAdapter, ThreadsAdapter } from "./meta";
import { loadPicture, type LoadPicture } from "./pictures";
import { asJpeg } from "./public-picture";

// Live adapters for LinkedIn and X. Instagram, Facebook and Threads are in meta.ts.
//
// These implement exactly the same SocialAdapter interface as the reference ones, so the
// scheduler, queue and workers are unchanged — they only ever talk to the interface.
//
// Neither platform offers server-side scheduling on these endpoints, so `schedule` does not
// pretend to. It reports that Populr dispatches at the requested time, which is true: the
// queue holds the job and calls `publish` when it comes due. Claiming native scheduling
// would silently drop the time.
//
// Text limits are NOT re-checked here beyond the shared constraint check — the composer and
// pre-publish pipeline already fit text to the platform, and duplicating the rule in two
// places is how the two drift apart.

/** Shared constraint validation. Adapter owns platform rules; this is the same check the
 *  reference adapter runs, so behaviour does not change when a platform goes live. */
function checkConstraints(platform: SocialPlatform, req: PublishRequest): string | null {
  const c = CONSTRAINTS[platform];
  if (!req.content.text.trim() && req.assets.length === 0) return "nothing to post";
  if (req.content.text.length > c.maxText) return `text exceeds ${c.maxText} chars`;
  if (req.assets.length > c.maxAssets) return `too many assets (max ${c.maxAssets})`;
  if (c.requiresAsset && req.assets.length === 0) return "at least one media asset is required";
  if (!c.allowsVideo && req.assets.some((a) => a.kind === "video")) return "video is not supported";
  return null;
}

/** A failed provider call, shaped so the queue can tell "try again" from "this will never
 *  work". The retryable marker is carried in the message because PublishResult has no field
 *  for it and inventing one would ripple through every stored job. */
function failure(platform: SocialPlatform, at: number, detail: string, retryable: boolean): PublishResult {
  return { ok: false, platform, error: retryable ? `${detail} (retryable)` : detail, at };
}

/** The post was sent off and nobody said whether it arrived. */
function unclear(platform: SocialPlatform, at: number, what: string): PublishResult {
  return failure(platform, at, `${MAYBE_SENT}: ${what}. Look at the account before you press retry.`, false);
}
const noAnswer = (r: HttpResult) => r.status === 0 && !!r.error?.startsWith("no response");

// ---------------------------------------------------------------- LinkedIn

/**
 * Words as LinkedIn wants them. Its post text is a small markup language, and a bracket, an @ or
 * an underscore sent as it is gets read as part of that. A plain #word stays, so it's a hashtag.
 */
export const littleText = (text: string): string =>
  text.replace(/[\\|{}@[\]()<>#*_~]/g, (c, i: number) => (c === "#" && /(?:^|\s)$/.test(text.slice(0, i)) && /^[\p{L}\p{N}]/u.test(text.slice(i + 1)) ? c : `\\${c}`));

/** The access token goes with the picture, so the picture only goes to LinkedIn. */
const isLinkedIn = (url: string) => { try { const u = new URL(url); return u.protocol === "https:" && /(?:^|\.)linkedin\.com$/.test(u.hostname); } catch { return false; } };

/**
 * LinkedIn posts via the Posts API, with words and one picture.
 *
 * A picture goes up first and the post names it. If the picture doesn't make it, nothing is
 * posted: a post that quietly lost its picture can't be taken back. Several pictures and video
 * each need a different kind of post, so they are refused.
 */
export class LinkedInAdapter implements SocialAdapter {
  readonly platform: SocialPlatform = "linkedin";
  constructor(private now: () => number = Date.now, private load: LoadPicture = loadPicture) {}

  constraints(): PlatformConstraints {
    // What this can send, not LinkedIn's real 9. The scheduler validates against it, which stops
    // a post with five pictures from being queued and failing at the last moment.
    return { platform: this.platform, ...CONSTRAINTS.linkedin, maxAssets: 1, allowsVideo: false };
  }

  /** Puts the picture on LinkedIn. Nothing has been posted yet, so any failure here is safe to try again. */
  private async upload(req: PublishRequest, owner: string, token: OAuthToken): Promise<{ id: string } | { error: string; again: boolean }> {
    const picture = await this.load(req.tenant, req.assets[0]).catch(() => null);
    if (!picture) return { error: "the picture for this post is missing, so nothing was posted", again: false };
    const start = await request("https://api.linkedin.com/rest/images?action=initializeUpload", {
      method: "POST", headers: this.headers(token), body: JSON.stringify({ initializeUploadRequest: { owner } }),
    });
    if (!start.ok) return { error: `LinkedIn didn't take the picture: ${describeError(start)}`, again: isRetryable(start.status) };
    const { uploadUrl, image } = ((start.body as { value?: { uploadUrl?: unknown; image?: unknown } } | null)?.value ?? {});
    if (typeof uploadUrl !== "string" || typeof image !== "string" || !isLinkedIn(uploadUrl)) return { error: "LinkedIn gave nowhere to put the picture", again: true };
    const sent = await request(uploadUrl, {
      method: "PUT", headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": picture.mime }, body: new Blob([picture.bytes as BlobPart]), timeoutMs: 30_000,
    });
    return sent.ok ? { id: image } : { error: `LinkedIn didn't take the picture: ${describeError(sent)}`, again: isRetryable(sent.status) };
  }

  private headers(token: OAuthToken): Record<string, string> {
    return {
      Authorization: `Bearer ${token.accessToken}`,
      "Content-Type": "application/json",
      "X-Restli-Protocol-Version": "2.0.0",
      "LinkedIn-Version": LINKEDIN_VERSION,
    };
  }

  async publish(req: PublishRequest, token: OAuthToken): Promise<PublishResult> {
    const at = this.now();
    const err = checkConstraints(this.platform, req)
      ?? (req.assets.length > 1 ? "Populr can put one picture on a LinkedIn post" : req.assets.some((a) => a.kind !== "image") ? "only a picture can go on a LinkedIn post" : null);
    if (err) return failure(this.platform, at, err, false);
    if (!token.externalId) return failure(this.platform, at, "account is missing its LinkedIn member id — reconnect", false);

    // Post as the Page when one was chosen at connect time, otherwise as the person.
    // LinkedIn rejects an organization URN unless w_organization_social was granted, so an
    // account that never got that scope simply never carries an organizationId.
    const author = token.organizationId
      ? `urn:li:organization:${token.organizationId}`
      : `urn:li:person:${token.externalId}`;

    const picture = req.assets.length ? await this.upload(req, author, token) : null;
    if (picture && "error" in picture) return failure(this.platform, at, picture.error, picture.again);

    const body = {
      author,
      commentary: littleText(req.content.text),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      ...(picture ? { content: { media: { id: picture.id, altText: (req.assets[0].altText ?? "").slice(0, 300) } } } : {}),
    };

    const res = await request("https://api.linkedin.com/rest/posts", {
      method: "POST", headers: this.headers(token), body: JSON.stringify(body),
    });

    if (noAnswer(res)) return unclear(this.platform, at, "LinkedIn didn't answer in time");
    if (!res.ok) return failure(this.platform, at, describeError(res), isRetryable(res.status));

    // The created post's URN comes back in a header, not the body.
    const urn = res.headers?.get("x-restli-id")
      ?? (res.body && typeof res.body === "object" ? String((res.body as Record<string, unknown>).id ?? "") : "");
    if (!urn) return unclear(this.platform, at, "LinkedIn accepted the post but returned no id");

    return {
      ok: true, platform: this.platform, externalId: urn,
      permalink: `https://www.linkedin.com/feed/update/${urn}`, at,
    };
  }

  async schedule(_req: PublishRequest, _token: OAuthToken, at: number): Promise<PublishResult> {
    return { ok: false, platform: this.platform, error: "native scheduling not supported — Populr will dispatch at time", at };
  }

  async delete(externalId: string, token: OAuthToken): Promise<{ ok: boolean; error?: string }> {
    if (!externalId) return { ok: false, error: "no post id" };
    const res = await request(`https://api.linkedin.com/rest/posts/${encodeURIComponent(externalId)}`, {
      method: "DELETE", headers: this.headers(token),
    });
    // Already gone is the desired end state, not a failure.
    if (res.status === 404) return { ok: true };
    return res.ok ? { ok: true } : { ok: false, error: describeError(res) };
  }

  /**
   * LinkedIn issues refresh tokens only to apps approved for them. Without one the token
   * simply expires and the member reconnects — so this returns the token unchanged rather
   * than inventing a new expiry the way the reference adapter does.
   */
  async refreshToken(token: OAuthToken): Promise<OAuthToken> {
    const app = appCredential("linkedin");
    if (!app || !token.refreshToken) return token;

    const res = await request("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: token.refreshToken,
        client_id: app.clientId,
        client_secret: app.clientSecret,
      }).toString(),
    });
    if (!res.ok) return token;

    const b = res.body as Record<string, unknown>;
    const access = typeof b?.access_token === "string" ? b.access_token : null;
    if (!access) return token;
    const expiresIn = typeof b.expires_in === "number" ? b.expires_in : null;
    return {
      ...token,
      accessToken: access,
      refreshToken: typeof b.refresh_token === "string" ? b.refresh_token : token.refreshToken,
      expiresAt: expiresIn != null ? this.now() + expiresIn * 1000 : token.expiresAt,
    };
  }

  async validateConnection(token: OAuthToken): Promise<ConnectionCheck> {
    if (!token.accessToken) return { ok: false, status: "disconnected" };
    if (token.expiresAt != null && token.expiresAt <= this.now()) return { ok: false, status: "expired", detail: "token expired" };

    const res = await request("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${token.accessToken}` },
    });
    if (res.status === 401) return { ok: false, status: "expired", detail: "LinkedIn rejected the token" };
    // A network blip is not evidence the connection is broken — do not mark it disconnected.
    if (!res.ok) return isRetryable(res.status)
      ? { ok: true, status: "connected", detail: `could not verify: ${describeError(res)}` }
      : { ok: false, status: "error", detail: describeError(res) };
    return { ok: true, status: "connected" };
  }
}

// ---------------------------------------------------------------- X

export const X_API = "https://api.x.com";

/** X's own limit for a picture on a post. */
const X_PICTURE_BYTES = 5 * 1024 * 1024;

/**
 * X posts, with words and one picture.
 *
 * X charges the app for every post, from credit bought in advance. With none left the post is
 * refused, which comes back as a plain failure.
 */
export class XAdapter implements SocialAdapter {
  readonly platform: SocialPlatform = "x";
  constructor(private now: () => number = Date.now, private load: LoadPicture = loadPicture) {}

  constraints(): PlatformConstraints {
    return { platform: this.platform, ...CONSTRAINTS.x, maxAssets: 1, allowsVideo: false };
  }

  /** Puts the picture on X. Nothing has been posted yet, so a failure here is safe to try again. */
  private async upload(req: PublishRequest, token: OAuthToken): Promise<{ id: string } | { error: string; again: boolean }> {
    const p = await this.load(req.tenant, req.assets[0]).catch(() => null);
    if (!p) return { error: "the picture for this post is missing, so nothing was posted", again: false };
    const small = p.bytes.length <= X_PICTURE_BYTES ? p : { bytes: await asJpeg(p.bytes), mime: "image/jpeg" };
    const body = new FormData();
    body.set("media", new Blob([small.bytes as BlobPart], { type: small.mime }), small.mime === "image/png" ? "picture.png" : "picture.jpg");
    body.set("media_category", "tweet_image");
    const r = await request(`${X_API}/2/media/upload`, { method: "POST", headers: { Authorization: `Bearer ${token.accessToken}` }, body, timeoutMs: 30_000 });
    const id = (r.body as { data?: { id?: unknown } } | null)?.data?.id;
    if (r.status === 403) return { error: "X didn't take the picture. Connect X again, so Populr may send pictures", again: false };
    return r.ok && typeof id === "string" ? { id } : { error: `X didn't take the picture: ${describeError(r)}`, again: isRetryable(r.status) };
  }

  async publish(req: PublishRequest, token: OAuthToken): Promise<PublishResult> {
    const at = this.now();
    const err = checkConstraints(this.platform, req) ?? (req.assets.some((a) => a.kind !== "image") ? "only a picture can go on an X post" : null);
    if (err) return failure(this.platform, at, err, false);

    const picture = req.assets.length ? await this.upload(req, token) : null;
    if (picture && "error" in picture) return failure(this.platform, at, picture.error, picture.again);

    const res = await request(`${X_API}/2/tweets`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: req.content.text, ...(picture ? { media: { media_ids: [picture.id] } } : {}), ...(req.assets[0]?.madeByAi ? { made_with_ai: true } : {}) }),
    });

    if (noAnswer(res)) return unclear(this.platform, at, "X didn't answer in time");
    if (!res.ok) {
      const detail = res.status === 403 || res.status === 402
        ? `X refused the post. The X app may be out of credit, or not allowed to post (${describeError(res)})`
        : describeError(res);
      return failure(this.platform, at, detail, isRetryable(res.status));
    }

    const data = (res.body as Record<string, unknown>)?.data as Record<string, unknown> | undefined;
    const id = data && typeof data.id === "string" ? data.id : "";
    if (!id) return unclear(this.platform, at, "X accepted the post but returned no id");

    const handle = token.handle?.replace(/^@/, "") || "i";
    return { ok: true, platform: this.platform, externalId: id, permalink: `https://x.com/${handle}/status/${id}`, at };
  }

  async schedule(_req: PublishRequest, _token: OAuthToken, at: number): Promise<PublishResult> {
    return { ok: false, platform: this.platform, error: "native scheduling not supported — Populr will dispatch at time", at };
  }

  async delete(externalId: string, token: OAuthToken): Promise<{ ok: boolean; error?: string }> {
    if (!externalId) return { ok: false, error: "no post id" };
    const res = await request(`${X_API}/2/tweets/${encodeURIComponent(externalId)}`, {
      method: "DELETE", headers: { Authorization: `Bearer ${token.accessToken}` },
    });
    if (res.status === 404) return { ok: true };
    return res.ok ? { ok: true } : { ok: false, error: describeError(res) };
  }

  /** X refresh needs the offline.access scope and Basic auth with the app credentials. */
  async refreshToken(token: OAuthToken): Promise<OAuthToken> {
    const app = appCredential("x");
    if (!app || !token.refreshToken) return token;

    const basic = Buffer.from(`${app.clientId}:${app.clientSecret}`).toString("base64");
    const res = await request(`${X_API}/2/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: token.refreshToken,
        client_id: app.clientId,
      }).toString(),
    });
    if (!res.ok) return token;

    const b = res.body as Record<string, unknown>;
    const access = typeof b?.access_token === "string" ? b.access_token : null;
    if (!access) return token;
    const expiresIn = typeof b.expires_in === "number" ? b.expires_in : null;
    return {
      ...token,
      accessToken: access,
      refreshToken: typeof b.refresh_token === "string" ? b.refresh_token : token.refreshToken,
      expiresAt: expiresIn != null ? this.now() + expiresIn * 1000 : token.expiresAt,
    };
  }

  async validateConnection(token: OAuthToken): Promise<ConnectionCheck> {
    if (!token.accessToken) return { ok: false, status: "disconnected" };
    if (token.expiresAt != null && token.expiresAt <= this.now()) return { ok: false, status: "expired", detail: "token expired" };

    const res = await request(`${X_API}/2/users/me`, {
      headers: { Authorization: `Bearer ${token.accessToken}` },
    });
    if (res.status === 401) return { ok: false, status: "expired", detail: "X rejected the token" };
    if (!res.ok) return isRetryable(res.status)
      ? { ok: true, status: "connected", detail: `could not verify: ${describeError(res)}` }
      : { ok: false, status: "error", detail: describeError(res) };
    return { ok: true, status: "connected" };
  }
}

/** Live adapters for the platforms that have app credentials configured. */
export function createLiveAdapters(now: () => number = Date.now): Partial<Record<SocialPlatform, SocialAdapter>> {
  const out: Partial<Record<SocialPlatform, SocialAdapter>> = {};
  if (appCredential("linkedin")) out.linkedin = new LinkedInAdapter(now);
  if (appCredential("x")) out.x = new XAdapter(now);
  if (appCredential("instagram_business")) out.instagram_business = new InstagramAdapter(now);
  if (appCredential("facebook_pages")) out.facebook_pages = new FacebookPagesAdapter(now);
  if (appCredential("threads")) out.threads = new ThreadsAdapter(now);
  return out;
}

export { redact };
