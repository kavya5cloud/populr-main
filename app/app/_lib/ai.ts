// Calling the model from the browser.
//
// Everything the dashboard generates goes through /api/generate, never straight to a
// provider: the key stays on the server, and the trial gate and rate limit are enforced
// where a client cannot skip them.


/* ---------- AI call (proxied through /api/generate) ---------- */
// Bounded so a stalled request can never freeze the flow: without a timeout an
// unresolved fetch leaves `progress` pinned, the Analyze button disabled, and the page
// sitting there forever with no error.
export const AI_TIMEOUT_MS = 60_000;

/** Fired when the server refuses an AI request on plan grounds. The detail is the reason. */
export const PLAN_REFUSED = "populr:plan-refused";

export function reportPlanRefusal(status: number, code: unknown) {
  if (status !== 401 && status !== 402) return;
  window.dispatchEvent(new CustomEvent(PLAN_REFUSED, { detail: String(code ?? "") }));
}

/** What a refusal carries besides its sentence: why, and how many seconds to wait. */
export type AiError = Error & { code?: string; retryAfter?: number };

/** One request to a server route that spends AI: bounded, and refused in words a person can act on. */
export async function askServer<T extends Record<string, unknown>>(path: string, body: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  let r: Response;
  try {
    r = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      throw new Error("timed out — the request took too long, please try again");
    }
    throw new Error("network error — check your connection and try again");
  } finally {
    clearTimeout(timer);
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) {
    reportPlanRefusal(r.status, d.error);
    // Prefer the server's `hint`, which is written for a person.
    //
    // This used to join every diagnostic field it could find, so a founder whose free month
    // had run out was shown "trial_ended · 402" — a code, in a toast, with no path forward.
    // Meanwhile the route was already returning "your free month has ended — upgrade to
    // continue" in a field nobody read. Codes are still appended for anything without a
    // hint, because a raw code beats an empty toast.
    if (typeof d.hint === "string" && d.hint.trim()) {
      const err = new Error(d.hint.trim());
      (err as AiError).code = String(d.error || r.status);
      (err as AiError).retryAfter = Number(r.headers.get("Retry-After")) || undefined;
      throw err;
    }
    const detail = [d.error, d.kind, d.provider, d.model, d.status, d.detail]
      .filter(Boolean)
      .join(" · ");
    throw new Error(detail || "api " + r.status);
  }
  return d as T;
}

export async function ai(prompt: string, url?: string, opts: { /** Fail if the page can't be opened. */ needPage?: boolean } = {}): Promise<string> {
  return (await askServer<{ text: string }>("/api/generate", { prompt, url: url || null, ...opts })).text;
}
// JSON extraction lives in lib/llm-json.ts — it repairs truncated model output and gives
// a readable error when the model replies without JSON.
export function hostOf(u: string) {
  try { return new URL(u).hostname.replace("www.", ""); } catch { return u; }
}
