// The AI companies whose key an account can connect, and the models it can choose from.
// Safe to import in a client component.
//
// Prices are dollars per million tokens, read on 25 Dec 2026 from
// platform.claude.com and developers.openai.com/api/docs/models. The company bills the customer,
// not us: they are here so the screen can say roughly what a draft will cost before anyone picks.

export type KeyProvider = "anthropic" | "openai";

export type OwnModel = { id: string; name: string; hint: string; in: number; out: number };

export const KEY_PROVIDERS: Record<KeyProvider, { name: string; company: string; prefix: string; keysAt: string; models: [OwnModel, ...OwnModel[]] }> = {
  openai: {
    name: "OpenAI", company: "OpenAI", prefix: "sk-", keysAt: "https://platform.openai.com/api-keys",
    models: [
      { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", hint: "Best writing", in: 2, out: 10 },
      { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", hint: "Good and cheaper", in: 1, out: 5 },
      { id: "gpt-6-luna", name: "GPT-6 Luna", hint: "Cheapest", in: 0.1, out: 0.5 },
    ],
  },
  anthropic: {
    name: "Claude", company: "Anthropic", prefix: "sk-ant-", keysAt: "https://platform.claude.com/settings/keys",
    models: [
      { id: "claude-opus-5-6", name: "Claude Opus 5.6", hint: "Best writing", in: 4, out: 20 },
      { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", hint: "Good and cheaper", in: 2, out: 10 },
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", hint: "Cheapest", in: 0.1, out: 0.5 },
    ],
  },
};

/**
 * About what a draft costs them. Three real drafts measured on 25 Dec 2026 took 3,600 to 4,500
 * tokens in and 650 to 1,400 out; half as much again is allowed for the thinking these models do.
 */
export function draftCost(m: OwnModel): string {
  const cents = (4_000 * m.in + 2_000 * m.out) / 10_000;
  return cents < 1 ? "under 1¢ a draft" : `about ${Math.round(cents)}¢ a draft`;
}

export const isKeyProvider = (v: unknown): v is KeyProvider => v === "openai" || v === "anthropic";

/** The model asked for if we offer it, else the first one. A name from a request goes no further than this. */
export const modelFor = (provider: KeyProvider, id: unknown): string =>
  (KEY_PROVIDERS[provider].models.find((m) => m.id === id) ?? KEY_PROVIDERS[provider].models[0]).id;

/** Why a key can't be used. Kept as a word, never as what the company's error said. */
export type KeyProblem = "bad_key" | "no_access" | "no_credit" | "no_model" | "unreadable";

export function problemText(problem: KeyProblem, provider: KeyProvider): string {
  const { company } = KEY_PROVIDERS[provider];
  return {
    bad_key: `${company} says this key isn't valid. Check that you copied all of it, or make a new one.`,
    no_access: `${company} says this key isn't allowed to write text. Make one with full access.`,
    no_credit: `This ${company} account has no credit left, or has reached its spending limit. Add credit there, then check again.`,
    no_model: `This ${company} account can't use the model you picked. Pick another one.`,
    unreadable: "We can't read the saved key any more. Paste it again.",
  }[problem];
}

/** Which company a pasted key belongs to. Claude's keys also start with "sk-", so they are looked at first. */
export function providerOfKey(key: string): KeyProvider | null {
  if (key.startsWith(KEY_PROVIDERS.anthropic.prefix)) return "anthropic";
  return key.startsWith(KEY_PROVIDERS.openai.prefix) ? "openai" : null;
}

export const looksLikeKey = (key: string) => /^sk-[A-Za-z0-9_-]{20,400}$/.test(key);
