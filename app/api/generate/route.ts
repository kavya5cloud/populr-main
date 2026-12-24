import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { aiLimit, isSafePublicUrl } from "@/lib/throttle";
import { generateText } from "@/lib/services/llm";
import { aiGate, giveBack } from "@/lib/billing/meter";

export const runtime = "nodejs";

// Thin HTTP wrapper over the server-side LLM service (lib/services/llm.ts).
// Owns only request concerns: auth, rate limiting, trial gate, input validation.
// All generation logic (provider fallback, caching, URL context, dedup) lives in the
// service, which server code can also call directly without a round-trip.
export async function POST(req: NextRequest) {
  const session = await getSession();
  const limit = aiLimit(req.headers, session?.userId);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "rate_limited", hint: "Populr is busy right now. Try again in a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
    );
  }

  let payload: { prompt?: string; url?: string; needPage?: boolean };
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_request", hint: "The request was malformed — reload the page and try again." }, { status: 400 });
  }

  const rawPrompt = (payload.prompt || "").trim();
  if (rawPrompt.length > 10_000) return NextResponse.json({ error: "prompt_too_large", hint: "That request is too long — shorten it and try again." }, { status: 413 });
  if (!rawPrompt) return NextResponse.json({ error: "empty_prompt", hint: "Nothing was sent to generate from." }, { status: 400 });
  if (payload.url && !isSafePublicUrl(payload.url)) {
    return NextResponse.json({ error: "unsafe_url", hint: "use a public http(s) website URL" }, { status: 400 });
  }

  // Trial, subscription, free plan or one look with no account: one question, asked in one place.
  const denied = await aiGate(req, { siteUrl: payload.url });
  if (denied) return denied;

  const result = await generateText({ prompt: rawPrompt, url: payload.url || null, needPage: payload.needPage === true });
  if (result.ok) {
    return NextResponse.json({
      text: result.text,
      provider: result.provider,
      cached: result.cached,
      ...(result.stale ? { stale: true } : {}),
      ...(result.coalesced ? { coalesced: true } : {}),
    });
  }
  await giveBack(req);
  return NextResponse.json(
    {
      error: result.error,
      ...(result.message ? { message: result.message } : {}),
      ...(result.error === "page_unreadable" ? { hint: "We couldn't open that page. Check the address, or tell us in a line what you do and we'll start from that." } : {}),
      ...(result.error === "no_api_key" ? { hint: "set GROQ_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY in .env.local" } : {}),
    },
    { status: result.status, headers: result.retryAfter ? { "Retry-After": String(result.retryAfter) } : undefined }
  );
}
