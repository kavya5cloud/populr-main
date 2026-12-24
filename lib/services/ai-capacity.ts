// What each AI model has left, and what each answer cost.
//
// When a provider says "no more this minute", that is true for everyone, not only for the
// person who asked. Before this, every visitor found it out alone: ask, be refused, wait two
// seconds, be refused, wait four, move to the next model, and again. In a rush that meant
// twelve seconds of waiting each, and every one of those requests kept a server busy.
//
// So the first refusal is remembered here, for as long as the provider asked, and everyone
// after it goes straight to a model that can answer. It is kept per server process: a new one
// learns it with one quick refusal.

const resting = new Map<string, number>();
const key = (provider: string, model: string) => `${provider}:${model}`;

/** When it didn't say how long: a moment the first time, longer once that didn't help. */
export const unsaidWait = (retried: boolean) => (retried ? 20_000 : 2_000);
/** A daily limit can say "try again in nine hours". Look again sooner: plans get upgraded. */
const LONGEST_REST_MS = 10 * 60_000;

/** How long the provider asked us to wait. From the header, or the sentence in the body. Null when it didn't say. */
export function waitAsked(retryAfter: string | null, body: string): number | null {
  const header = Number(retryAfter);
  if (retryAfter && Number.isFinite(header) && header >= 0) return Math.ceil(header * 1000);
  const m = body.match(/try again in\s+(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i);
  if (m && (m[1] || m[2] || m[3])) {
    return Math.ceil(Number(m[1] ?? 0) * 3_600_000 + Number(m[2] ?? 0) * 60_000 + Number(m[3] ?? 0) * (m[4] === "ms" ? 1 : 1000));
  }
  const delay = body.match(/"retryDelay"\s*:\s*"([\d.]+)s"/);
  return delay ? Math.ceil(Number(delay[1]) * 1000) : null;
}

export function rest(provider: string, model: string, ms: number, now = Date.now()): void {
  const until = now + Math.min(Math.max(ms, 250), LONGEST_REST_MS);
  // Two refusals can arrive out of order. Keep the later end.
  if (until > (resting.get(key(provider, model)) ?? 0)) resting.set(key(provider, model), until);
}

/** Milliseconds until this model may be asked again. 0 when it can be asked now. */
export function restLeft(provider: string, model: string, now = Date.now()): number {
  const until = resting.get(key(provider, model));
  if (!until) return 0;
  if (until <= now) { resting.delete(key(provider, model)); return 0; }
  return until - now;
}

export function resetCapacityForTests(): void { resting.clear(); }

// ---- cost ------------------------------------------------------------------------------

/**
 * Dollars per million tokens, read from each provider's own price page on 24 Dec 2026.
 *
 * Gemini's is the price from 1 January 2027, twice what it was before. Planning on the
 * introductory price would make every sum here wrong a week after it was written.
 */
const USD_PER_MILLION: Record<string, { in: number; out: number }> = {
  "openai/gpt-oss-120b": { in: 0.33, out: 0.71 },
  "openai/gpt-oss-20b": { in: 0.17, out: 0.36 },
  "gemini-3.6-flash": { in: 1.5, out: 7.5 },
};

export type TokenUse = { in: number; out: number };

/** Tokens as the provider counted them, thinking included. Null when it didn't say. */
export function tokensUsed(parsed: unknown): TokenUse | null {
  const d = parsed as { usage?: Record<string, unknown>; usageMetadata?: Record<string, unknown> } | null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  if (d?.usage) return { in: n(d.usage.prompt_tokens), out: n(d.usage.completion_tokens) };
  if (d?.usageMetadata) return { in: n(d.usageMetadata.promptTokenCount), out: n(d.usageMetadata.candidatesTokenCount) + n(d.usageMetadata.thoughtsTokenCount) };
  return null;
}

/** What an answer cost in dollars, or null for a model whose price we haven't checked. */
export function costUsd(model: string, used: TokenUse | null): number | null {
  const p = USD_PER_MILLION[model];
  return p && used ? (used.in * p.in + used.out * p.out) / 1_000_000 : null;
}
