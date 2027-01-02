import { createHmac, timingSafeEqual } from "node:crypto";
import { SITE_URL } from "@/lib/seo";

// Populr as an app inside Slack: what it is allowed to do there, and how we know a message is
// really from Slack. Off until the owner has made the app and its three values are set.

export type SlackApp = { id: string; secret: string; signing: string };
export function slackApp(): SlackApp | null {
  const id = process.env.SLACK_CLIENT_ID, secret = process.env.SLACK_CLIENT_SECRET, signing = process.env.SLACK_SIGNING_SECRET;
  // Without the key that locks tokens there is nowhere safe to keep what Slack gives us.
  return id && secret && signing && (process.env.SOCIAL_TOKEN_KEY || process.env.NODE_ENV !== "production") ? { id, secret, signing } : null;
}

/**
 * The least that does the job: read what is said to it, answer, and nothing else. It can't read
 * channels, people's profiles or files.
 */
export const SCOPES = ["app_mentions:read", "chat:write", "im:history", "im:write"] as const;
const EVENTS = ["app_mention", "message.im", "app_uninstalled", "tokens_revoked"] as const;

/** Everything Slack asks for when an app is made, in one piece to paste. */
export const manifest = (site: string = SITE_URL) => ({
  display_information: { name: "Populr", description: "Ask for a post, read it, and press a button to send it.", background_color: "#1d4a3a" },
  features: { app_home: { messages_tab_enabled: true, messages_tab_read_only_enabled: false }, bot_user: { display_name: "Populr", always_online: true } },
  oauth_config: { redirect_urls: [`${site}/api/slack/callback`], scopes: { bot: [...SCOPES] } },
  settings: {
    event_subscriptions: { request_url: `${site}/api/slack/events`, bot_events: [...EVENTS] },
    interactivity: { is_enabled: true, request_url: `${site}/api/slack/interact` },
    org_deploy_enabled: false, token_rotation_enabled: false,
  },
});

const FIVE_MINUTES = 300;
/** Signed by Slack, and just now: an old message sent again is turned away too. */
export function fromSlack(raw: string, headers: Headers, signing: string, now = Date.now()): boolean {
  const ts = headers.get("x-slack-request-timestamp") ?? "", sig = headers.get("x-slack-signature") ?? "";
  if (!/^\d{9,11}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > FIVE_MINUTES) return false;
  const want = Buffer.from(`v0=${createHmac("sha256", signing).update(`v0:${ts}:${raw}`).digest("hex")}`), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export type Said = Record<string, unknown> & { ok: boolean; error?: string };
/** As a form, which every one of their calls takes. Not all of them take JSON. */
const form = (body: Record<string, unknown>) => new URLSearchParams(Object.entries(body).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)]));
/** One call to Slack. Never throws: a message that didn't show up must not lose the work behind it. */
export async function slack(method: string, token: string, body: Record<string, unknown>): Promise<Said> {
  for (let go = 0; ; go++) {
    try {
      const r = await fetch(`https://slack.com/api/${method}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" }, body: form(body), signal: AbortSignal.timeout(10_000) });
      if (r.status === 429 && go < 2) { await new Promise((ok) => setTimeout(ok, Math.min(10, Number(r.headers.get("retry-after")) || 1) * 1_000)); continue; }
      const d = (await r.json().catch(() => null)) as Said | null;
      if (!d?.ok) console.warn(JSON.stringify({ event: "slack_call_failed", method, error: String(d?.error ?? r.status).slice(0, 60) }));
      return d ?? { ok: false, error: `http_${r.status}` };
    } catch { console.warn(JSON.stringify({ event: "slack_call_failed", method, error: "no_answer" })); return { ok: false, error: "no_answer" }; }
  }
}

/** A word only to the person who pressed, where the button was. The address comes from Slack and is only ever used if it is Slack's. */
export async function whisper(respondTo: string, text: string): Promise<void> {
  if (!/^https:\/\/hooks\.slack\.com\//.test(respondTo)) return;
  await fetch(respondTo, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ response_type: "ephemeral", replace_original: false, text }), signal: AbortSignal.timeout(8_000) }).catch(() => null);
}

type Given = { team: { id: string; name: string }; who: string; token: string; bot: string };
export async function exchange(code: string, redirect: string, app: SlackApp): Promise<Given | { error: string }> {
  try {
    const r = await fetch("https://slack.com/api/oauth.v2.access", { method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, redirect_uri: redirect }), signal: AbortSignal.timeout(12_000) });
    const d = (await r.json()) as { ok: boolean; error?: string; access_token?: string; bot_user_id?: string; team?: { id?: string; name?: string } | null; authed_user?: { id?: string } };
    if (!d.ok || !d.access_token || !d.team?.id || !d.authed_user?.id) return { error: d.error ? `Slack said no: ${d.error.replace(/_/g, " ")}.` : "Slack sent an incomplete answer." };
    return { team: { id: d.team.id, name: d.team.name ?? "your workspace" }, who: d.authed_user.id, token: d.access_token, bot: d.bot_user_id ?? "" };
  } catch { return { error: "Slack didn't answer. Try again in a minute." }; }
}
