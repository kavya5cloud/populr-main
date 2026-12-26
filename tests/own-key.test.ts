import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A customer's own OpenAI or Claude key: kept locked, used only for them, and never shown,
// logged or lent to anybody else.

const session = vi.hoisted(() => ({ user: null as string | null }));
const polar = vi.hoisted(() => ({ discountId: null as string | null, updates: [] as unknown[] }));
vi.mock("@/lib/auth", () => ({ getSession: async () => (session.user ? { userId: session.user, email: "x@example.com" } : null) }));
vi.mock("@/lib/db", async (real) => ({ ...(await real<object>()), db: () => null }));
vi.mock("@polar-sh/sdk", () => ({
  Polar: class {
    subscriptions = {
      get: async () => ({ discountId: polar.discountId }),
      update: async (u: { subscriptionUpdate: { discountId: string | null } }) => { polar.updates.push(u); polar.discountId = u.subscriptionUpdate.discountId; },
    };
  },
}));

import { DELETE, GET, PATCH, POST } from "@/app/api/account/ai-key/route";
import { syncOwnKeyDiscount } from "@/lib/billing/own-key";
import { InMemorySubscriptionRepo, subscriptionRepo } from "@/lib/billing/store";
import { askOwn, OwnKeyError } from "@/lib/own-key/call";
import { looksLikeKey, modelFor, providerOfKey } from "@/lib/own-key/models";
import { InMemoryOwnKeyRepo, ownKey, saveOwnKey, secret, useOwnKeyRepoForTests } from "@/lib/own-key/store";
import { generateText } from "@/lib/services/llm";
import { streamText } from "@/lib/services/llm-stream";
import { NextRequest } from "next/server";

const CLAUDE = "sk-ant-api03-test_AAAAAAAAAAAAAAAAAAAAAAAA-wxyz";
const OPENAI = "sk-proj-test_BBBBBBBBBBBBBBBBBBBBBBBB-1234";

type Call = { url: string; headers: Headers; body: Record<string, unknown> };
let calls: Call[] = [], logged = "";
let answer: (c: Call) => Response;
let repo: InMemoryOwnKeyRepo;

const sse = (events: unknown[], named = false) => new Response(
  events.map((e) => `${named ? `event: ${(e as { type: string }).type}\n` : ""}data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join(""),
  { headers: { "content-type": "text/event-stream" } });
const claudeSays = (text: string, stop = "end_turn") => sse([
  { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } },
  { type: "message_stop" },
], true);
const openaiSays = (text: string, finish: string | null = "stop") => sse([
  { choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] },
  { choices: [{ index: 0, delta: { content: text }, finish_reason: null }] },
  ...(finish ? [{ choices: [{ index: 0, delta: {}, finish_reason: finish }] }, "[DONE]"] : []),
]);
const refuses = (status: number, error: object) => new Response(JSON.stringify({ type: "error", error }), { status, headers: { "content-type": "application/json", "x-should-retry": "false" } });
const says = (text: string) => (c: Call) => c.url.includes("anthropic") ? claudeSays(text) : openaiSays(text);

beforeEach(() => {
  calls = []; logged = ""; session.user = null; polar.discountId = null; polar.updates = [];
  repo = new InMemoryOwnKeyRepo(); useOwnKeyRepoForTests(repo);
  answer = says("Hello.");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input instanceof Request ? input.url : input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) };
    calls.push(call);
    return answer(call);
  });
  for (const k of ["GROQ_API_KEY", "SARVAM_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]) vi.stubEnv(k, "");
  for (const m of ["info", "warn", "error", "log", "debug"] as const) vi.spyOn(console, m).mockImplementation((...a) => { logged += a.map(String).join(" ") + "\n"; });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); useOwnKeyRepoForTests(null); });

const failure = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as OwnKeyError; } throw new Error("it worked"); };

describe("telling the two apart", () => {
  it("knows whose key it is from how it starts, Claude's first because both start sk-", () => {
    expect([providerOfKey(CLAUDE), providerOfKey(OPENAI), providerOfKey("gsk_abc")]).toEqual(["anthropic", "openai", null]);
    expect([looksLikeKey(CLAUDE), looksLikeKey("sk-short"), looksLikeKey(`${OPENAI} extra`)]).toEqual([true, false, false]);
  });
  it("only ever asks for a model on our list", () => {
    expect(modelFor("anthropic", "gpt-6-luna")).toBe("claude-opus-5-6");
    expect(modelFor("openai", "gpt-6-luna")).toBe("gpt-6-luna");
  });
});

describe("asking Claude", () => {
  const ask = { provider: "anthropic" as const, key: CLAUDE, model: "claude-opus-5-6" };
  it("sends their key to Anthropic, and none of the settings its new models refuse", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://elsewhere.example"); vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "ours");
    expect(await askOwn(ask, { system: "Be brief.", prompt: "Hi", brief: true })).toBe("Hello.");
    const [c] = calls;
    expect(new URL(c.url).origin).toBe("https://api.anthropic.com");
    // Theirs and only theirs, whatever our own server has set.
    expect([c.headers.get("authorization"), c.headers.get("x-api-key")]).toEqual([`Bearer ${CLAUDE}`, null]);
    expect(c.body).toMatchObject({ model: "claude-opus-5-6", system: "Be brief.", output_config: { effort: "low" }, fallbacks: "default" });
    expect(Object.keys(c.body)).not.toEqual(expect.arrayContaining(["temperature"]));
  });
  it("leaves out the stand-in for Haiku, which has none", async () => {
    await askOwn({ ...ask, model: "claude-haiku-5-5" }, { prompt: "Hi" });
    expect(calls[0].body.fallbacks).toBeUndefined();
  });
  it.each([
    [401, { type: "authentication_error", message: "invalid x-api-key" }, "bad_key"],
    [402, { type: "billing_error", message: "billing" }, "no_credit"],
    [400, { type: "invalid_request_error", message: "Your credit balance is too low to access the API." }, "no_credit"],
    [403, { type: "permission_error", message: "no" }, "no_access"],
    [404, { type: "not_found_error", message: "model" }, "no_model"],
    [529, { type: "overloaded_error", message: "busy" }, null],
  ])("reads a %i as what it is", async (status, error, problem) => {
    answer = () => refuses(status, error);
    expect((await failure(askOwn(ask, { prompt: "Hi" }))).problem).toBe(problem);
  });
  it.each([["refusal", "refused"], ["max_tokens", "truncated"]])("won't pass off a %s as an answer", async (stop, kind) => {
    answer = () => claudeSays("Half of", stop);
    expect((await failure(askOwn(ask, { prompt: "Hi" }))).kind).toBe(kind);
  });
});

describe("asking OpenAI", () => {
  const ask = { provider: "openai" as const, key: OPENAI, model: "gpt-6.2-sol" };
  it("sends their key to OpenAI, asks it not to keep the conversation, and sends no old settings", async () => {
    expect(await askOwn(ask, { system: "Be brief.", prompt: "Hi" })).toBe("Hello.");
    expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(calls[0].headers.get("authorization")).toBe(`Bearer ${OPENAI}`);
    expect(calls[0].body).toMatchObject({ model: "gpt-6.2-sol", store: false, reasoning_effort: "medium" });
    expect(calls[0].body).not.toHaveProperty("max_tokens");
    expect(calls[0].body).not.toHaveProperty("temperature");
  });
  it.each([
    [401, { code: "invalid_api_key" }, "bad_key"],
    [429, { code: "credit_balance_exhausted", type: "insufficient_quota" }, "no_credit"],
    [429, { code: "project_spend_limit_exceeded" }, "no_credit"],
    [429, { code: "slow_down", type: "rate_limit_error" }, null],
    [404, { code: "model_not_found" }, "no_model"],
    [500, {}, null],
  ])("tells an empty account from a busy one (%i %j)", async (status, error, problem) => {
    answer = () => refuses(status, error);
    expect((await failure(askOwn(ask, { prompt: "Hi" }))).problem).toBe(problem);
  });
  it.each([["length", "truncated"], ["content_filter", "refused"], [null, "cut_off"]])("won't pass off an answer that ended with %s", async (finish, kind) => {
    answer = () => openaiSays("Half of", finish);
    expect((await failure(askOwn(ask, { prompt: "Hi" }))).kind).toBe(kind);
  });
});

describe("keeping it", () => {
  it("stores it locked, and tells the rest of the app only its last four characters", async () => {
    await saveOwnKey("a", "anthropic", "claude-opus-5-6", CLAUDE);
    expect(JSON.stringify(await repo.get("a"))).not.toContain("AAAA");
    expect(await ownKey("a")).toMatchObject({ last4: "wxyz", problem: null });
    expect(JSON.stringify(await ownKey("a"))).not.toMatch(/sealed|AAAA/);
    expect((await secret("a"))?.key).toBe(CLAUDE);
  });
  it("won't open for another account, even when the row is copied there", async () => {
    await saveOwnKey("a", "anthropic", "claude-opus-5-6", CLAUDE);
    await repo.put({ ...(await repo.get("a"))!, user_id: "b" });
    expect(await secret("b")).toBeNull();
    expect((await ownKey("b"))?.problem).toBe("unreadable");
  });
  it("won't store one on a live server that has no encryption key of its own", async () => {
    vi.stubEnv("SOCIAL_TOKEN_KEY", ""); vi.stubEnv("NODE_ENV", "production");
    await expect(saveOwnKey("a", "openai", "gpt-6-luna", OPENAI)).rejects.toThrow("own_key_storage_off");
  });
  it("doesn't let late news about an old key mark the new one", async () => {
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    const old = await secret("a");
    await saveOwnKey("a", "anthropic", "claude-opus-5-6", CLAUDE);
    await old!.set({ problem: "bad_key" });
    expect((await ownKey("a"))?.problem).toBeNull();
  });
});

describe("whose work it does", () => {
  it("theirs, and nobody else's", async () => {
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    session.user = "a";
    expect(await generateText({ prompt: "Write" })).toMatchObject({ ok: true, text: "Hello.", provider: "openai", model: "gpt-6-luna" });
    calls = [];
    for (const other of ["b", null]) { session.user = other; expect((await generateText({ prompt: "Write" })).ok).toBe(false); }
    expect(calls).toEqual([]);
  });
  it("carries on with Populr's own AI when their key fails, and stops trying the key", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_ours_0000000000000000");
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    session.user = "a";
    answer = (c) => c.url.includes("api.openai.com") ? refuses(401, { code: "invalid_api_key", message: `Incorrect API key provided: ${OPENAI}` })
      : new Response(JSON.stringify({ choices: [{ message: { content: "From Populr." }, finish_reason: "stop" }] }), { headers: { "content-type": "application/json" } });
    expect(await generateText({ prompt: "Write" })).toMatchObject({ ok: true, text: "From Populr.", provider: "groq" });
    expect((await ownKey("a"))?.problem).toBe("bad_key");
    calls = [];
    await generateText({ prompt: "Write again" });
    expect(calls.some((c) => c.url.includes("api.openai.com"))).toBe(false);
    expect(logged).toContain("own_key_failed");
    expect(logged).not.toMatch(/BBBB|Incorrect API key/);
  });
  it("only a busy minute isn't held against the key", async () => {
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    session.user = "a"; answer = () => refuses(429, { code: "slow_down" });
    await generateText({ prompt: "Write" });
    expect((await ownKey("a"))?.problem).toBeNull();
  });
  it("answers in pieces too", async () => {
    await saveOwnKey("a", "anthropic", "claude-opus-5-6", CLAUDE);
    session.user = "a";
    const events = []; for await (const e of streamText("Hi")) events.push(e);
    expect(events).toEqual([{ type: "text", value: "Hello." }, { type: "done", provider: "anthropic", model: "claude-opus-5-6", chars: 6 }]);
  });
});

describe("the account page's route", () => {
  let n = 0;
  const req = (method: string, body?: object) => new NextRequest("http://localhost/api/account/ai-key", { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  beforeEach(() => { session.user = `route-${n++}`; });

  it("is for people who are logged in", async () => {
    session.user = null;
    for (const r of [await GET(req("GET")), await POST(req("POST", { key: OPENAI })), await PATCH(req("PATCH", {})), await DELETE(req("DELETE"))]) expect(r.status).toBe(401);
  });
  it("tests a key before keeping it, and never sends it back", async () => {
    const res = await (await POST(req("POST", { key: ` ${CLAUDE} `, model: "claude-haiku-5-5" }))).text();
    expect(JSON.parse(res).key).toEqual({ provider: "anthropic", model: "claude-haiku-5-5", last4: "wxyz", problem: null });
    expect(res + await (await GET(req("GET"))).text() + logged).not.toContain("AAAA");
    expect(calls).toHaveLength(1);
  });
  it("keeps nothing when the key doesn't work, and says why", async () => {
    answer = () => refuses(429, { type: "insufficient_quota", code: "credit_balance_exhausted" });
    const r = await POST(req("POST", { key: OPENAI }));
    expect([r.status, (await r.json()).message]).toEqual([400, expect.stringContaining("no credit left")]);
    expect(await ownKey(session.user!)).toBeNull();
  });
  it("asks no company about something that isn't a key", async () => {
    expect((await POST(req("POST", { key: "hello there" }))).status).toBe(400);
    expect(calls).toEqual([]);
  });
  it("keeps the model that works when the new one doesn't", async () => {
    await saveOwnKey(session.user!, "openai", "gpt-6-luna", OPENAI);
    answer = () => refuses(404, { code: "model_not_found" });
    expect((await PATCH(req("PATCH", { model: "gpt-6.2-sol" }))).status).toBe(400);
    expect(await ownKey(session.user!)).toMatchObject({ model: "gpt-6-luna", problem: null });
  });
  it("forgets it when asked", async () => {
    await saveOwnKey(session.user!, "openai", "gpt-6-luna", OPENAI);
    expect((await (await DELETE(req("DELETE"))).json()).key).toBeNull();
    expect(await secret(session.user!)).toBeNull();
  });
});

describe("the discount", () => {
  const sub = { userId: "a", externalId: "sub_1", status: "active" as const, currentPeriodEnd: Date.now() + 9e8, productId: "p", updatedAt: Date.now() };
  beforeEach(async () => {
    expect(subscriptionRepo()).toBeInstanceOf(InMemorySubscriptionRepo);
    vi.stubEnv("POLAR_ACCESS_TOKEN", "t"); vi.stubEnv("POLAR_PRODUCT_ID", "p"); vi.stubEnv("POLAR_DISCOUNT_ID_OWN_KEY", "ours");
    await subscriptionRepo().upsert(sub);
  });
  it("comes on with a working key, once, and goes when the key does", async () => {
    expect(await syncOwnKeyDiscount("a")).toBe("unchanged");
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    expect([await syncOwnKeyDiscount("a"), await syncOwnKeyDiscount("a")]).toEqual(["on", "unchanged"]);
    await (await secret("a"))!.set({ problem: "no_credit" });
    expect(await syncOwnKeyDiscount("a")).toBe("off");
    expect(polar.updates).toHaveLength(2);
  });
  it("leaves another offer alone", async () => {
    polar.discountId = "a-friend";
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    expect(await syncOwnKeyDiscount("a")).toBe("unchanged");
    expect(polar.updates).toEqual([]);
  });
  it("does nothing until it has been made in Polar, or for a plan nobody pays for", async () => {
    await saveOwnKey("a", "openai", "gpt-6-luna", OPENAI);
    vi.stubEnv("POLAR_DISCOUNT_ID_OWN_KEY", "");
    expect(await syncOwnKeyDiscount("a")).toBe("none");
    vi.stubEnv("POLAR_DISCOUNT_ID_OWN_KEY", "ours");
    await subscriptionRepo().upsert({ ...sub, externalId: "comp_1" });
    expect(await syncOwnKeyDiscount("a")).toBe("none");
  });
});
