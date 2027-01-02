import { beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";

// The window an agent is watched in. What matters: everything it shows happened, nothing private
// can be opened by its browser, and it says so when it can't work.

const generate = vi.hoisted(() => vi.fn());
const fetchText = vi.hoisted(() => vi.fn());
vi.mock("@/lib/services/llm", () => ({ generateText: generate }));
vi.mock("@/lib/net/safe-fetch", async (orig) => ({ ...(await orig<object>()), safeFetchText: fetchText }));

import { cardLine, colours, contrast } from "@/lib/live/card";
import { drawPicture, drawPrompt } from "@/lib/live/ai-picture";
import { keepPieces, onSite } from "@/lib/live/pieces";
import { runWall, type WallOpts } from "@/lib/live/wall";
import { APPS, type App, type WallEvent } from "@/lib/live/types";
import type { AgentBrowser } from "@/lib/live/browser";
import { startGuardProxy } from "@/lib/net/guard-proxy";
import type { SiteRead } from "@/lib/work/site";
import { FROM_OWNER } from "@/lib/work/types";

const LINE = "We alter every wedding dress by hand in Pune, and it takes nine days.", FIT = "A fitting takes forty minutes.", SELL = "We sell to bridal shops that have no tailor of their own.";
const HOME = `<html><head><title>Latewren | Dress alterations</title></head><body><p>${LINE}</p><p>${FIT} Bring the shoes you will wear, because the hem depends on them.</p><p>${SELL}</p></body></html>`;
const POST = "We alter every wedding dress by hand in Pune, and it takes nine days.\n\nA fitting takes forty minutes. Bring the shoes you will wear, because the hem depends on them.";
const PLAN = "# How long does it take to alter a wedding dress?\n\nNine days at Latewren in Pune, where every dress is altered by hand. The fitting takes forty minutes.\n\n## What should I bring to a fitting?\n## Who alters dresses for shops with no tailor?";
type Said = { place: string; title: string; quote: string; why: string; text: string; search?: string; card?: string };
const piece = (place: App, over: Partial<Said> = {}): Said => ({ place, title: `Why a wedding dress takes nine days, for ${place}`, quote: LINE, why: "Buyers want to know how long it takes.", text: place === "blog" ? PLAN : place === "email" ? `Subject: Dress alterations for your shop\n\nHi [first name],\n\n${POST}` : POST, ...over });
const WRITERS = APPS.filter((a) => a !== "google");
let host = 0; const site = () => `https://latewren${host++}.example.com/`;
const prompts = () => generate.mock.calls.map((c) => c[0].prompt as string), asks = () => prompts().filter((p) => p.includes('"pieces":['));
const places = (prompt: string): App[] => APPS.filter((a) => prompt.includes(`\n${a.toUpperCase()}. `));

async function watch(url: string, o: Partial<WallOpts> & { stop?: AbortController } = {}) {
  const seen: WallEvent[] = [], stop = o.stop ?? new AbortController();
  const done = await runWall(url, (e) => seen.push(e), { ...o, signal: stop.signal, open: o.open ?? ((async () => null) as typeof AgentBrowser.open) });
  const of = (app: App) => seen.filter((e) => "app" in e && e.app === app), get = <T extends WallEvent["t"]>(app: App, t: T) => of(app).find((e) => e.t === t) as Extract<WallEvent, { t: T }> | undefined;
  return { done, seen, of, get, kinds: (app: App) => of(app).map((e) => e.t) };
}
/** Answers the two big requests. Everything else (the second reading, rewrites) is down, which the measured checks must survive. */
const answers = (by: Partial<Record<App, Partial<Said> | null>> = {}, skip: { place: App; why: string }[] = []) => generate.mockImplementation(async ({ prompt }: { prompt: string }) =>
  prompt.includes('"pieces":[') ? { ok: true, text: JSON.stringify({ pieces: places(prompt).flatMap((a) => (by[a] === null || skip.some((s) => s.place === a) ? [] : [piece(a, by[a] ?? {})])), skip: skip.filter((s) => places(prompt).includes(s.place)) }) } : { ok: false });

beforeEach(() => { generate.mockReset(); fetchText.mockReset(); fetchText.mockImplementation(async (u: string) => (new URL(u).pathname === "/" ? { url: u, status: 200, text: HOME } : { url: u, status: 404, text: "" })); });

describe("the wall", () => {
  it("has every agent hand something over, from one visit and two requests for drafts", async () => {
    answers();
    const { done, seen, of, kinds } = await watch(site());
    expect(done).toBe(8);
    expect(seen.slice(0, 3).map((e) => e.t)).toEqual(["open", "words", "read"]);
    for (const a of APPS) expect(of(a).at(-1)?.t, a).toBe("done");
    expect(asks().map((p) => places(p))).toEqual([["linkedin", "x", "instagram", "facebook"], ["reddit", "email", "blog"]]);
    expect(kinds("linkedin")).toEqual(["pick", "draft", "pictures", "done"]);
    expect(kinds("x"), "X gets no picture, because Populr can't send it one").not.toContain("pictures");
  });
  it("shows the false line in the draft being crossed out, and never hands it over", async () => {
    answers({ linkedin: { text: `${POST} We have altered 4,200 dresses.` } }); const was = generate.getMockImplementation()!;
    generate.mockImplementation(async (a: { prompt: string }) => (a.prompt.includes("Your last draft was:") ? { ok: true, text: POST } : was(a)));
    const { get, kinds } = await watch(site(), { apps: ["linkedin"] });
    const order = kinds("linkedin"); expect(order.indexOf("strike")).toBeGreaterThan(order.indexOf("draft"));
    const strike = get("linkedin", "strike")!;
    expect(strike.said.join()).toContain("4,200");
    for (const s of strike.said) expect(get("linkedin", "draft")!.text, "only words that are on the screen can be crossed out").toContain(s);
    expect(get("linkedin", "done")!.made.work.text).not.toContain("4,200");
  });
  it("asks the owner about the false line when it couldn't be written again", async () => {
    answers({ linkedin: { text: `${POST} We have altered 4,200 dresses.` } });
    const { get } = await watch(site(), { apps: ["linkedin"] });
    expect(get("linkedin", "done")!.made.work.confirm.join()).toContain("4,200");
  });
  it("gives the ones with no line from the site another go, and says so if that fails too", async () => {
    answers({ x: { quote: "Rated the best tailor in all of India by everyone" } });
    const { done, get } = await watch(site());
    expect(asks().map((p) => places(p)).at(-1)).toEqual(["x"]);
    expect(get("x", "fail")).toBeTruthy(); expect(done).toBe(7);
  });
  it("keeps the other half going when one request breaks", async () => {
    answers(); const was = generate.getMockImplementation()!;
    generate.mockImplementation(async (a: { prompt: string }) => { if (places(a.prompt).includes("reddit")) throw new Error("down"); return was(a); });
    const { done, get } = await watch(site());
    expect(done).toBe(5); for (const a of ["reddit", "email", "blog"] as const) expect(get(a, "fail"), a).toBeTruthy();
  });
  it("shares one browser, points at the line in it, and always closes it", async () => {
    answers();
    const shot = { url: "", title: "Latewren", image: "data:image/jpeg;base64,AA", width: 1180, height: 3000, looks: [] }, spot = { x: 10, y: 400, w: 300, h: 20 }, close = vi.fn(async () => undefined);
    let at = 0, most = 0; const point = vi.fn(async () => { most = Math.max(most, ++at); await new Promise((ok) => setTimeout(ok, 2)); at--; return [spot]; });
    const open = vi.fn(async () => ({ look: null, visit: async (url: string) => ({ shot: { ...shot, url }, spots: [] }), point, closeUp: async () => "data:image/jpeg;base64,BB", close }) as unknown as AgentBrowser);
    const { seen, get } = await watch(site(), { open });
    expect(seen.slice(0, 3).map((e) => e.t)).toEqual(["open", "page", "read"]);
    expect(get("linkedin", "pick")).toMatchObject({ spots: [spot] });
    expect(get("linkedin", "pictures")!.pictures.map((p) => p.kind)).toContain("site");
    expect(open).toHaveBeenCalledTimes(1); expect(close).toHaveBeenCalledTimes(1); expect(most, "one hand on the page at a time").toBe(1);
  });
  it("says an app is the wrong place, and writes one anyway when asked", async () => {
    answers({}, [{ place: "linkedin", why: "Your buyers are brides, and they aren't there." }]);
    const first = await watch(site());
    expect(first.of("linkedin")).toEqual([{ t: "pass", app: "linkedin", why: "Your buyers are brides, and they aren't there." }]); expect(first.done).toBe(7);
    generate.mockClear(); answers();
    expect((await watch(site(), { apps: ["linkedin"], insist: true })).done).toBe(1);
    expect(places(asks()[0])).toEqual(["linkedin"]); expect(asks()[0]).not.toContain(`put it in "skip"`);
  });
  it("says what went wrong instead of pretending to work", async () => {
    fetchText.mockResolvedValue({ url: "x", status: 403, text: "" });
    const down = await watch(site());
    expect(down.seen.at(-1)).toMatchObject({ t: "error" }); expect(down.done).toBe(0); expect(generate).not.toHaveBeenCalled();
  });
  it("says every writer is busy when it is, and hands over nothing made up", async () => {
    generate.mockResolvedValue({ ok: false });
    const { get } = await watch(site());
    for (const a of WRITERS) expect(get(a, "fail"), a).toBeTruthy();
  });
  it("stops when they press Stop", async () => {
    const stop = new AbortController(); answers(); const was = generate.getMockImplementation()!;
    generate.mockImplementation(async (a: { prompt: string }) => { stop.abort(); return was(a); });
    const { seen, done } = await watch(site(), { stop });
    expect(done).toBe(0); expect(seen.some((e) => e.t === "draft" || e.t === "done")).toBe(false);
  });
  it("works from the owner's own words when there is no website", async () => {
    answers({ linkedin: { text: `${POST} We have altered 4,200 dresses.` }, blog: null });
    const { done, seen, get } = await watch(FROM_OWNER, { words: { name: "Latewren", about: `${LINE} ${FIT} ${SELL}` } });
    expect(fetchText, "nothing is opened").not.toHaveBeenCalled();
    expect(seen.find((e) => e.t === "read")).toMatchObject({ brand: "Latewren" });
    for (const p of asks()) { expect(p).toContain("which has no website"); expect(p).not.toContain("about:your-business"); }
    expect(get("google", "pass")).toMatchObject({ fine: true }); expect(done).toBeGreaterThanOrEqual(6);
    const post = get("linkedin", "done")!.made; expect(post.quote?.text).toBe(LINE);
    expect(JSON.stringify(post.work)).not.toMatch(/your site/i); expect(post.work.confirm.join()).toContain("4,200");
    expect(get("blog", "fail")!.message).not.toMatch(/your site/i);
  });
  it("doesn't put the same line on every picture", () => {
    const read = { url: "https://l.example/", domain: "l.example", pages: [{ url: "https://l.example/", title: "Latewren", description: "", text: `${LINE}\n${FIT}\n${SELL}` }] } as unknown as SiteRead;
    const { pieces } = keepPieces({ pieces: [piece("linkedin", { card: FIT }), piece("instagram", { card: FIT, quote: SELL }), piece("facebook", { card: LINE })] }, read, ["linkedin", "instagram", "facebook"]);
    expect(pieces.map((p) => p.card)).toEqual([FIT, SELL, LINE]);
  });
  it("starts from the site's own words when the copy has one changed, and from nothing when it isn't there", () => {
    const read = { pages: [{ url: "https://l.example/", title: "Latewren", description: "", text: `${LINE}\n${FIT}` }] } as unknown as SiteRead;
    expect(onSite(read, "We alter each wedding dress by hand in Pune, and it takes nine days")).toEqual({ text: LINE, url: "https://l.example/" });
    expect(onSite(read, "We clean carpets by hand in Mumbai every single day")).toBeNull();
  });
});

describe("pictures", () => {
  it("only puts words on a colour they can be read on", () => {
    for (const look of [null, { paper: "#fbfbf8", ink: "#ffffff", accent: null }, { paper: "#101010", ink: "#eeeeee", accent: null }, { paper: "#ffffff", ink: "#222222", accent: "#ff6820" }, { paper: "#ffffff", ink: "#222222", accent: "#767676" }, { paper: "red", ink: "", accent: "blue" }]) {
      const c = colours(look); expect(contrast(c.back, c.text), JSON.stringify(look)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("uses the line whole, or a whole sentence of it, never half of one", () => {
    expect(cardLine(LINE)).toBe(LINE);
    expect(cardLine(`${"word ".repeat(40)}end. This sentence is short enough to fit.`)).toBe("This sentence is short enough to fit.");
    expect(cardLine("word ".repeat(60))).toBeNull();
  });
  it("asks for a drawing, never for a photo that could pass as the real shop", async () => {
    expect(drawPrompt({ title: "t", post: "p", brand: "Latewren" })).toMatch(/never photographic/);
    expect(await drawPicture({ title: "t", post: "p", brand: "b" }), "no key, no picture").toBeNull();
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "image", mime_type: "image/jpeg", data: "QUJD" }] }] }));
    const p = await drawPicture({ title: "Nine days", post: "p", brand: "b" });
    expect(p).toMatchObject({ kind: "ai", image: "data:image/jpeg;base64,QUJD" }); expect(p!.alt).toMatch(/made with AI/);
    expect(String(sent.mock.calls[0][0]), "the key stays out of the address").not.toContain("test-key");
    sent.mockResolvedValue(new Response("", { status: 429 })); expect(await drawPicture({ title: "t", post: "p", brand: "b" })).toBeNull();
    sent.mockRestore(); vi.unstubAllEnvs();
  });
});

describe("the agent's way out to the web", () => {
  const ask = (proxy: string, head: string) => new Promise<string>((ok) => { const u = new URL(proxy), s = net.connect(Number(u.port), u.hostname, () => s.write(head)); let got = ""; s.on("data", (d) => { got += d; if (got.includes("\r\n\r\n")) { ok(got); s.destroy(); } }); s.on("close", () => ok(got)); });
  it("refuses this machine and private networks, by name, number and tunnel", async () => {
    let hits = 0; const secret = http.createServer((_, r) => { hits++; r.end("secret"); }); await new Promise<void>((ok) => secret.listen(0, "127.0.0.1", ok));
    const proxy = await startGuardProxy();
    for (const h of ["127.0.0.1", "localhost", "169.254.169.254", "10.0.0.1"]) {
      expect(await ask(proxy.url, `GET http://${h}:8080/ HTTP/1.1\r\nHost: ${h}\r\n\r\n`), h).toContain("403");
      expect(await ask(proxy.url, `CONNECT ${h}:443 HTTP/1.1\r\nHost: ${h}\r\n\r\n`), h).toContain("403");
    }
    expect(hits).toBe(0); proxy.close(); secret.close();
  });
  it("connects to the address it checked, and only to read, on web ports", async () => {
    const up = http.createServer((q, r) => r.end(`hello ${q.headers.host}`)); await new Promise<void>((ok) => up.listen(0, "127.0.0.1", ok));
    const port = (up.address() as AddressInfo).port, looked: string[] = [], proxy = await startGuardProxy(async (h) => { looked.push(h); return "127.0.0.1"; });
    expect(await ask(proxy.url, `GET http://shop.example:${port}/ HTTP/1.1\r\nHost: shop.example\r\n\r\n`), "a port that isn't the web's").toContain("403");
    expect(await ask(proxy.url, `POST http://shop.example/ HTTP/1.1\r\nHost: shop.example\r\nContent-Length: 0\r\n\r\n`)).toContain("403");
    expect(looked).toEqual([]); proxy.close(); up.close();
  });
});
