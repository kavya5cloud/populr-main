import { PLATFORM, type App } from "@/lib/live/types";
import type { SlackPiece } from "./store";

// How things look in Slack. A post is shown as plain text, exactly the characters that will go
// out, with its picture under it and its buttons under that.

export const NAME: Record<App, string> = { linkedin: "LinkedIn", x: "X", instagram: "Instagram", facebook: "Facebook", threads: "Threads", reddit: "Reddit", email: "Email", blog: "Blog", google: "Google" };
export type Block = Record<string, unknown>;
export const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plain = (text: string, max: number) => ({ type: "plain_text", text: text.length > max ? `${text.slice(0, max - 1)}…` : text, emoji: false });
export const small = (text: string): Block => ({ type: "context", elements: [{ type: "mrkdwn", text: text.slice(0, 2_900) }] });
export const words = (text: string): Block => ({ type: "section", text: { type: "mrkdwn", text: text.slice(0, 2_900) } });
export const button = (label: string, o: { action: string; value?: string; url?: string; main?: boolean }): Block => ({ type: "button", action_id: o.action, text: plain(label, 74), ...(o.value ? { value: o.value } : {}), ...(o.url ? { url: o.url } : {}), ...(o.main ? { style: "primary" } : {}) });
export const row = (...elements: Block[]): Block => ({ type: "actions", elements });

/** A long text in parts Slack takes, cut between paragraphs where it can be. */
export function parts(text: string, max = 2_900): string[] {
  const out: string[] = [];
  for (let rest = text.trim(); rest && out.length < 12;) {
    if (rest.length <= max) { out.push(rest); break; }
    const cut = [rest.lastIndexOf("\n\n", max), rest.lastIndexOf("\n", max), rest.lastIndexOf(" ", max)].find((i) => i > max / 2) ?? max;
    out.push(rest.slice(0, cut)); rest = rest.slice(cut).trimStart();
  }
  return out;
}

export type Can = { /** An account is connected there. */ connected: boolean; /** One could be. */ open: boolean; settings: string; /** When the second button would send it. */ later: { at: number; said: string } };
/** Slack wants the whole message in words too, for notifications and for people who listen to it. */
export const inWords = (p: Pick<SlackPiece, "app" | "text">) => `${NAME[p.app]}: ${p.text}`.slice(0, 3_500);

export function pieceBlocks(p: SlackPiece, can: Can, note = ""): Block[] {
  const posts = p.app in PLATFORM, name = NAME[p.app];
  const top: Block[] = [small(`*${name}*${p.title ? `  ${safe(p.title)}` : ""}`), ...parts(p.text).map((t) => ({ type: "section", text: plain(t, 3_000) })), ...(p.shown ? [{ type: "image", image_url: p.shown, alt_text: (p.picture?.altText || `Picture for ${name}`).slice(0, 1_900) }] : [])];
  if (p.state !== "ready") return [...top, ...(note ? [small(note)] : [])];
  const picture = posts ? [button(p.picture ? "Another picture" : "Add a picture", { action: "pic", value: p.id })] : [];
  const buttons = !posts ? []
    : can.connected ? [...(p.at ? [button(`Post it ${can.later.said}`, { action: "set", value: p.id, main: true }), button("Post it now", { action: "post", value: p.id })] : [button("Post it now", { action: "post", value: p.id, main: true }), button(`Post it ${can.later.said}`, { action: "set", value: p.id })]), ...picture]
    : can.open ? [button(`Connect ${name} to post it`, { action: "open", url: can.settings, main: true }), ...picture] : picture;
  const hint = !posts ? (p.app === "reddit" ? "Copy it and post it yourself. Reddit bans accounts that post automatically." : p.app === "email" ? "Copy it into an email. To send one to a whole list, open Cold email in Populr." : "Copy it from here.")
    : can.connected ? "Want it different? Say how, like _make it shorter_." : can.open ? "" : `${name} isn't open for connecting yet, so copy it and post it yourself.`;
  return [...top, ...(note ? [small(note)] : []), ...(buttons.length ? [row(...buttons)] : []), ...(hint ? [small(hint)] : [])];
}
