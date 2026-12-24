import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { costUsd, resetCapacityForTests, rest, restLeft, tokensUsed, waitAsked } from "@/lib/services/ai-capacity";
import { steady } from "@/lib/db-steady";
import { bucketsHeld, rateLimit } from "@/lib/throttle";
import { isOldVersion } from "@/lib/stale-page";

// What happens when a lot of people arrive at once.

const KEYS = ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "SARVAM_API_KEY", "DATABASE_URL"];

beforeEach(() => {
  resetCapacityForTests();
  for (const k of KEYS) vi.stubEnv(k, "");
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks(); });

const answer = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 500 } }));
const full = (after: string) => new Response('{"error":{"message":"Rate limit reached"}}', { status: 429, headers: { "retry-after": after } });

describe("how long a full provider asked us to wait", () => {
  it("reads the header, the sentence and Google's field", () => {
    expect(waitAsked("7", "")).toBe(7000);
    expect(waitAsked(null, "Rate limit reached. Please try again in 14m24s. Need more?")).toBe(864_000);
    expect(waitAsked(null, "Please try again in 7.66s.")).toBe(7660);
    expect(waitAsked(null, "Please try again in 450ms.")).toBe(450);
    expect(waitAsked(null, "Please try again in 1h2m3s.")).toBe(3_723_000);
    expect(waitAsked(null, '{"details":[{"retryDelay": "34s"}]}')).toBe(34_000);
    expect(waitAsked(null, "slow down")).toBeNull();
  });

  it("rests that model only, and looks again within ten minutes", () => {
    rest("groq", "big", 60_000, 1000);
    expect(restLeft("groq", "big", 1000)).toBe(60_000);
    expect(restLeft("groq", "small", 1000)).toBe(0);
    expect(restLeft("groq", "big", 61_001)).toBe(0);
    rest("groq", "big", 9 * 3_600_000, 0);
    expect(restLeft("groq", "big", 0)).toBe(600_000);
  });

  it("keeps the later end when two refusals arrive out of order", () => {
    rest("groq", "big", 60_000, 0);
    rest("groq", "big", 1_000, 0);
    expect(restLeft("groq", "big", 0)).toBe(60_000);
  });
});

describe("a rush on the AI", () => {
  it("asks a full model once, not once per person", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_test");
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model as string;
      asked.push(model);
      return model.endsWith("120b") ? full("60") : answer("fine");
    }));
    const { generateText } = await import("@/lib/services/llm");
    expect((await generateText({ prompt: "first", sql: null })).ok).toBe(true);
    const more = await Promise.all(Array.from({ length: 50 }, (_, i) => generateText({ prompt: `person ${i}`, sql: null })));
    expect(more.every((r) => r.ok)).toBe(true);
    expect(asked.filter((m) => m.endsWith("120b"))).toHaveLength(1);
  });

  it("says when to come back, quickly, when everything is full", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_test");
    vi.stubGlobal("fetch", vi.fn(async () => full("90")));
    const { generateText } = await import("@/lib/services/llm");
    await generateText({ prompt: "first", sql: null });
    const before = Date.now();
    const r = await generateText({ prompt: "second", sql: null });
    expect(Date.now() - before).toBeLessThan(500);
    expect(r).toMatchObject({ ok: false, status: 503, error: "ai_temporarily_unavailable" });
    expect(r.ok ? 0 : r.retryAfter).toBeGreaterThan(80);
  });

  it("holds on for a model that's back in a few seconds", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_test");
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++n <= 2 ? full("3") : answer("worth the wait"))));
    const { generateText } = await import("@/lib/services/llm");
    expect(await generateText({ prompt: "x", sql: null })).toMatchObject({ ok: true, text: "worth the wait" });
  }, 10_000);
});

describe("what an answer costs", () => {
  it("counts thinking, which is billed too", () => {
    expect(tokensUsed({ usage: { prompt_tokens: 10, completion_tokens: 5 } })).toEqual({ in: 10, out: 5 });
    expect(tokensUsed({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 7 } })).toEqual({ in: 10, out: 12 });
    expect(tokensUsed({})).toBeNull();
  });
  it("won't guess a price", () => {
    expect(costUsd("openai/gpt-oss-120b", { in: 1_000_000, out: 1_000_000 })).toBeCloseTo(1.04);
    expect(costUsd("something-new", { in: 1, out: 1 })).toBeNull();
  });
});

describe("a rush on the database", () => {
  type Tag = (s: TemplateStringsArray, ...v: unknown[]) => Promise<unknown>;
  const wrap = (f: Tag) => steady(f as never, async () => undefined) as unknown as Tag;

  it("sets a table up once however many ask, and again if that failed", async () => {
    const f = vi.fn<Tag>(async () => []);
    f.mockRejectedValueOnce(new Error("nope"));
    const sql = wrap(f);
    const make = () => sql`CREATE TABLE IF NOT EXISTS t (id TEXT)`;
    await expect(make()).rejects.toThrow("nope");
    await Promise.all(Array.from({ length: 40 }, make));
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("takes losing the race to create a table as created", async () => {
    const sql = wrap(async () => { throw Object.assign(new Error("duplicate key value"), { code: "23505" }); });
    await expect(sql`CREATE INDEX IF NOT EXISTS i ON t (id)`).resolves.toEqual([]);
    // The same code on a real insert is a real answer.
    await expect(sql`INSERT INTO t (id) VALUES (${"a"})`).rejects.toThrow("duplicate key");
  });

  it("reads again after a dropped connection, and never writes again", async () => {
    const dropped = () => Object.assign(new Error("Error connecting to database: fetch failed"));
    const f = vi.fn<Tag>(async () => [{ id: "a" }]);
    const sql = wrap(f);
    f.mockRejectedValueOnce(dropped());
    expect(await sql`SELECT id FROM t`).toEqual([{ id: "a" }]);
    expect(f).toHaveBeenCalledTimes(2);
    f.mockRejectedValueOnce(dropped());
    await expect(sql`UPDATE t SET id = ${"b"}`).rejects.toThrow("fetch failed");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("doesn't retry a query that is simply wrong", async () => {
    const f = vi.fn<Tag>(async () => { throw new Error('column "x" does not exist'); });
    await expect(wrap(f)`SELECT x FROM t`).rejects.toThrow("does not exist");
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("a long day", () => {
  it("forgets visitors whose minute has passed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 3_600_000);
    rateLimit("start", 5);
    for (let i = 0; i < 5_000; i++) rateLimit(`visitor-${i}`, 5);
    expect(bucketsHeld()).toBeGreaterThan(5_000);
    vi.advanceTimersByTime(61_000);
    rateLimit("next", 5);
    expect(bucketsHeld()).toBe(1);
  });

  it("knows a tab from before a release", () => {
    expect(isOldVersion(Object.assign(new Error("x"), { name: "ChunkLoadError" }))).toBe(true);
    expect(isOldVersion(new Error("Failed to load chunk /_next/static/chunks/abc.js"))).toBe(true);
    expect(isOldVersion(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isOldVersion(null)).toBe(false);
  });
});
