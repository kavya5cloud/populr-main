import type { App, PostingApp, WallEvent } from "@/lib/live/types";

// One chat. The owner types what they want, and it gets done here: written, drawn, changed,
// scheduled, posted. Used by the page (/app/chat) and by Slack, which both send the same thing
// in and show the same events, each in its own way.

/** The piece they can see and may be talking about. */
export type Focus = { app: App; title: string; text: string; quote?: { text: string; url: string }; picture?: boolean };
export type Turn = { who: "you" | "populr"; text: string };

export type Ask = {
  message: string;
  /** Their website, or what they told us about the business when there isn't one. */
  url?: string; words?: { name: string; about: string };
  brand?: string; lang?: string;
  turns?: Turn[]; focus?: Focus;
  /** Where they are, so "tomorrow at 9" is their nine o'clock. */
  tz: string; now: number;
  /** Places an account is connected, and places one could be. */
  connected: PostingApp[]; open: PostingApp[];
  /** Slack can be added here. */
  slack?: boolean;
  /** What the checks on their dashboard found, and the work it suggests. */
  board?: string;
  /** What was written lately, so the next one is about something else. */
  avoid?: string[];
};

export const DOES = ["write", "change", "picture", "connect", "send", "posts", "site", "find", "news", "answer"] as const;
export type Does = (typeof DOES)[number];

/** What they want, before any of it is done. */
export type Want = {
  does: Does;
  apps: App[];
  /** What it should be about, in a few words. Empty when they left that to us. */
  topic: string;
  /** Things they said about the business in this message. True because they said so. */
  facts: string;
  /** They asked for it to go out, and when. Null is now. Nothing goes without a press. */
  send: boolean; at: number | null;
  /** For a picture: what should be in it, and the words on it. */
  show: string; line: string;
  /** For finding businesses: who, and where. */
  search: string;
};

export type Card =
  | { kind: "connect"; apps: PostingApp[] }
  | { kind: "send"; app: App; at: number | null }
  | { kind: "picture"; app: App | null; show: string; line: string }
  | { kind: "posts" }
  | { kind: "find"; search: string }
  /** Something going on in their market. The research agents answer this one, with their sources. */
  | { kind: "news"; question: string }
  | { kind: "link"; href: string; label: string }
  | { kind: "site" };

export type ChatEvent =
  /** Something to read. */
  | { t: "say"; text: string }
  /** These agents are starting. Their work follows as `wall`. With `change`, it is the piece on the screen being written again. */
  | { t: "start"; apps: App[]; change?: boolean }
  | { t: "wall"; e: WallEvent }
  | { t: "card"; card: Card }
  | { t: "error"; message: string; way?: "join" };
