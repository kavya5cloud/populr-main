import type { SocialPlatform } from "@/lib/social/types";
import type { Work } from "@/lib/work/types";

// What the agents do while somebody watches. Each of these happened on the server before it is
// shown: a window may slow it down to be followed, but it never makes one up.

/** The windows on the wall, in the order they stand. Each is one agent at one place. */
export const APPS = ["linkedin", "x", "instagram", "facebook", "reddit", "google", "email", "blog"] as const;
/** Everywhere an agent can write for. Threads has no window of its own on the wall: it is asked for by name. */
export const PLACES = [...APPS, "threads"] as const;
export type App = (typeof PLACES)[number];

/** Where Populr can press the post button itself, and what the part that posts calls it. Which of them are switched on is the server's to say. */
export const PLATFORM = { linkedin: "linkedin", x: "x", instagram: "instagram_business", facebook: "facebook_pages", threads: "threads" } as const satisfies Partial<Record<App, SocialPlatform>>;
export type PostingApp = keyof typeof PLATFORM;
export const POSTING_APPS = Object.keys(PLATFORM) as PostingApp[];
export const postsTo = (app: App): SocialPlatform | null => (PLATFORM as Partial<Record<App, SocialPlatform>>)[app] ?? null;
export const appOf = (platform: string): PostingApp | null => POSTING_APPS.find((a) => PLATFORM[a] === platform) ?? null;

/** A rectangle on the page, in the page's own pixels. */
export type Spot = { x: number; y: number; w: number; h: number };

/** A page as the agents' browser showed it. */
export type Shot = { url: string; title: string; image: string; width: number; height: number; looks: { text: string; spot: Spot }[] };

export type PictureKind = "words" | "site" | "ai";
export type Picture = { kind: PictureKind; image: string; alt: string };

/** What an agent hands over. `plan` is a page still to be written, `job` is what to ask for it with. */
export type Handed = { title: string; quote?: { text: string; url: string }; work: Work; search?: string };

export type WallEvent =
  // ---- For every window: they share one visit to the site.
  | { t: "open"; url: string }
  /** Seen in a real browser. */
  | { t: "page"; shot: Shot }
  /** No browser could open it, so this is the page's words as they were read. */
  | { t: "words"; url: string; title: string; lines: string[] }
  | { t: "read"; brand: string; domain: string; pages: { url: string; title: string }[] }
  /** Nothing could be done for anyone. */
  | { t: "error"; message: string }
  // ---- For one window.
  | { t: "pick"; app: App; title: string; why: string; quote: string; url: string; spots: Spot[] }
  | { t: "draft"; app: App; text: string }
  /** Lines taken out, in the draft's own words. */
  | { t: "strike"; app: App; said: string[] }
  | { t: "pictures"; app: App; pictures: Picture[]; canMakeAi: boolean }
  | { t: "done"; app: App; made: Handed }
  /** The agent says this is the wrong place for this business, or there is nothing to do. */
  | { t: "pass"; app: App; why: string; fine?: boolean }
  | { t: "fail"; app: App; message: string };
