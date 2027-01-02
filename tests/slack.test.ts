import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { fromSlack, manifest, SCOPES, whisper } from "@/lib/slack/app";
import { parts, pieceBlocks, type Can } from "@/lib/slack/blocks";
import { InMemorySlackRepo, NeonSlackRepo, type Link, type SlackPiece, type SlackRepo } from "@/lib/slack/store";
import type { Ask, ChatEvent, Want } from "@/lib/chat/types";

// Populr in Slack. What matters: only Slack can talk to it, only the person who asked can send,
// and one press is one post.

const st = vi.hoisted(() => ({
  repo: null as unknown, session: { userId: "u1", email: "a@b.test" } as { userId: string; email: string } | null, after: [] as Promise<unknown>[], calls: [] as { method: string; body: Record<string, string> }[],
  asks: [] as unknown[], events: [] as unknown[], want: {} as unknown, refused: null as unknown, given: 0, allowed: true, accounts: [] as { id: string; platform: string; handle: string }[], published: [] as unknown[], scheduled: [] as unknown[], job: null as unknown, n: 0,
}));
vi.mock("next/server", async (load) => ({ ...(await load<typeof import("next/server")>()), after: (w: () => Promise<unknown>) => { st.after.push(Promise.resolve().then(w)); } }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/slack/store", async (load) => ({ ...(await load<typeof import("@/lib/slack/store")>()), slackRepo: () => st.repo }));
vi.mock("@/lib/chat/want", async (load) => ({ ...(await load<typeof import("@/lib/chat/want")>()), wantOf: async (a: unknown) => { st.asks.push(a); return st.want; } }));
vi.mock("@/lib/chat/run", async (load) => ({ ...(await load<typeof import("@/lib/chat/run")>()), runChat: async (_a: unknown, _w: unknown, say: (e: unknown) => void) => { for (const e of st.events) say(e); return st.events.length > 0; } }));
vi.mock("@/lib/billing/meter", async (load) => ({ ...(await load<typeof import("@/lib/billing/meter")>()), checkAccount: async () => st.refused, refund: async () => { st.given++; } }));
vi.mock("@/lib/billing/gate", async (load) => ({ ...(await load<typeof import("@/lib/billing/gate")>()), accessForUser: async () => ({ allowed: st.allowed, reason: st.allowed ? "trial" : "trial_ended", until: null }) }));
vi.mock("@/lib/live/accounts", () => ({ canPost: async () => st.accounts, openApps: () => ["linkedin", "x"] }));
vi.mock("@/lib/social/shared", () => ({ socialEngine: () => ({ publishNow: async (r: unknown) => { st.published.push(r); if (st.job instanceof Error) throw st.job; return st.job; }, schedule: async (...a: unknown[]) => { st.scheduled.push(a); return { state: "scheduled" }; }, listJobs: async () => [] }) }));
vi.mock("@/lib/assistant/start", () => ({ standAside: async () => 0 }));

const events = await import("@/app/api/slack/events/route"), interact = await import("@/app/api/slack/interact/route"), install = await import("@/app/api/slack/install/route"), callback = await import("@/app/api/slack/callback/route"), status = await import("@/app/api/slack/route");

const LINK: Link = { team: "T1", teamName: "Latewren", who: "U1", ws: "user:u1", userId: "u1", token: "slack-token-for-tests", bot: "B1", tz: "Asia/Kolkata", url: "https://latewren.test", since: 1 };
const PIECE: SlackPiece = { id: "p1", ws: "user:u1", team: "T1", who: "U1", channel: "D1", thread: "", ts: "10.1", app: "linkedin", title: "Late invoices", text: "Latewren reminds your clients.\n\n<b> & so on", quote: null, picture: null, shown: "", state: "ready", at: null, tries: 0, made: 5 };
const WANT: Want = { does: "write", apps: ["linkedin"], topic: "", facts: "", send: false, at: null, show: "", line: "", search: "" };
const repo = () => st.repo as InMemorySlackRepo;
const sign = (raw: string, at = Date.now(), key = "signing") => { const ts = String(Math.floor(at / 1000)); return { "x-slack-request-timestamp": ts, "x-slack-signature": `v0=${createHmac("sha256", key).update(`v0:${ts}:${raw}`).digest("hex")}` }; };
const send = async (route: { POST: (r: NextRequest) => Promise<Response> }, raw: string, headers: Record<string, string> = sign(raw)) => { const r = await route.POST(new NextRequest("https://x.test/api/slack/events", { method: "POST", headers, body: raw })); await Promise.all(st.after.splice(0)); return r; };
const wrote = (event: Record<string, unknown>, id = `E${st.n++}`) => send(events, JSON.stringify({ type: "event_callback", team_id: "T1", event_id: id, event: { type: "message", channel_type: "im", user: "U1", channel: "D1", ts: "20.1", ...event } }));
const pressed = (action: string, value = "p1", who = "U1", team = "T1") => send(interact, new URLSearchParams({ payload: JSON.stringify({ type: "block_actions", team: { id: team }, user: { id: who }, response_url: "https://hooks.slack.com/actions/1", actions: [{ action_id: action, value }] }) }).toString());
const told = (method: string) => st.calls.filter((c) => c.method === method).map((c) => c.body);
const all = () => JSON.stringify(st.calls);

beforeEach(() => {
  for (const [k, v] of [["SLACK_CLIENT_ID", "cid"], ["SLACK_CLIENT_SECRET", "csecret"], ["SLACK_SIGNING_SECRET", "signing"]]) vi.stubEnv(k, v);
  Object.assign(st, { repo: new InMemorySlackRepo(), session: { userId: "u1", email: "a@b.test" }, after: [], calls: [], asks: [], events: [], want: WANT, refused: null, given: 0, allowed: true, accounts: [{ id: "acc1", platform: "linkedin", handle: "Asha" }], published: [], scheduled: [], job: { state: "published", result: { permalink: "https://linkedin.test/1" } } });
  repo().links = [{ ...LINK, userId: `u${st.n++}` }];
  vi.stubGlobal("fetch", vi.fn(async (u: string, o: RequestInit) => {
    const method = String(u).replace("https://slack.com/api/", ""), raw = String(o.body);
    st.calls.push({ method, body: raw.startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw)) });
    const d = method === "oauth.v2.access" ? { ok: true, access_token: "slack-token-from-slack", bot_user_id: "B1", team: { id: "T9", name: "Paper Kite" }, authed_user: { id: "U9" } } : method === "conversations.open" ? { ok: true, channel: { id: "D9" } } : method === "conversations.history" ? { ok: true, messages: [{ text: "We now make kites", user: "U1" }, { text: "Hello", bot_id: "B" }] } : { ok: true, ts: `30.${st.calls.length}` };
    return new Response(JSON.stringify(d));
  }));
});

describe("only Slack gets in", () => {
  it("needs Slack's own signature, made just now, over these exact words", async () => {
    const now = 1_800_000_000_000, raw = `{"a":1}`, h = (x: Record<string, string>) => new Headers(x);
    expect(fromSlack(raw, h(sign(raw, now)), "signing", now)).toBe(true);
    expect(fromSlack(`{"a":2}`, h(sign(raw, now)), "signing", now)).toBe(false);
    expect(fromSlack(raw, h(sign(raw, now, "other")), "signing", now)).toBe(false);
    expect(fromSlack(raw, h(sign(raw, now - 301_000)), "signing", now)).toBe(false);
    expect(fromSlack(raw, h({}), "signing", now)).toBe(false);
  });
  it("turns away what isn't signed, and is shut until it is set up", async () => {
    for (const r of [events, interact]) expect((await send(r, "{}", { "x-slack-signature": "v0=00", "x-slack-request-timestamp": "1" })).status).toBe(401);
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    for (const r of [events, interact]) expect((await send(r, "{}")).status).toBe(503);
    expect(await (await status.GET()).json()).toMatchObject({ on: false });
    expect(st.calls).toEqual([]);
  });
  it("answers the one question Slack asks when the address is set", async () => {
    expect(await (await send(events, JSON.stringify({ type: "url_verification", challenge: "abc" }))).json()).toEqual({ challenge: "abc" });
    // With keys in, only Slack may ask. Before that, there is nothing to check it with, and nothing else is answered.
    const ask = (challenge: string, type = "url_verification") => JSON.stringify({ token: "t", challenge, type }), bare = { "content-type": "application/json" };
    expect((await send(events, ask("abc"), bare)).status).toBe(401);
    vi.stubEnv("SLACK_SIGNING_SECRET", "");
    expect(await (await send(events, ask("3eZbrw1aB"), bare)).json()).toEqual({ challenge: "3eZbrw1aB" });
    for (const raw of [ask("<script>"), ask("abc", "event_callback")]) expect((await send(events, raw, bare)).status).toBe(503);
  });
  it("asks Slack for exactly what the app is set up with, and can't read channels", () => {
    expect(manifest("https://x.test").oauth_config.scopes.bot).toEqual([...SCOPES]);
    expect(SCOPES.join()).not.toMatch(/channels:|groups:|users:|files:|admin/);
  });
  it("only ever whispers to Slack", async () => {
    await whisper("https://evil.test/hooks.slack.com/", "hi"); expect(st.calls).toEqual([]);
  });
});

describe("asking for something", () => {
  const made = (app = "linkedin"): ChatEvent[] => [
    { t: "say", text: "On it." }, { t: "start", apps: [app as never] }, { t: "wall", e: { t: "pick", app: app as never, title: "Late <invoices>", why: "", quote: "", url: "", spots: [] } },
    { t: "wall", e: { t: "draft", app: app as never, text: "Lat" } }, { t: "wall", e: { t: "draft", app: app as never, text: "Late" } },
    { t: "wall", e: { t: "done", app: app as never, made: { title: "Late invoices", work: { text: "Latewren reminds your clients & more.", confirm: [] } } } },
  ];
  it("shows the work as it happens and ends with the post and its buttons", async () => {
    st.events = made();
    expect((await wrote({ text: "Write a LinkedIn post &amp; make it good <https://latewren.test/pricing|latewren.test/pricing>" })).status).toBe(200);
    expect(st.asks[0]).toMatchObject({ message: "Write a LinkedIn post & make it good latewren.test/pricing", url: "https://latewren.test", tz: "Asia/Kolkata", connected: ["linkedin"], turns: [{ who: "populr", text: "Hello" }, { who: "you", text: "We now make kites" }] } satisfies Partial<Ask>);
    expect(told("chat.postMessage").map((b) => b.text)).toEqual(["On it.", "LinkedIn agent: is reading your website"]);
    const updates = told("chat.update");
    // The same news twice is said once.
    expect(updates).toHaveLength(3); expect(updates[0].blocks).toContain("Late &lt;invoices&gt;");
    expect(updates[2].blocks).toContain("Latewren reminds your clients & more."); expect(updates[2].blocks).toContain("Post it now"); expect(updates[2].blocks).toContain("tomorrow at 9:00 AM");
    expect(repo().pieces).toMatchObject([{ ws: "user:u1", app: "linkedin", state: "ready", text: "Latewren reminds your clients & more." }]);
    expect(st.published).toEqual([]);
  });
  it("does it once, however often Slack sends it", async () => {
    st.events = made();
    await wrote({ text: "hello there" }, "same"); await wrote({ text: "hello there" }, "same");
    expect(st.asks).toHaveLength(1);
  });
  it("doesn't answer itself, edits, or other channels", async () => {
    await wrote({ text: "x", bot_id: "B1" }); await wrote({ text: "x", subtype: "message_changed" }); await wrote({ text: "x", channel_type: "channel" });
    expect(st.asks).toEqual([]); expect(st.calls).toEqual([]);
  });
  it("answers in a thread when it's called in a channel", async () => {
    st.events = [{ t: "say", text: "Hi" }];
    await wrote({ type: "app_mention", channel_type: undefined, channel: "C5", text: "<@B1> what should I post" });
    expect(st.asks[0]).toMatchObject({ message: "what should I post", turns: [] });
    expect(told("chat.postMessage")[0]).toMatchObject({ channel: "C5", thread_ts: "20.1" });
  });
  it("tells somebody it doesn't know to connect their own account, and does nothing for them", async () => {
    await wrote({ user: "U2", text: "Write a post" });
    expect(st.asks).toEqual([]); expect(all()).toContain("Connect your own Populr account");
  });
  it("takes a website on its own as which business this is", async () => {
    await wrote({ text: "<http://paperkite.test|paperkite.test>" });
    expect(repo().links[0].url).toContain("paperkite.test"); expect(st.asks).toEqual([]);
    await wrote({ text: "<http://127.0.0.1|127.0.0.1>" });
    expect(repo().links[0].url).toContain("paperkite.test");
  });
  it("says so when the plan is used up, and gives back what came to nothing", async () => {
    st.refused = { status: 402, error: "free_limit", hint: "You've used this month's." }; st.events = made();
    await wrote({ text: "Write a post" });
    expect(all()).toContain("used this month"); expect(repo().pieces).toEqual([]);
    st.refused = null; st.events = [];
    await wrote({ text: "Write a post" });
    expect(st.given).toBe(1);
  });
  it("puts the newer one in place of the one it was made from", async () => {
    await repo().add(PIECE); st.want = { ...WANT, does: "change" };
    st.events = [{ t: "start", apps: ["linkedin"], change: true }, { t: "wall", e: { t: "done", app: "linkedin", made: { title: "Late invoices", work: { text: "Shorter.", confirm: [] } } } }];
    await wrote({ text: "make it shorter" });
    expect(st.asks[0]).toMatchObject({ focus: { app: "linkedin", text: PIECE.text } });
    expect(repo().pieces.map((p) => [p.text, p.state])).toEqual([[PIECE.text, "off"], ["Shorter.", "ready"]]);
  });
  it("forgets a workspace that takes the app out", async () => {
    await repo().add(PIECE);
    await wrote({ type: "app_uninstalled", channel_type: undefined, user: undefined });
    expect(repo().links).toEqual([]); expect(repo().pieces).toEqual([]);
  });
});

describe("pressing a button", () => {
  beforeEach(() => repo().add(PIECE));
  it("posts the words on the screen, once, however fast it's pressed", async () => {
    await Promise.all([pressed("post"), pressed("post")]); await pressed("post");
    expect(st.published).toEqual([expect.objectContaining({ tenant: "user:u1", accountId: "acc1", platform: "linkedin", content: { text: PIECE.text, assetIds: [] }, idempotencyKey: "slack:p1:0" })]);
    expect(repo().pieces[0].state).toBe("sent"); expect(told("chat.update").at(-1)!.blocks).toContain("It's on LinkedIn"); expect(told("chat.update").at(-1)!.blocks).not.toContain("Post it now");
  });
  it("is only for the person who asked", async () => {
    repo().links.push({ ...LINK, who: "U2", ws: "user:u2", userId: "u2" });
    // Somebody else on the same Populr account, too: it was asked for by one person.
    repo().links.push({ ...LINK, who: "U4" }); await pressed("post", "p1", "U4");
    await pressed("post", "p1", "U2"); await pressed("post", "p1", "U3"); await pressed("post", "p1", "U1", "T2"); await pressed("post", "nope");
    expect(st.published).toEqual([]); expect(repo().pieces[0].state).toBe("ready");
    expect(all()).toContain("Only the person who asked");
  });
  it("sets it for tomorrow at nine on their clock", async () => {
    await pressed("set");
    const [[req, at, tz]] = st.scheduled as [Record<string, unknown>, number, string][];
    expect(req).toMatchObject({ tenant: "user:u1", content: { text: PIECE.text } }); expect(tz).toBe("Asia/Kolkata");
    expect(new Date(at).toLocaleTimeString("en-GB", { timeZone: tz })).toBe("09:00:00"); expect(at).toBeGreaterThan(Date.now());
    expect(repo().pieces[0]).toMatchObject({ state: "set", at }); expect(st.published).toEqual([]);
  });
  it("gives the button back when nothing went, as a new try", async () => {
    st.job = { state: "failed", error: "LinkedIn said no" };
    await pressed("post");
    expect(repo().pieces[0]).toMatchObject({ state: "ready", tries: 1 }); expect(told("chat.update").at(-1)!.blocks).toContain("LinkedIn said no");
  });
  it("keeps it the same try when nobody knows whether it went", async () => {
    st.job = new Error("timeout");
    await pressed("post");
    expect(repo().pieces[0]).toMatchObject({ state: "ready", tries: 0 }); expect(told("chat.update").at(-1)!.blocks).toContain("before you press it again");
  });
  it("needs a plan, a connected account, and for Instagram a picture", async () => {
    st.allowed = false; await pressed("post"); st.allowed = true;
    st.accounts = []; await pressed("post");
    st.accounts = [{ id: "a", platform: "instagram", handle: "x" }]; repo().pieces[0].app = "instagram"; await pressed("post");
    expect(st.published).toEqual([]); expect(repo().pieces[0].state).toBe("ready");
    expect(all()).toMatch(/trial has ended[\s\S]*Connect LinkedIn[\s\S]*needs a picture/);
  });
});

describe("adding it", () => {
  const go = async (cookie: string, q: string) => { const r = await callback.GET(new NextRequest(`https://x.test/api/slack/callback?${q}`, { headers: { cookie } })); await Promise.all(st.after.splice(0)); return r; };
  const leave = async () => { const r = await install.GET(new NextRequest("https://x.test/api/slack/install?tz=Asia/Kolkata")), to = new URL(r.headers.get("location")!); return { to, cookie: r.headers.get("set-cookie")!.split(";")[0], state: to.searchParams.get("state")! }; };
  it("ties the person in Slack to the account signed in here, and says hello", async () => {
    const { to, cookie, state } = await leave();
    expect(to.origin + to.pathname).toBe("https://slack.com/oauth/v2/authorize"); expect(to.searchParams.get("scope")).toBe(SCOPES.join(",")); expect(to.searchParams.get("redirect_uri")).toBe("https://x.test/api/slack/callback");
    const r = await go(cookie, `code=c&state=${state}`);
    expect(r.headers.get("location")).toContain("connect=ok&platform=slack&handle=Paper+Kite");
    expect(await repo().link("T9", "U9")).toMatchObject({ ws: "user:u1", userId: "u1", tz: "Asia/Kolkata", token: "slack-token-from-slack" });
    expect(told("chat.postMessage")[0].channel).toBe("D9");
    const seen = await status.GET(); expect(JSON.stringify(await seen.json())).not.toContain("slack-token");
  });
  it("won't finish what another browser started, or for nobody", async () => {
    const { cookie, state } = await leave();
    for (const [c, q] of [[cookie, "code=c&state=wrong"], ["", `code=c&state=${state}`], [cookie, `state=${state}`], [cookie, `error=access_denied&state=${state}`]]) expect((await go(c, q)).headers.get("location"), q).toContain("connect=error");
    st.session = null;
    expect((await go(cookie, `code=c&state=${state}`)).headers.get("location")).toContain("connect=error");
    expect(await repo().link("T9", "U9")).toBeNull();
    expect((await status.DELETE()).status).toBe(401);
  });
});

describe("how it looks", () => {
  const can: Can = { connected: true, open: true, settings: "https://x.test/s", later: { at: 1, said: "tomorrow at 9:00 AM" } };
  const labels = (p: Partial<SlackPiece>, c: Partial<Can> = {}) => pieceBlocks({ ...PIECE, ...p }, { ...can, ...c }).filter((b) => b.type === "actions").flatMap((b) => (b.elements as { text: { text: string } }[]).map((e) => e.text.text));
  it("offers only what can be done", () => {
    expect(labels({})).toEqual(["Post it now", "Post it tomorrow at 9:00 AM", "Add a picture"]);
    expect(labels({ at: 5 })[0]).toBe("Post it tomorrow at 9:00 AM");
    expect(labels({}, { connected: false })).toEqual(["Connect LinkedIn to post it", "Add a picture"]);
    expect(labels({ app: "instagram" }, { connected: false, open: false })).toEqual(["Add a picture"]);
    expect(labels({ app: "reddit" })).toEqual([]); expect(labels({ state: "sent" })).toEqual([]);
  });
  it("keeps every character of a long post, in parts Slack takes", () => {
    const long = Array.from({ length: 90 }, (_, i) => `Paragraph ${i} ${"word ".repeat(14)}`.trim()).join("\n\n"), cut = parts(long);
    expect(cut.length).toBeGreaterThan(1); expect(Math.max(...cut.map((c) => c.length))).toBeLessThanOrEqual(2_900);
    expect(cut.join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
  });
});

const pgRepo = () => { const pg = new PGlite(); return { repo: new NeonSlackRepo((async (s: TemplateStringsArray, ...v: unknown[]) => (await pg.query(s.reduce((q, p, i) => q + (i ? `$${i}` : "") + p, ""), v)).rows) as never) as SlackRepo, raw: async () => JSON.stringify((await pg.query("SELECT * FROM slack_links")).rows) }; };
for (const [name, make] of [["in memory", () => ({ repo: new InMemorySlackRepo() as SlackRepo, raw: async () => "" })], ["on a real Postgres", pgRepo]] as const) {
  it(`keeps who is who and what was written, ${name}`, async () => {
    const { repo: r, raw } = make();
    await r.save(LINK); await r.save({ ...LINK, who: "U2", ws: "user:u2" }); await r.save({ ...LINK, teamName: "Renamed" });
    expect(await r.link("T1", "U1")).toEqual({ ...LINK, teamName: "Renamed" }); expect(await r.link("T2", "U1")).toBeNull(); expect(await r.linkOf("user:u2")).toMatchObject({ who: "U2" });
    expect(await raw()).not.toContain(LINK.token);
    expect([await r.firstSeen("e", 1), await r.firstSeen("e", 2), await r.firstSeen("f", 3)]).toEqual([true, false, true]);
    const pic = { id: "a", kind: "image" as const, uri: "k", mime: "image/png" };
    await r.add(PIECE); await r.add({ ...PIECE, id: "p2", made: 9, thread: "1.1", quote: { text: "q", url: "u" }, picture: pic });
    expect(await r.piece("p1")).toEqual(PIECE); expect(await r.piece("p2")).toMatchObject({ quote: { text: "q", url: "u" }, picture: pic });
    expect((await r.last("T1", "U1", "D1", ""))?.id).toBe("p2"); expect((await r.last("T1", "U1", "D1", "1.1"))?.id).toBe("p2"); expect(await r.last("T1", "U2", "D1", "")).toBeNull();
    expect((await Promise.all([r.change("p1", ["ready"], { state: "going" }), r.change("p1", ["ready"], { state: "going" })])).filter(Boolean)).toHaveLength(1);
    await r.change("p2", ["ready"], { state: "off" }); expect((await r.last("T1", "U1", "D1", ""))?.id).toBe("p1");
    await r.drop("user:u1"); expect(await r.link("T1", "U1")).toBeNull(); expect(await r.piece("p1")).toBeNull(); expect(await r.link("T1", "U2")).not.toBeNull();
    await r.dropTeam("T1"); expect(await r.anyLink("T1")).toBeNull();
  });
}
