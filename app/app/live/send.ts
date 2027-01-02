import { workspaceId } from "@/lib/store";
import type { App } from "@/lib/live/types";
import type { Account } from "./Autopilot";
import { LOOKS } from "./apps";
import type { Ready, Sent } from "./feed";

/**
 * Sends one piece, as it is on the screen now. Pressed twice, it is still one post: `key` only
 * changes once we know for certain that nothing went out.
 */
export async function sendPiece(p: Ready, app: App, account: Account, when?: { at: number; tz: string; said: string }): Promise<{ sent: Sent; key: string }> {
  const name = LOOKS[app].name, picture = p.chosen < 0 ? undefined : p.pictures[p.chosen];
  try {
    const r = await fetch("/api/live/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: account.id, text: p.text, picture: picture?.image, alt: picture?.alt, ai: picture?.kind === "ai", idempotencyKey: p.key, wsid: workspaceId(), ...(when ? { at: when.at, timezone: when.tz } : {}) }) });
    const d = (await r.json().catch(() => null)) as { ok?: boolean; state?: string; permalink?: string; hint?: string } | null;
    if (d?.ok && when) return { sent: { ok: true, text: `It's set for ${name}, ${when.said}.` }, key: p.key };
    if (d?.ok) return { sent: { ok: true, text: `It's on ${name}.`, link: d.permalink ?? undefined }, key: p.key };
    if (d?.state === "queued" || d?.state === "scheduled") return { sent: { ok: true, text: `${name} is busy. Populr will try again by itself in a few minutes.` }, key: p.key };
    return { sent: { ok: false, text: d?.hint ?? `${name} didn't answer. Look there before you press it again.` }, key: d ? crypto.randomUUID() : p.key };
  } catch { return { sent: { ok: false, text: `The connection dropped. Look at ${name} before you press it again.` }, key: p.key }; }
}
