import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ownKeyDiscountOffered, syncOwnKeyDiscount } from "@/lib/billing/own-key";
import { tryKey } from "@/lib/own-key/call";
import { KEY_PROVIDERS, looksLikeKey, modelFor, problemText, providerOfKey } from "@/lib/own-key/models";
import { canKeepKeys, ownKey, removeOwnKey, saveOwnKey, secret } from "@/lib/own-key/store";
import { rateLimit, requestKey } from "@/lib/throttle";

export const runtime = "nodejs";
export const maxDuration = 60;

// An account's own OpenAI or Claude key: see it (its last four characters, never the rest),
// connect it, change the model or check it again, and remove it.

const no = (error: string, message: string, status: number) => NextResponse.json({ error, message }, { status });

async function who(req: NextRequest, perMinute: number) {
  const session = await getSession();
  if (!session) return no("sign_in_required", "Log in first.", 401);
  if (!rateLimit(`ai-key:${req.method}:${requestKey(req.headers, session.userId)}`, perMinute, 60_000).allowed) return no("rate_limited", "Too many tries in a row. Wait a minute.", 429);
  return session.userId;
}

async function state(userId: string) {
  const k = await ownKey(userId);
  return NextResponse.json({
    ok: true,
    available: canKeepKeys(),
    discount: ownKeyDiscountOffered(),
    key: k && { provider: k.provider, model: k.model, last4: k.last4, problem: k.problem && problemText(k.problem, k.provider) },
  }, { headers: { "Cache-Control": "no-store" } });
}

const failed = (problem: Parameters<typeof problemText>[0] | null, provider: Parameters<typeof problemText>[1]) => problem
  ? no(problem, problemText(problem, provider), 400)
  : no("try_again", `${KEY_PROVIDERS[provider].company} didn't answer just now. Nothing was changed. Try again in a minute.`, 502);

export async function GET(req: NextRequest) {
  const user = await who(req, 60);
  return typeof user === "string" ? state(user) : user;
}

export async function POST(req: NextRequest) {
  const user = await who(req, 6);
  if (typeof user !== "string") return user;
  if (!canKeepKeys()) return no("storage_off", "Connecting a key isn't switched on yet.", 503);

  const body = await req.json().catch(() => null) as { key?: unknown; model?: unknown } | null;
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  const provider = providerOfKey(key);
  if (!provider || !looksLikeKey(key)) return no("not_a_key", "That doesn't look like an OpenAI or Claude key. Both start with sk-.", 400);

  const model = modelFor(provider, body?.model);
  const tried = await tryKey({ provider, key, model });
  if (!tried.ok) return failed(tried.problem, provider);
  await saveOwnKey(user, provider, model, key);
  await syncOwnKeyDiscount(user);
  return state(user);
}

/** Another model, or another look at a key that had stopped working. */
export async function PATCH(req: NextRequest) {
  const user = await who(req, 6);
  if (typeof user !== "string") return user;
  const mine = await secret(user);
  if (!mine) return no("no_key", "There's no key to check. Paste it again.", 404);

  const body = await req.json().catch(() => null) as { model?: unknown } | null;
  const model = modelFor(mine.provider, body?.model ?? mine.model);
  const tried = await tryKey({ provider: mine.provider, key: mine.key, model });
  if (!tried.ok) {
    // A model this account can't use says nothing about the one it was using.
    if (tried.problem && model === mine.model) { await mine.set({ problem: tried.problem }); await syncOwnKeyDiscount(user); }
    return failed(tried.problem, mine.provider);
  }
  await mine.set({ model, problem: null });
  await syncOwnKeyDiscount(user);
  return state(user);
}

export async function DELETE(req: NextRequest) {
  const user = await who(req, 20);
  if (typeof user !== "string") return user;
  await removeOwnKey(user);
  await syncOwnKeyDiscount(user);
  return state(user);
}
