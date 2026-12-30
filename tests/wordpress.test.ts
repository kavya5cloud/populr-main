import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pieceKey, splitTitle, toBlocks } from "@/lib/wordpress/blocks";
import { endpoint, findWordPress, saveDraft, whoIs, WordPressError, type Site } from "@/lib/wordpress/client";
import { connect, connection, InMemoryWordPressRepo, login, useWordPressRepoForTests } from "@/lib/wordpress/store";

const APPROVE = { "application-passwords": { endpoints: { authorization: "https://shop.example/wp-admin/authorize-application.php" } } };
const index = (o: object = {}) => JSON.stringify({ name: "Rao&#039;s Bakery", home: "https://shop.example", namespaces: ["oembed/1.0", "wp/v2"], authentication: APPROVE, ...o });
const site: Site = { api: "https://shop.example/wp-json/", home: "https://shop.example/", name: "Rao's Bakery" };
const me = { user: "asha", password: "abcd efgh ijkl mnop qrst uvwx" };
const problem = (p: Promise<unknown>) => p.then(() => "none", (e) => (e as WordPressError).problem);

/** A small WordPress: posts, one password, and the answers the real one gives. */
function wordpress(o: { can?: boolean } = {}) {
  const posts = new Map<number, { id: number; status: string; title: string; content: string; modified_gmt: string }>();
  const calls: { url: string; method: string; auth: string }[] = [];
  let clock = 0, next = 100;
  const send = async (url: string, q: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
    const auth = q.headers?.Authorization ?? "", at = new URL(url), id = Number(at.pathname.match(/posts\/(\d+)$/)?.[1]);
    calls.push({ url, method: q.method ?? "GET", auth });
    const say = (status: number, data: unknown) => ({ status, text: JSON.stringify(data) });
    if (auth !== `Basic ${Buffer.from(`${me.user}:${me.password}`).toString("base64")}`) return say(401, { code: "incorrect_password" });
    if (at.pathname.endsWith("/users/me")) return say(200, { id: 7, name: "Asha", capabilities: { edit_posts: o.can ?? true } });
    const was = posts.get(id);
    if (id && !was) return say(404, { code: "rest_post_invalid_id" });
    if (q.method !== "POST") return say(200, was);
    const p = { ...(was ?? { id: next++ }), ...JSON.parse(q.body!), modified_gmt: `2026-12-29T00:00:${String(clock++).padStart(2, "0")}` };
    posts.set(p.id, p);
    return say(was ? 200 : 201, p);
  };
  return { posts, calls, send };
}

describe("finding WordPress", () => {
  const site = (pages: Record<string, { status?: number; text: string; url?: string }>) => async (u: string) => {
    const hit = Object.entries(pages).find(([k]) => u.startsWith(k));
    if (!hit) throw new Error("no answer");
    return { url: hit[1].url ?? u, status: hit[1].status ?? 200, text: hit[1].text };
  };

  it("takes what people type, and keeps the folder a blog lives in", async () => {
    const f = await findWordPress("shop.example/blog/wp-admin/index.php", site({ "https://shop.example/blog/wp-json/": { text: index() } }));
    expect(f.api).toBe("https://shop.example/blog/wp-json/");
    expect(f.name).toBe("Rao's Bakery");
    expect(f.approve).toBe("https://shop.example/wp-admin/authorize-application.php?app_name=Populr");
  });

  it("finds it on sites without tidy addresses", async () => {
    const f = await findWordPress("shop.example", site({ "https://shop.example/wp-json/": { status: 404, text: "<html>" }, "https://shop.example/?rest_route=/": { text: index() } }));
    expect(endpoint(f.api, "wp/v2/posts/5", { context: "edit" })).toBe("https://shop.example/?rest_route=%2Fwp%2Fv2%2Fposts%2F5&context=edit");
    expect(endpoint("https://shop.example/wp-json/", "wp/v2/posts")).toBe("https://shop.example/wp-json/wp/v2/posts");
  });

  it("says what is wrong", async () => {
    expect(await problem(findWordPress("not a site", site({})))).toBe("bad_url");
    expect(await problem(findWordPress("localhost", site({})))).toBe("bad_url");
    expect(await problem(findWordPress("shop.example", site({})))).toBe("unreachable");
    expect(await problem(findWordPress("shop.example", site({ "https://shop.example/": { text: "<html>Shopify</html>" } })))).toBe("not_wordpress");
    expect(await problem(findWordPress("shop.example", site({ "https://shop.example/wp-json/": { text: index({ authentication: [] }) } })))).toBe("no_app_passwords");
  });

  it("never sends a password over plain http, or its owner to another site to log in", async () => {
    expect(await problem(findWordPress("shop.example", site({ "https://shop.example/": { text: index(), url: "http://shop.example/wp-json/" } })))).toBe("not_wordpress");
    const elsewhere = { "application-passwords": { endpoints: { authorization: "https://evil.example/wp-admin/authorize-application.php" } } };
    expect((await findWordPress("shop.example", site({ "https://shop.example/wp-json/": { text: index({ authentication: elsewhere }) } }))).approve).toBeNull();
  });
});

describe("using the password", () => {
  it("knows a good one, a wrong one, and one that can't write", async () => {
    expect(await whoIs(site, me, wordpress().send)).toEqual({ name: "Asha" });
    expect(await problem(whoIs(site, { ...me, password: "nope" }, wordpress().send))).toBe("refused");
    expect(await problem(whoIs(site, me, wordpress({ can: false }).send))).toBe("no_rights");
  });

  it("tells a firewall from a wrong password", async () => {
    const say = (status: number, text: string) => async () => ({ status, text });
    expect(await problem(whoIs(site, me, say(403, "<html>Forbidden</html>")))).toBe("blocked");
    expect(await problem(whoIs(site, me, say(401, '{"code":"rest_not_logged_in"}')))).toBe("blocked");
    expect(await problem(whoIs(site, me, say(500, "")))).toBe("failed");
  });

  it("won't follow a redirect with it, or send it anywhere private or unencrypted", async () => {
    const { safeSend } = await import("@/lib/net/safe-fetch");
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (u: URL) => { seen.push(String(u)); return new Response(null, { status: 302, headers: { location: "https://93.184.216.35/" } }); });
    await expect(safeSend("https://93.184.216.34/", { headers: { Authorization: "Basic x" } })).rejects.toThrow("redirected");
    await expect(safeSend("http://93.184.216.34/")).rejects.toThrow("https");
    await expect(safeSend("https://127.0.0.1/")).rejects.toThrow("private");
    expect(seen).toEqual(["https://93.184.216.34/"]);
    vi.unstubAllGlobals();
  });
});

describe("saving a draft", () => {
  const draft = { title: "Late invoices", content: "<p>One</p>" };

  it("is only ever a draft, and the second time updates the first", async () => {
    const wp = wordpress();
    const one = await saveDraft(site, me, draft, null, wp.send);
    const two = await saveDraft(site, me, { ...draft, content: "<p>Two</p>" }, one, wp.send);
    expect([one.outcome, two.outcome, wp.posts.size]).toEqual(["new", "updated", 1]);
    expect(wp.posts.get(one.postId)).toMatchObject({ status: "draft", content: "<p>Two</p>" });
    expect(one.edit).toBe(`https://shop.example/wp-admin/post.php?post=${one.postId}&action=edit`);
  });

  it("leaves it alone once they have edited or published it", async () => {
    for (const change of [{ content: "Mine now", modified_gmt: "2026-12-30T09:00:00" }, { status: "publish" }, { status: "future" }]) {
      const wp = wordpress(), one = await saveDraft(site, me, draft, null, wp.send);
      wp.posts.set(one.postId, { ...wp.posts.get(one.postId)!, ...change });
      const kept = structuredClone(wp.posts.get(one.postId));
      expect((await saveDraft(site, me, { ...draft, content: "Ours" }, one, wp.send)).outcome).toBe("theirs");
      expect(wp.posts.get(one.postId)).toEqual(kept);
      expect(wp.posts.size).toBe(1);
    }
  });

  it("makes a new one when the old one is in the bin or gone", async () => {
    for (const gone of [true, false]) {
      const wp = wordpress(), one = await saveDraft(site, me, draft, null, wp.send);
      if (gone) wp.posts.delete(one.postId); else wp.posts.get(one.postId)!.status = "trash";
      const two = await saveDraft(site, me, draft, one, wp.send);
      expect(two.outcome).toBe("new");
      expect(two.postId).not.toBe(one.postId);
    }
  });
});

describe("the article as WordPress blocks", () => {
  it("makes a paragraph, a heading and a list each their own block", () => {
    const html = toBlocks("First line\nsecond line\n\n## Why now?\n- One\n- Two\n\n### Smaller\nEnd");
    expect(html).toContain("<p>First line<br>second line</p>");
    expect(html).toContain('<!-- wp:heading -->\n<h2 class="wp-block-heading">Why now?</h2>');
    expect(html).toContain('<!-- wp:heading {"level":3} -->\n<h3 class="wp-block-heading">Smaller</h3>');
    expect(html.match(/<!-- wp:list-item -->/g)).toHaveLength(2);
    const names = (re: RegExp) => [...html.matchAll(re)].map((m) => m[1]).sort();
    expect(names(/<!-- wp:([\w-]+)/g)).toEqual(names(/<!-- \/wp:([\w-]+)/g));
  });

  it("can't be made to carry markup or a block of its own", () => {
    const html = toBlocks('Hello <script>alert(1)</script>\n\n<!-- wp:html --><img src=x onerror=alert(1)><!-- /wp:html -->');
    expect(html).not.toMatch(/<script|<img|<!-- wp:html/);
  });

  it("takes the headline out of the text, so it isn't there twice", () => {
    expect(splitTitle("# How late is late?\n\nThree days.", "Write about late invoices")).toEqual({ title: "How late is late?", body: "Three days." });
    expect(splitTitle("Three days.", "Late invoices")).toEqual({ title: "Late invoices", body: "Three days." });
    expect(toBlocks("# Another title")).toContain("<h2");
  });
});

describe("keeping the password", () => {
  let repo: InMemoryWordPressRepo;
  beforeEach(() => { repo = new InMemoryWordPressRepo(); useWordPressRepoForTests(repo); });
  afterEach(() => useWordPressRepoForTests(null));

  it("is encrypted, and never in what the browser gets", async () => {
    await connect("user:a", site, me);
    expect(JSON.stringify(await repo.get("user:a"))).not.toContain("abcd");
    expect(JSON.stringify(await connection("user:a"))).not.toMatch(/abcd|sealed/);
    expect((await login("user:a"))!.login).toEqual(me);
  });

  it("doesn't open for another workspace, even if the row is copied there", async () => {
    await connect("user:a", site, me);
    expect(await login("user:b")).toBeNull();
    await repo.put({ ...(await repo.get("user:a"))!, ws: "user:b" });
    expect(await login("user:b")).toBeNull();
    expect((await connection("user:b"))!.problem).toBe("unreadable");
  });
});

describe("the routes", () => {
  let who: { userId: string } | null;
  const wp = { current: wordpress() };
  beforeEach(() => {
    vi.resetModules();
    who = { userId: "u1" }; wp.current = wordpress();
    useWordPressRepoForTests(new InMemoryWordPressRepo());
    vi.doMock("@/lib/auth", async (o) => ({ ...(await o<object>()), getSession: async () => who }));
    vi.doMock("@/lib/net/safe-fetch", async (o) => ({ ...(await o<object>()), safeFetchText: async (u: string) => ({ url: u, status: 200, text: index() }), safeSend: (u: string, q: object) => wp.current.send(u, q) }));
  });
  afterEach(() => { vi.doUnmock("@/lib/auth"); vi.doUnmock("@/lib/net/safe-fetch"); vi.doUnmock("@/lib/billing/gate"); useWordPressRepoForTests(null); });
  const req = (path: string, body: object, ip: string) => new NextRequest(`http://x/api/wordpress${path}`, { method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify(body) });

  it("find, connect, save, save again", async () => {
    const { POST, GET } = await import("@/app/api/wordpress/route");
    const draft = await import("@/app/api/wordpress/draft/route");
    const found = await (await POST(req("", { url: "shop.example" }, "203.0.113.1"))).json();
    expect(found.found.approve).toContain("authorize-application.php");
    const wrong = await POST(req("", { url: "shop.example", user: "asha", password: "wrong wrong wrong" }, "203.0.113.1"));
    expect(wrong.status).toBe(400);
    const on = await POST(req("", { url: "shop.example", ...me }, "203.0.113.1"));
    expect(await on.text()).not.toContain("abcd");
    expect((await (await GET(new NextRequest("http://x/api/wordpress"))).json()).site.name).toBe("Rao's Bakery");

    const send = (text: string) => draft.POST(req("/draft", { title: "Write about late invoices", text }, "203.0.113.1")).then((r) => r.json());
    expect((await send("# How late is late?\n\nThree days.")).outcome).toBe("new");
    expect((await send("# How late is late?\n\nFour days.")).outcome).toBe("updated");
    const [post] = [...wp.current.posts.values()];
    expect(post).toMatchObject({ title: "How late is late?", status: "draft" });
    expect(post.content).toContain("Four days.");
    expect(wp.current.posts.size).toBe(1);
  });

  it("needs an account, a connection and a plan", async () => {
    const { POST } = await import("@/app/api/wordpress/route");
    const draft = await import("@/app/api/wordpress/draft/route");
    const article = { title: "T", text: "Words" };
    expect((await draft.POST(req("/draft", article, "203.0.113.2"))).status).toBe(409);
    who = null;
    expect((await POST(req("", { url: "shop.example" }, "203.0.113.2"))).status).toBe(401);
    expect((await draft.POST(req("/draft", article, "203.0.113.2"))).status).toBe(401);
    who = { userId: "u1" };
    vi.resetModules();
    vi.doMock("@/lib/billing/gate", async (o) => ({ ...(await o<object>()), requirePlan: async () => Response.json({ hint: "Your trial has ended." }, { status: 402 }) }));
    const again = await import("@/app/api/wordpress/draft/route");
    expect((await again.POST(req("/draft", article, "203.0.113.2"))).status).toBe(402);
  });

  it("says so when the password has been taken back", async () => {
    const { POST } = await import("@/app/api/wordpress/route");
    const draft = await import("@/app/api/wordpress/draft/route");
    await POST(req("", { url: "shop.example", ...me }, "203.0.113.3"));
    wp.current.send = (async () => ({ status: 401, text: '{"code":"incorrect_password"}' })) as typeof wp.current.send;
    expect((await draft.POST(req("/draft", { title: "T", text: "Words" }, "203.0.113.3"))).status).toBe(409);
    expect((await connection("user:u1"))!.problem).toBe("refused");
  });
});

it("tells two pieces apart", () => { expect(pieceKey("a")).not.toBe(pieceKey("b")); expect(pieceKey("a")).toBe(pieceKey("a")); });
