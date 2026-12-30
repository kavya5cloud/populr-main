import type { Page } from "./types.ts";

// The AIs a report can ask.
//
// Each is sent the buyer's question and nothing else: no "you are…", no hint that this is a
// test. lib/services/llm.ts tells every model it is Populr and should turn away other work,
// which is right for the product and would spoil a measurement, so it isn't used here.
//
// None of these is the app a person types into. They are the same companies' models through
// their paid doors, and the report says so.

export type Reply = { text: string; pages: Page[]; model: string };
type Post = (url: string, headers: Record<string, string>, body: unknown) => Promise<Json>;
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
type Json = any;

export type Engine = {
  id: string;
  /** As the report names it. Never "ChatGPT": that is the app, and this isn't it. */
  name: string;
  /** One line for the page that explains how it was done. */
  about: string;
  searches: boolean;
  env: string;
  /** Pause between questions, to stay under the company's limit per minute. */
  paceMs: number;
  /** Questions in the air together. One unless it says otherwise. */
  atOnce?: number;
  ask(question: string, country: string | undefined, key: string, post: Post): Promise<Reply>;
};

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

function dedupe(pages: Page[]): Page[] {
  const seen = new Map<string, Page>();
  for (const p of pages) {
    const url = cleanUrl(p.url);
    if (url && !seen.has(url)) seen.set(url, { url, title: (p.title || "").trim() });
  }
  return [...seen.values()];
}

/** One address per page: no #part, no campaign tags. */
export function cleanUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|srsltid|gclid|fbclid|ref$)/.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return null;
  }
}

/** Text and sources from the "output" list that OpenAI and Perplexity both answer with. */
function fromOutput(j: Json): { text: string; pages: Page[] } {
  const text: string[] = [], pages: Page[] = [];
  for (const item of j.output ?? []) {
    if (item.type === "message") {
      for (const c of item.content ?? []) {
        if (c.type !== "output_text") continue;
        text.push(c.text ?? "");
        for (const a of c.annotations ?? []) if (a.type === "url_citation") pages.push({ url: a.url, title: a.title ?? "" });
      }
    }
    if (item.type === "web_search_call") for (const s of item.action?.sources ?? []) if (s.url) pages.push({ url: s.url, title: s.title ?? "" });
    if (item.type === "search_results") for (const r of item.results ?? []) pages.push({ url: r.url, title: r.title ?? "" });
  }
  return { text: text.join("\n"), pages: dedupe(pages) };
}

const groq = (key: string, post: Post, body: Record<string, unknown>) =>
  post("https://api.groq.com/openai/v1/chat/completions", bearer(key), body);

/** Told it must search, the free model now and then answers without, and Groq refuses that. Asking again is enough. */
async function untilItSearches(ask: () => Promise<Json>, tries = 4): Promise<Json> {
  for (let i = 1; ; i++) {
    try {
      return await ask();
    } catch (e) {
      if (i >= tries || !/tool_use_failed/.test((e as Error).message)) throw e;
    }
  }
}

export const ENGINES: Engine[] = [
  {
    // Written from developers.openai.com/api/docs/guides/tools-web-search, December 2026.
    // Not run yet: it needs a paid key.
    id: "openai",
    name: "OpenAI, with web search",
    about: "The company behind ChatGPT, asked through its paid service for developers.",
    searches: true,
    env: "OPENAI_API_KEY",
    paceMs: 1_000,
    atOnce: 4,
    async ask(question, country, key, post) {
      const j = await post("https://api.openai.com/v1/responses", bearer(key), {
        model: process.env.OPENAI_REPORT_MODEL || "gpt-6.2-sol",
        input: question,
        tools: [{ type: "web_search", ...(country ? { user_location: { type: "approximate", country } } : {}) }],
        include: ["web_search_call.action.sources"],
      });
      return { ...fromOutput(j), model: j.model ?? "" };
    },
  },
  {
    // Written from docs.perplexity.ai/docs/agent-api, December 2026. Not run yet either.
    id: "perplexity",
    name: "Perplexity",
    about: "Perplexity's own answer service, asked through its paid service for developers.",
    searches: true,
    env: "PERPLEXITY_API_KEY",
    paceMs: 1_500,
    atOnce: 3,
    async ask(question, country, key, post) {
      const j = await post("https://api.perplexity.ai/v1/agent", bearer(key), {
        effort: "fast",
        input: question,
        ...(country ? { tools: [{ type: "web_search", user_location: { country } }] } : {}),
      });
      return { ...fromOutput(j), model: j.model ?? "" };
    },
  },
  {
    // From memory only. Google's terms for Gemini's search answers say they may not be stored,
    // analysed or resold, and this report does all three.
    id: "gemini",
    name: "Google Gemini, from memory",
    about: "Google's model without its web search, so this is what it remembers.",
    searches: false,
    env: "GEMINI_API_KEY",
    paceMs: 4_500,
    async ask(question, _country, key, post) {
      const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": key }, { contents: [{ role: "user", parts: [{ text: question }] }] });
      const parts: Json[] = j.candidates?.[0]?.content?.parts ?? [];
      return { text: parts.filter((p) => !p.thought).map((p) => p.text ?? "").join(""), pages: [], model: j.modelVersion ?? model };
    },
  },
  {
    // The free one that searches. About 16,000 tokens a question against 200,000 a day, so ten
    // or so questions, and never on the 120b model the live site writes with.
    id: "open-search",
    name: "OpenAI's free model, with web search",
    about: "gpt-oss, the model OpenAI gives away, searching the web. It is smaller than the ones in ChatGPT.",
    searches: true,
    env: "GROQ_API_KEY",
    paceMs: 20_000,
    async ask(question, _country, key, post) {
      const j = await untilItSearches(() => groq(key, post, {
        model: "openai/gpt-oss-20b", messages: [{ role: "user", content: question }],
        tools: [{ type: "browser_search" }], tool_choice: "required", reasoning_effort: "low", max_completion_tokens: 3_000,
      }));
      const m = j.choices?.[0]?.message ?? {};
      const pages = (m.executed_tools ?? []).flatMap((t: Json) => (t.search_results?.results ?? []) as Json[])
        // Opening a page titles it "toolradar.com - viewing lines [0 - 1089]". The search had its real title.
        .map((r: Json) => ({ url: r.url ?? "", title: / - viewing lines \[/.test(r.title ?? "") ? "" : (r.title ?? "") }));
      return { text: m.content ?? "", pages: dedupe(pages), model: j.model ?? "" };
    },
  },
  {
    // Groq's other free models were tried for this and allow about 1,000 tokens of answer a
    // minute, which is one question.
    id: "sarvam",
    name: "Sarvam, from memory",
    about: "An Indian company's model without a web search, so this is what it remembers.",
    searches: false,
    env: "SARVAM_API_KEY",
    paceMs: 500,
    atOnce: 3,
    async ask(question, _country, key, post) {
      const j = await post("https://api.sarvam.ai/v1/chat/completions", bearer(key), {
        // Left to think, it can spend the whole allowance thinking and say nothing.
        model: "sarvam-105b", messages: [{ role: "user", content: question }], reasoning_effort: null, max_tokens: 3_000,
      });
      return { text: j.choices?.[0]?.message?.content ?? "", pages: [], model: j.model ?? "" };
    },
  },
];

export const engine = (id: string) => ENGINES.find((e) => e.id === id);
