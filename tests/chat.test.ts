import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import type { Ask, ChatEvent, Want } from "@/lib/chat/types";

// The chat: what it hears, what it does about it, and what it never does without a press.

const st = vi.hoisted(() => ({ session: null as { userId: string; email: string } | null, llm: [] as (string | null)[], prompts: [] as string[], wall: [] as unknown[], walls: [] as { url: string; opts: Record<string, unknown> }[], done: 1, denied: null as unknown, gates: [] as unknown[], given: 0, keys: [] as unknown[], cut: [] as { said: string; why: string }[] }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/services/llm", async (load) => ({ ...(await load<typeof import("@/lib/services/llm")>()), generateText: async (o: { prompt: string }) => { st.prompts.push(o.prompt); const text = st.llm.shift(); return text == null ? { ok: false } : { ok: true, text }; } }));
vi.mock("@/lib/live/wall", () => ({ runWall: async (url: string, say: (e: unknown) => void, opts: Record<string, unknown>) => { st.walls.push({ url, opts }); for (const e of st.wall) say(e); return st.done; } }));
vi.mock("@/lib/work/site", async (load) => ({ ...(await load<typeof import("@/lib/work/site")>()), readSite: async (url: string) => ({ url, domain: "latewren.test", pages: [{ url, title: "Latewren", text: "Latewren reminds your clients about late invoices. It costs $12 a month.", html: "" }] }) }));
vi.mock("@/lib/work/facts", async (load) => ({ ...(await load<typeof import("@/lib/work/facts")>()), checkFacts: async () => ({ cut: st.cut }) }));
vi.mock("@/lib/billing/meter", async (load) => ({ ...(await load<typeof import("@/lib/billing/meter")>()), aiGate: async (_r: unknown, o: unknown) => { st.gates.push(o); return st.denied; }, giveBack: async () => { st.given++; } }));
vi.mock("@/lib/live/accounts", () => ({ canPost: async (t: string) => { st.keys.push(t); return [{ id: "a", platform: "linkedin", handle: "Asha" }]; }, openApps: () => ["linkedin", "x"] }));

const { appsIn, guess, newsIn, plainly, readWant, wantOf } = await import("@/lib/chat/want");
const { sayWhen, whenIn } = await import("@/lib/chat/when");
const { costOf, runChat, told } = await import("@/lib/chat/run");
const route = await import("@/app/api/chat/route");

/** Saturday 2 January 2027, 11:30 in the morning in India. */
const NOW = Date.UTC(2027, 0, 2, 6, 0), IN = "Asia/Kolkata";
const ask = (message: string, more: Partial<Ask> = {}): Ask => ({ message, url: "https://latewren.test/", brand: "Latewren", tz: IN, now: NOW, connected: ["linkedin"], open: ["linkedin", "x"], ...more });
const FOCUS = { app: "linkedin" as const, title: "Late invoices", text: "Latewren reminds your clients about late invoices." };
const want = (w: Partial<Want>): Want => ({ does: "answer", apps: [], topic: "", facts: "", send: false, at: null, show: "", line: "", search: "", ...w });
const at = (said: string, tz = IN) => { const t = whenIn(said, NOW, tz); return t === null ? null : new Date(t).toLocaleString("en-GB", { timeZone: tz, dateStyle: "short", timeStyle: "short" }); };
const run = async (a: Ask, w: Want) => { const out: ChatEvent[] = []; const ok = await runChat(a, w, (e) => out.push(e), { signal: new AbortController().signal }); return { ok, out, cards: out.flatMap((e) => (e.t === "card" ? [e.card] : [])), said: out.flatMap((e) => (e.t === "say" ? [e.text] : [])).join(" ") }; };
beforeEach(() => Object.assign(st, { session: null, llm: [], prompts: [], wall: [], walls: [], done: 1, denied: null, gates: [], given: 0, keys: [], cut: [] }));

describe("when they want it", () => {
  it("reads the day and the hour on their clock", () => {
    for (const [said, is] of [
      ["post it tomorrow at 9", "03/01/2027, 09:00"], ["tomorrow", "03/01/2027, 09:00"], ["post it at 4", "02/01/2027, 16:00"], ["schedule it for monday 10:30", "04/01/2027, 10:30"], ["saturday at 6pm", "09/01/2027, 18:00"],
      ["on 15 january at 8 am", "15/01/2027, 08:00"], ["tonight", "02/01/2027, 20:00"], ["day after tomorrow evening", "04/01/2027, 18:00"], ["in 2 hours", "02/01/2027, 13:30"], ["post it at 9", "03/01/2027, 09:00"],
    ] as const) expect(at(said), said).toBe(is);
    expect(at("tomorrow at 9", "America/New_York")).toBe("03/01/2027, 09:00");
  });
  it("doesn't make up a time nobody gave", () => {
    for (const said of ["make it shorter", "write about our 9 plans", "we cut costs by 30%", "post it now", "every monday we ship", "post today"]) expect(at(said), said).toBeNull();
  });
  it("says it back the way people do", () => {
    expect(sayWhen(whenIn("tomorrow at 9", NOW, IN)!, NOW, IN)).toBe("tomorrow at 9:00 AM");
    expect(sayWhen(whenIn("15 january at 8am", NOW, IN)!, NOW, IN)).toMatch(/^on Friday,? 15 January at 8:00 AM$/);
  });
});

describe("what they asked for", () => {
  it("knows a place from something they only mention", () => {
    for (const [said, apps] of [
      ["Write a LinkedIn post saying we now make cold emails too, and post it tomorrow at 9", ["linkedin"]], ["Write a LinkedIn post about our price, and put it on X too", ["linkedin", "x"]], ["write a cold email to dentists", ["email"]],
      ["Announce our Diwali sale on Instagram and Facebook", ["instagram", "facebook"]], ["make a blog post about instagram ads", ["blog"]], ["what should I do next", []],
    ] as const) expect(appsIn(said), said).toEqual(apps);
  });
  it("keeps their news word for word, without the instructions around it", () => {
    expect(newsIn("Write a LinkedIn post saying we now make cold emails too, and post it tomorrow at 9")).toBe("we now make cold emails too");
    expect(newsIn("tell people we ship to Goa now. post it on threads")).toBe("we ship to Goa now");
    expect(newsIn("write a post")).toBe("");
  });
  it("answers the clear ones without asking the AI", async () => {
    expect(plainly(ask("post it", { focus: FOCUS }))).toMatchObject({ does: "send", apps: ["linkedin"], at: null });
    expect(plainly(ask("looks good, schedule it for tomorrow at 9", { focus: FOCUS }))).toMatchObject({ does: "send", at: whenIn("tomorrow at 9", NOW, IN) });
    expect(plainly(ask("post it"))).toBeNull();
    expect(plainly(ask("connect instagram"))).toMatchObject({ does: "connect", apps: ["instagram"] });
    expect(plainly(ask("connect slack"))).toMatchObject({ does: "connect", topic: "slack", apps: [] });
    expect(plainly(ask("what's scheduled?"))).toMatchObject({ does: "posts" });
    await wantOf(ask("what's scheduled?")); expect(st.prompts).toEqual([]);
  });
  it("takes nothing from the AI that they didn't type", () => {
    const a = ask("write a post about our new price");
    expect(readWant({ does: "write", apps: [], facts: "We are the number one tool", line: "Number one" }, a)).toMatchObject({ facts: "", line: "", send: false });
    expect(readWant({ does: "write", apps: ["reddit"], facts: "our new price" }, a)).toMatchObject({ facts: "our new price" });
    expect(readWant({ does: "send" }, a)).toBeNull(); expect(readWant({ does: "explode" }, a)).toBeNull(); expect(readWant(null, a)).toBeNull();
  });
  it("still works when the AI can't be reached", async () => {
    st.llm = [null];
    expect(await wantOf(ask("write a linkedin post about our price"))).toMatchObject({ does: "write", apps: ["linkedin"] });
    expect(guess(ask("make it shorter", { focus: FOCUS }))).toMatchObject({ does: "change", apps: ["linkedin"] });
    expect(guess(ask("find dentists and customers in Pune"))).toMatchObject({ does: "find" });
    expect(guess(ask("draw a picture of a wren"))).toMatchObject({ does: "picture" });
    expect(guess(ask("why is nobody buying"))).toMatchObject({ does: "answer" });
  });
});

describe("doing it", () => {
  it("asks for the business before it does anything", async () => {
    const r = await run(ask("write a post", { url: undefined }), want({ does: "write" }));
    expect(r).toMatchObject({ ok: false, cards: [{ kind: "site" }] }); expect(st.walls).toEqual([]);
  });
  it("sends the news to the writer as something the owner said", async () => {
    await run(ask("Write a LinkedIn post saying we now ship to Goa"), want({ does: "write", apps: ["linkedin"], topic: "Goa", facts: "we now ship to Goa" }));
    expect(st.walls[0]).toMatchObject({ url: "https://latewren.test/", opts: { apps: ["linkedin"], insist: true, facts: "we now ship to Goa.", brand: "Latewren" } });
  });
  it("remembers earlier news when a later message asks for a change", () => {
    const a = ask("make it shorter", { focus: FOCUS, turns: [{ who: "you", text: "Write a post saying we now ship to Goa" }, { who: "populr", text: "Write a post saying we ship to Mars" }] });
    expect(told(a, want({ does: "change" }))).toBe("we now ship to Goa.");
  });
  it("never sends anything itself: it hands over the button", async () => {
    const r = await run(ask("post it tomorrow at 9", { focus: FOCUS }), want({ does: "send", apps: ["linkedin"], send: true, at: NOW + 1e7 }));
    expect(r.cards).toEqual([{ kind: "send", app: "linkedin", at: NOW + 1e7 }]); expect(r.said).toContain("Press the button");
    expect((await run(ask("post it", { focus: { ...FOCUS, app: "x" } }), want({ does: "send", apps: ["x"], send: true }))).cards).toEqual([{ kind: "connect", apps: ["x"] }]);
    expect((await run(ask("post it", { focus: { ...FOCUS, app: "instagram" } }), want({ does: "send", apps: ["instagram"], send: true }))).cards).toEqual([]);
    expect((await run(ask("post it", { focus: { ...FOCUS, app: "reddit" } }), want({ does: "send", apps: ["reddit"], send: true }))).said).toContain("Reddit bans");
  });
  it("offers Slack only where it is switched on", async () => {
    expect((await run(ask("connect slack", { slack: true }), want({ does: "connect", topic: "slack" }))).cards).toEqual([{ kind: "link", href: "/api/slack/install", label: "Add to Slack" }]);
    expect((await run(ask("connect slack"), want({ does: "connect", topic: "slack" }))).cards).toEqual([]);
  });
  it("changes the piece, and takes out a line nobody can back up", async () => {
    st.llm = ["Latewren reminds your clients about late invoices.\n\nIt has 10,000 happy customers."]; st.cut = [{ said: "It has 10,000 happy customers.", why: "Your site doesn't say it" }];
    const r = await run(ask("make it shorter", { focus: FOCUS }), want({ does: "change", apps: ["linkedin"] }));
    const done = r.out.find((e) => e.t === "wall" && e.e.t === "done") as { e: { made: { work: { text: string; cut: unknown[] } } } };
    expect(done.e.made.work.text).toBe("Latewren reminds your clients about late invoices."); expect(done.e.made.work.cut).toHaveLength(1);
    expect(st.prompts[0]).toContain("make it shorter"); expect(r.ok).toBe(true);
  });
  it("says the writer is busy, and leaves the piece as it was", async () => {
    st.llm = [null];
    const r = await run(ask("make it shorter", { focus: FOCUS }), want({ does: "change", apps: ["linkedin"] }));
    expect(r.ok).toBe(false); expect(r.out.at(-1)).toMatchObject({ t: "wall", e: { t: "fail", app: "linkedin" } });
  });
  it("answers a question from what their website says, and never names what it runs on", async () => {
    st.llm = ["**Yes.** You charge $12 a month."];
    expect((await run(ask("is my price too low?"), want({}))).said).toBe("Yes. You charge $12 a month."); expect(st.prompts[0]).toContain("$12 a month");
    const r = await run(ask("what AI model are you"), want({})); expect(st.prompts).toHaveLength(1); expect(r.said).not.toMatch(/groq|gemini|gpt|llama|sarvam/i);
  });
  it("counts more for more work, and nothing for a question about the schedule", () => {
    expect(costOf(want({ does: "write", apps: ["linkedin"] }), ask(""))).toBe(2); expect(costOf(want({ does: "write", apps: ["linkedin", "x", "instagram"] }), ask(""))).toBe(4); expect(costOf(want({ does: "posts" }), ask(""))).toBe(0);
  });
});

describe("the address the page talks to", () => {
  const post = async (body: unknown) => { const r = await route.POST(new NextRequest("https://x.test/api/chat", { method: "POST", headers: { "x-forwarded-for": `203.0.113.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) })), t = await r.text(); return { status: r.status, lines: t.split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) }; };
  it("looks up accounts only for the person signed in, whatever workspace is named", async () => {
    await post({ message: "what's scheduled?", url: "latewren.test", wsid: "user:someone-else" }); expect(st.keys).toEqual([]);
    st.session = { userId: "u1", email: "a@b.test" };
    await post({ message: "what's scheduled?", url: "latewren.test", wsid: "user:someone-else" }); expect(st.keys).toEqual(["user:u1"]);
  });
  it("counts the work before it starts, and gives back what came to nothing", async () => {
    st.llm = [`{"does":"write","apps":["linkedin"]}`]; st.done = 0;
    await post({ message: "write something for linkedin about our price", url: "latewren.test" });
    expect(st.gates).toMatchObject([{ cost: 1, sample: true }]); expect(st.given).toBe(1);
    st.llm = [`{"does":"write","apps":["linkedin"]}`]; st.walls = []; st.denied = NextResponse.json({ error: "sign_in_required" }, { status: 401 });
    expect((await post({ message: "write something for linkedin about our price", url: "latewren.test" })).status).toBe(401); expect(st.walls).toEqual([]);
  });
  it("won't read a private address, or an empty message", async () => {
    for (const url of ["http://127.0.0.1", "localhost", "169.254.169.254"]) expect((await post({ message: "write a post", url })).status, url).toBe(400);
    expect((await post({ message: "  ", url: "latewren.test" })).status).toBe(422); expect(st.walls).toEqual([]);
  });
});
