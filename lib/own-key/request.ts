import { getSession } from "@/lib/auth";
import { syncOwnKeyDiscount } from "@/lib/billing/own-key";
import { askOwn, OwnKeyError, streamOwn, type AskOptions } from "./call";
import { secret } from "./store";

// The key of whoever is asking, found from their sign-in cookie and nothing else, so one
// account's key can never be spent on another's work. Work nobody is there for (the daily pass,
// scheduled posts) has no cookie and runs on Populr's own AI.

export type Mine = NonNullable<Awaited<ReturnType<typeof secret>>>;

export async function keyForThisRequest(): Promise<Mine | null> {
  try {
    const session = await getSession();
    const mine = session && await secret(session.userId);
    return mine && !mine.problem ? mine : null;
  } catch {
    return null;   // outside a request, or the database is away: Populr's own AI does it
  }
}

const log = (event: string, data: Record<string, unknown>) => console.info(JSON.stringify({ event, ...data }));

/** Writes down what went wrong with a key, and lets the discount follow it. */
async function note(mine: Mine, e: unknown) {
  const err = e instanceof OwnKeyError ? e : new OwnKeyError(null, 0, "failed");
  log("own_key_failed", { provider: mine.provider, model: mine.model, status: err.status, kind: err.kind });
  if (!err.problem) return;
  await mine.set({ problem: err.problem }).catch(() => {});
  await syncOwnKeyDiscount(mine.userId);
}

/** Null when their key couldn't do it. The work then carries on with Populr's own AI. */
export async function writeWith(mine: Mine, o: AskOptions): Promise<string | null> {
  const started = Date.now();
  try {
    const text = await askOwn(mine, o);
    log("own_key_answer", { provider: mine.provider, model: mine.model, chars: text.length, elapsedMs: Date.now() - started });
    return text || null;
  } catch (e) {
    if (!o.signal?.aborted) await note(mine, e);
    return null;
  }
}

/** The same in pieces. "none" means nothing was shown yet, so somebody else may still answer. */
export async function* streamWith(mine: Mine, o: AskOptions): AsyncGenerator<string, "done" | "none" | "cut"> {
  let wrote = false;
  try {
    for await (const piece of streamOwn(mine, o)) { wrote = true; yield piece; }
    log("own_key_answer", { provider: mine.provider, model: mine.model, streamed: true });
    return "done";
  } catch (e) {
    if (!o.signal?.aborted) await note(mine, e);
    return wrote ? "cut" : "none";
  }
}
