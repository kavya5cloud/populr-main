import { isIP } from "node:net";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let lastSwept = 0;

/**
 * Forget counts whose window has passed.
 *
 * Nothing used to. A server stays up as long as people keep arriving, so every address that
 * had ever visited stayed in memory until the process ran out of it, on the busiest day.
 */
function sweep(now: number) {
  if (now - lastSwept < 30_000) return;
  lastSwept = now;
  for (const [k, b] of buckets) if (now >= b.resetAt) buckets.delete(k);
}

/** Test seam. */
export const bucketsHeld = () => buckets.size;

/**
 * Counted per limit as well as per caller.
 *
 * Most routes pass the bare address as the key, so with one count between them a dashboard
 * making fifteen small requests, each allowed sixty, had already spent the eight or twelve
 * allowed for writing something. The first thing a visitor asked for was refused.
 */
export function rateLimit(caller: string, limit: number, windowMs = 60_000) {
  const key = `${caller}|${limit}|${windowMs}`;
  const now = Date.now();
  sweep(now);
  const current = buckets.get(key);
  if (!current || now >= current.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0, remaining: Math.max(0, limit - 1) };
  }

  if (current.count >= limit) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)), remaining: 0 };
  }

  current.count += 1;
  return { allowed: true, retryAfter: 0, remaining: Math.max(0, limit - current.count) };
}

/** Hands one back, for a request that was turned away through no fault of the caller. */
export function giveBack(caller: string, limit: number, windowMs = 60_000) {
  const b = buckets.get(`${caller}|${limit}|${windowMs}`);
  if (b && b.count > 0) b.count -= 1;
}

export function requestKey(headers: Headers, fallback = "anon") {
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || fallback;
  return ip || fallback;
}

/**
 * The limit on AI requests, counted apart from everything else.
 *
 * An account is counted as itself. A visitor is counted by address, with room for a few people
 * at once, because Indian mobile networks put many phones behind one.
 */
export function aiLimit(headers: Headers, userId?: string | null) {
  return userId ? rateLimit(`ai:user:${userId}`, 20) : rateLimit(`ai:${requestKey(headers)}`, 16);
}

function isPrivateIPv4(host: string) {
  const parts = host.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return (
    a === 10 ||
    (a === 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isPrivateIPv6(host: string) {
  const n = host.toLowerCase();
  return n === "::1" || n.startsWith("fc") || n.startsWith("fd") || n.startsWith("fe80");
}

export function isSafePublicUrl(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (process.env.NODE_ENV !== "production") return true;
    const host = url.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) {
      return false;
    }
    if (isIP(host) === 4) return !isPrivateIPv4(host);
    if (isIP(host) === 6) return !isPrivateIPv6(host);
    return true;
  } catch {
    return false;
  }
}
