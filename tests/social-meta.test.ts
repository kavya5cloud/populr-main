import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { XAdapter } from "@/lib/social/adapters-live";
import { openTo } from "@/lib/social/app-credentials";
import { describeError } from "@/lib/social/http";
import { asPage, FacebookPagesAdapter, InstagramAdapter, metaAuthUrl, metaExchange, pagesFor, ThreadsAdapter, threadsLength } from "@/lib/social/meta";
import { measure } from "@/lib/social/pictures";
import { asJpeg, pictureToken, publicPicture, readPictureToken } from "@/lib/social/public-picture";
import { InMemoryStorage, assetKey, setStorage } from "@/lib/creative/storage";
import { executeJob } from "@/lib/social/worker";
import { AdapterRegistry } from "@/lib/social/registry";
import { OAuthService } from "@/lib/social/oauth";
import type { Asset, OAuthToken, PublishJob, PublishRequest, SocialPlatform } from "@/lib/social/types";
import { GET as servePicture } from "@/app/api/social/picture/[token]/route";

// Instagram, Facebook and Threads. Every call is stubbed: what matters is what is asked for, in
// what order, and what happens when an answer is missing. Nothing may be posted twice, and nothing
// may say it was posted when it wasn't.

const DAY = 86_400_000, NOW = Date.UTC(2027, 0, 4);
const token: OAuthToken = { accessToken: "at_secret", refreshToken: "", expiresAt: null, scopes: [], externalId: "17841405822304914", handle: "@latewren" };
const pic: Asset = { id: "p.png", kind: "image", uri: "key", mime: "image/png", altText: "Nine days, by hand." };
const req = (platform: SocialPlatform, text = "Nine days, by hand.", assets: Asset[] = []): PublishRequest => ({ tenant: "user:1", accountId: "acc", platform, content: { text, assetIds: [] }, assets });
type Call = { url: string; method: string; body: URLSearchParams | FormData | string | null };
const calls: Call[] = [];
function answer(fn: (url: URL, c: Call) => unknown) {
  calls.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const raw = init?.body, body = raw instanceof FormData ? raw : typeof raw === "string" && raw.includes("=") && !raw.startsWith("{") ? new URLSearchParams(raw) : (raw as string) ?? null;
    const c: Call = { url: String(input), method: init?.method ?? "GET", body }; calls.push(c);
    const out = fn(new URL(c.url), c);
    if (out === "silence") throw Object.assign(new Error("late"), { name: "TimeoutError" });
    const [status, json] = Array.isArray(out) ? out as [number, unknown] : [200, out];
    return new Response(JSON.stringify(json), { status });
  });
}
const load = async () => ({ bytes: new Uint8Array([1]), mime: "image/png" }), still = async () => undefined, host = async () => "https://www.trypopulr.in/api/social/picture/x";
const ig = () => new InstagramAdapter(() => NOW, load, still, host), th = () => new ThreadsAdapter(() => NOW, load, still, host), fb = () => new FacebookPagesAdapter(() => NOW, load, still, host);

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("Instagram", () => {
  it("hands over the picture, waits until it's ready, then publishes once", async () => {
    let asked = 0;
    answer((u) => u.pathname.endsWith("/media") ? { id: "box" } : u.pathname.endsWith("/box") ? { status_code: ++asked < 3 ? "IN_PROGRESS" : "FINISHED" } : u.pathname.endsWith("/media_publish") ? { id: "post" } : { permalink: "https://www.instagram.com/p/abc/" });
    const r = await ig().publish(req("instagram_business", "Nine days, by hand.", [{ ...pic, madeByAi: true }]), token);
    expect(r).toMatchObject({ ok: true, externalId: "post", permalink: "https://www.instagram.com/p/abc/" });
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(["POST /v27.0/17841405822304914/media", "GET /v27.0/box", "GET /v27.0/box", "GET /v27.0/box", "POST /v27.0/17841405822304914/media_publish", "GET /v27.0/post"]);
    expect(Object.fromEntries(calls[0].body as URLSearchParams)).toMatchObject({ image_url: await host(), caption: "Nine days, by hand.", alt_text: "Nine days, by hand.", is_ai_generated: "true" });
  });
  it("says it may be up when the last answer never came, and never tries that again", async () => {
    answer((u) => u.pathname.endsWith("/media_publish") ? "silence" : u.pathname.endsWith("/media") ? { id: "box" } : { status_code: "FINISHED" });
    const r = await ig().publish(req("instagram_business", "x", [pic]), token);
    expect(r.ok).toBe(false); expect(r.error).toMatch(/^This may already be posted/); expect(r.error).not.toContain("(retryable)");
  });
  it("publishes nothing without a picture, with a bad one, or when it is never ready", async () => {
    answer(() => ({ id: "box", status_code: "IN_PROGRESS" }));
    expect((await ig().publish(req("instagram_business"), token)).error).toContain("picture"); expect(calls).toHaveLength(0);
    expect((await ig().publish(req("instagram_business", "x", [pic]), token)).error).toContain("(retryable)");
    expect(calls.some((c) => c.url.includes("media_publish"))).toBe(false);
    answer((u) => u.pathname.endsWith("/media") ? { id: "box" } : { status_code: "ERROR" });
    expect((await ig().publish(req("instagram_business", "x", [pic]), token)).error).toContain("Try another one"); expect(calls.some((c) => c.url.includes("media_publish"))).toBe(false);
  });
  it("knows a login that has ended from an answer that didn't come", async () => {
    answer(() => [400, { error: { message: "Session has expired", code: 190 } }]); expect((await ig().validateConnection(token)).status).toBe("expired");
    answer(() => [503, {}]); expect(await ig().validateConnection(token)).toMatchObject({ ok: true });
    expect(describeError({ ok: false, status: 400, headers: null, body: { error: { message: "Bad picture", code: 9004 } } })).toBe("Bad picture");
  });
});

describe("Facebook", () => {
  it("posts words to the Page's feed, and a picture with them as a photo", async () => {
    answer((u) => u.pathname.endsWith("/feed") ? { id: "1_2" } : { id: "9", post_id: "1_3" });
    expect(await fb().publish(req("facebook_pages"), { ...token, externalId: "1" })).toMatchObject({ ok: true, permalink: "https://www.facebook.com/1_2" });
    expect(await fb().publish(req("facebook_pages", "Nine days.", [pic]), { ...token, externalId: "1" })).toMatchObject({ ok: true, permalink: "https://www.facebook.com/1_3" });
    const sent = calls[1].body as FormData; expect(new URL(calls[1].url).pathname).toBe("/v27.0/1/photos"); expect(sent.get("caption")).toBe("Nine days."); expect(sent.get("source")).toBeInstanceOf(Blob);
    expect(calls.every((c) => !c.url.includes("at_secret")), "the login isn't in an address that gets written down").toBe(true);
  });
  it("offers only the Pages they may post on, and looks the chosen one up again", async () => {
    answer(() => ({ data: [{ id: "1", name: "Latewren", access_token: "page_1", tasks: ["CREATE_CONTENT"] }, { id: "2", name: "Somebody's", access_token: "page_2", tasks: ["ANALYZE"] }] }));
    expect(await pagesFor("login")).toEqual([{ id: "1", name: "Latewren" }]);
    expect(await asPage("login", "1")).toMatchObject({ accessToken: "page_1", externalId: "1", handle: "Latewren", expiresAt: null });
    expect(await asPage("login", "2")).toBeNull();
  });
});

describe("Threads", () => {
  it("posts words alone", async () => {
    answer((u) => u.pathname.endsWith("/threads") ? { id: "box" } : u.pathname.endsWith("/box") ? { status: "FINISHED" } : u.pathname.endsWith("/threads_publish") ? { id: "post" } : { permalink: "https://www.threads.com/@latewren/post/x" });
    expect(await th().publish(req("threads"), token)).toMatchObject({ ok: true, permalink: "https://www.threads.com/@latewren/post/x" });
    expect(Object.fromEntries(calls[0].body as URLSearchParams)).toMatchObject({ media_type: "TEXT", text: "Nine days, by hand." });
  });
  it("counts an emoji the way Threads does", async () => {
    expect(threadsLength("ab")).toBe(2); expect(threadsLength("🧵")).toBe(4);
    answer(() => ({})); expect((await th().publish(req("threads", "🧵".repeat(130)), token)).error).toContain("500"); expect(calls).toHaveLength(0);
  });
});

describe("X", () => {
  it("puts the picture up first, then posts with it", async () => {
    answer((u) => u.pathname === "/2/media/upload" ? { data: { id: "m1" } } : { data: { id: "t1" } });
    expect(await new XAdapter(() => NOW, load).publish(req("x", "Nine days.", [pic]), token)).toMatchObject({ ok: true, permalink: "https://x.com/latewren/status/t1" });
    expect(JSON.parse(calls[1].body as string)).toEqual({ text: "Nine days.", media: { media_ids: ["m1"] } });
    answer((u) => u.pathname === "/2/media/upload" ? [500, {}] : { data: { id: "t1" } });
    expect((await new XAdapter(() => NOW, load).publish(req("x", "Nine days.", [pic]), token)).error).toContain("(retryable)"); expect(calls, "no post without its picture").toHaveLength(1);
  });
});

describe("connecting", () => {
  beforeEach(() => { for (const p of ["INSTAGRAM", "FACEBOOK_PAGES", "THREADS"]) { vi.stubEnv(`${p}_CLIENT_ID`, "id"); vi.stubEnv(`${p}_CLIENT_SECRET`, "shh"); } });
  it("asks for no more than posting needs", () => {
    const at = (p: SocialPlatform) => new URL(metaAuthUrl(p, { clientId: "id", uri: "https://x.test/cb", state: "s" })!);
    expect(at("instagram_business").searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish");
    expect(at("facebook_pages").searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,pages_manage_posts");
    expect(at("threads").searchParams.get("scope")).toBe("threads_basic,threads_content_publish");
    vi.stubEnv("FACEBOOK_PAGES_CONFIG_ID", "cfg"); expect(at("facebook_pages").searchParams.get("config_id")).toBe("cfg"); expect(at("facebook_pages").searchParams.has("scope")).toBe(false);
  });
  it("keeps a login that lasts sixty days, and the account's id as the text it came as", async () => {
    answer((u) => u.hostname === "api.instagram.com" ? { data: [{ access_token: "short", user_id: 17841405822304914 }] } : u.pathname === "/access_token" ? { access_token: "long", expires_in: 5_184_000 } : { user_id: "17841405822304914", username: "latewren" });
    const r = await metaExchange("instagram_business", "code#_", "https://x.test/cb", () => NOW);
    expect(r).toMatchObject({ ok: true, token: { accessToken: "long", externalId: "17841405822304914", handle: "@latewren", expiresAt: NOW + 60 * DAY } });
    expect((calls[0].body as URLSearchParams).get("code")).toBe("code");
    answer((u) => u.hostname === "api.instagram.com" ? { access_token: "short" } : [400, { error: { message: "no" } }]);
    expect(await metaExchange("instagram_business", "code", "https://x.test/cb"), "an hour's login is not a connection").toMatchObject({ ok: false });
  });
  it("is renewed by using it, long before it runs out", async () => {
    const reg = new AdapterRegistry(), a = ig(), soon = { ...token, expiresAt: NOW + 20 * DAY }; reg.register(a);
    answer((u) => u.pathname === "/refresh_access_token" ? { access_token: "newer", expires_in: 5_184_000 } : { user_id: "1" });
    vi.spyOn(a, "publish").mockResolvedValue({ ok: true, platform: "instagram_business", at: NOW });
    const out = await executeJob({ platform: "instagram_business", content: { text: "x", assetIds: [] }, assets: [] } as unknown as PublishJob, soon, { registry: reg, oauth: new OAuthService({ now: () => NOW }), now: () => NOW });
    expect(out.refreshedToken).toMatchObject({ accessToken: "newer", expiresAt: NOW + 60 * DAY });
  });
  it("is offered only to the owner and named testers until Meta has approved it", () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@x.test"); vi.stubEnv("META_TESTERS", "Reviewer@x.test"); vi.stubEnv("META_APPROVED", "");
    expect(openTo("threads")).toBe(false); expect(openTo("threads", "someone@x.test")).toBe(false);
    expect(openTo("threads", "owner@x.test")).toBe(true); expect(openTo("threads", "reviewer@x.test")).toBe(true);
    vi.stubEnv("META_APPROVED", "threads"); expect(openTo("threads", "someone@x.test")).toBe(true); expect(openTo("instagram_business", "someone@x.test")).toBe(false);
    vi.stubEnv("THREADS_CLIENT_SECRET", ""); expect(openTo("threads", "owner@x.test"), "no keys, no button").toBe(false);
  });
});

describe("a picture they can come and fetch", () => {
  const key = assetKey("user:1", "post-picture", "jpg");
  it("opens one picture for one hour, and can't be turned into another", async () => {
    const t = pictureToken(key, NOW); expect(readPictureToken(t, NOW)).toBe(key); expect(readPictureToken(t, NOW + 3_600_001)).toBeNull();
    const other = pictureToken(assetKey("user:2", "post-picture", "jpg"), NOW); expect(readPictureToken(`${other.split(".")[0]}.${t.split(".")[1]}`, NOW)).toBeNull();
    for (const bad of ["", "x", "a.b", `${t}.x`]) expect(readPictureToken(bad, NOW)).toBeNull();
  });
  it("is a JPEG Instagram takes, whatever shape it came in", async () => {
    const png = async (width: number, height: number) => new Uint8Array(await sharp({ create: { width, height, channels: 4, background: { r: 20, g: 90, b: 60, alpha: 1 } } }).png().toBuffer());
    for (const [w, h] of [[1080, 1080], [400, 1600], [2400, 600]]) { const m = measure(await asJpeg(await png(w, h), { shape: true }))!; expect(m.mime).toBe("image/jpeg"); expect(m.width).toBeLessThanOrEqual(1440); expect(m.width / m.height).toBeGreaterThanOrEqual(0.799); expect(m.width / m.height).toBeLessThanOrEqual(1.911); }
    setStorage(new InMemoryStorage());
    const link = await publicPicture("user:1", await png(600, 600)); expect(link).toMatch(/^https?:\/\/[^/]+\/api\/social\/picture\//);
    const get = (t: string) => servePicture(new NextRequest("http://x/"), { params: Promise.resolve({ token: t }) });
    const r = await get(link.split("/").pop()!); expect(r.status).toBe(200); expect(measure(new Uint8Array(await r.arrayBuffer()))?.mime).toBe("image/jpeg");
    expect((await get("nope.nope")).status).toBe(404);
  });
});
