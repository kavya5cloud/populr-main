import Anthropic from "@anthropic-ai/sdk";
import type { KeyProblem, KeyProvider } from "./models";

// Asking the customer's own OpenAI or Claude account.
//
// Kept apart from lib/services/llm.ts on purpose: that file remembers which models are dead or
// full for everybody, and one customer's empty account must not switch a model off for the rest.
// Nothing here logs an error's text, because it can contain part of the key.

export type Ask = { provider: KeyProvider; key: string; model: string };
export type AskOptions = { system?: string; prompt: string; maxTokens?: number; brief?: boolean; signal?: AbortSignal; timeoutMs?: number };

/** `problem` is about the key and lasts until someone fixes it. Without one, it was only this time. */
export class OwnKeyError extends Error {
  constructor(readonly problem: KeyProblem | null, readonly status: number, readonly kind: string) {
    super(`own_key_${kind}`);
    this.name = "OwnKeyError";
  }
}

const TIMEOUT_MS = 40_000;
/** These models think inside the same allowance they write in, and only what is used is billed. */
const ROOM_TO_THINK = 6_000;

const clock = (o: AskOptions) => {
  const timer = AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS);
  return o.signal ? AbortSignal.any([o.signal, timer]) : timer;
};
const allowance = (o: AskOptions) => (o.maxTokens ?? 4_096) + ROOM_TO_THINK;

/** The answer in pieces. Throws OwnKeyError, always, so callers have one thing to catch. */
export async function* streamOwn(ask: Ask, o: AskOptions): AsyncGenerator<string> {
  yield* ask.provider === "anthropic" ? claude(ask, o) : openai(ask, o);
}

export async function askOwn(ask: Ask, o: AskOptions): Promise<string> {
  let text = "";
  for await (const piece of streamOwn(ask, o)) text += piece;
  return text.trim();
}

async function* claude({ key, model }: Ask, o: AskOptions): AsyncGenerator<string> {
  // Every setting the library would otherwise read from our own environment is given here.
  const client = new Anthropic({ apiKey: key, authToken: null, baseURL: "https://api.anthropic.com", maxRetries: 1, logLevel: "off" });
  try {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: allowance(o),
      ...(o.system ? { system: o.system } : {}),
      messages: [{ role: "user", content: o.prompt }],
      output_config: { effort: o.brief ? "low" : "medium" },
      // If the model declines, another Claude model answers in the same call. Haiku has no such stand-in.
      ...(model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const }),
    }, { signal: clock(o) });
    let wrote = false;
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta" && event.delta.text) { wrote = true; yield event.delta.text; }
    }
    const { stop_reason: why } = await stream.finalMessage();
    if (why === "refusal") throw new OwnKeyError(null, 200, "refused");
    if (why === "max_tokens") throw new OwnKeyError(null, 200, "truncated");
    if (!wrote) throw new OwnKeyError(null, 200, "empty");
  } catch (e) {
    throw claudeError(e);
  }
}

function claudeError(e: unknown): OwnKeyError {
  if (e instanceof OwnKeyError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new OwnKeyError("bad_key", 401, "bad_key");
  if (e instanceof Anthropic.PermissionDeniedError) return new OwnKeyError("no_access", 403, "no_access");
  if (e instanceof Anthropic.NotFoundError) return new OwnKeyError("no_model", 404, "no_model");
  if (e instanceof Anthropic.APIError) {
    const status = e.status ?? 0;
    // An empty balance has its own status, and has also been sent as a plain bad request.
    if (status === 402 || (status === 400 && /credit balance/i.test(e.message))) return new OwnKeyError("no_credit", status, "no_credit");
    return new OwnKeyError(null, status, status === 429 ? "busy" : status ? "failed" : "unreachable");
  }
  return new OwnKeyError(null, 0, "unreachable");
}

async function* openai({ key, model }: Ask, o: AskOptions): AsyncGenerator<string> {
  let wrote = false, ended = "";
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, stream: true, store: false,
        reasoning_effort: o.brief ? "low" : "medium",
        max_completion_tokens: allowance(o),
        messages: [...(o.system ? [{ role: "system", content: o.system }] : []), { role: "user", content: o.prompt }],
      }),
      signal: clock(o),
    });
    if (!res.ok || !res.body) throw openaiError(res.status, await res.text().catch(() => ""));

    const decoder = new TextDecoder();
    let rest = "";
    for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + decoder.decode(bytes, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        const data = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (!data || data === "[DONE]") continue;
        let chunk: { choices?: { delta?: { content?: string }; finish_reason?: string | null }[]; error?: unknown };
        try { chunk = JSON.parse(data); } catch { continue; }
        if (chunk.error) throw new OwnKeyError(null, 200, "failed");
        const choice = chunk.choices?.[0];
        if (choice?.delta?.content) { wrote = true; yield choice.delta.content; }
        if (choice?.finish_reason) ended = choice.finish_reason;
      }
    }
  } catch (e) {
    throw e instanceof OwnKeyError ? e : new OwnKeyError(null, 0, "unreachable");
  }
  if (ended === "length") throw new OwnKeyError(null, 200, "truncated");
  if (ended === "content_filter") throw new OwnKeyError(null, 200, "refused");
  if (!ended) throw new OwnKeyError(null, 200, "cut_off");
  if (!wrote) throw new OwnKeyError(null, 200, "empty");
}

function openaiError(status: number, body: string): OwnKeyError {
  let error: { code?: string; type?: string } = {};
  try { error = JSON.parse(body).error ?? {}; } catch { /* only its status, then */ }
  if (status === 401) return new OwnKeyError("bad_key", 401, "bad_key");
  if (status === 403) return new OwnKeyError("no_access", 403, "no_access");
  if (status === 404) return new OwnKeyError("no_model", 404, "no_model");
  // An empty account and a busy minute are both 429 here. Only the code tells them apart.
  if (status === 429 && (error.type === "insufficient_quota" || /quota|balance|(spend|usage)_limit/.test(error.code ?? ""))) return new OwnKeyError("no_credit", 429, "no_credit");
  return new OwnKeyError(null, status, status === 429 ? "busy" : "failed");
}

/** Whether a key really works: one very short question, because only a real answer shows there is credit. */
export async function tryKey(ask: Ask): Promise<{ ok: true } | { ok: false; problem: KeyProblem | null }> {
  try {
    await askOwn(ask, { prompt: "Reply with the word OK.", maxTokens: 50, brief: true, timeoutMs: 25_000 });
    return { ok: true };
  } catch (e) {
    const err = e as OwnKeyError;
    // It answered, just not with the word. The key works.
    if (err.status === 200) return { ok: true };
    // A plain refusal of so small a request is about the model: some accounts can't use every one.
    return { ok: false, problem: err.problem ?? (err.status === 400 ? "no_model" : null) };
  }
}
