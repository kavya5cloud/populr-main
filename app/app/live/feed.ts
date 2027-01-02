import type { App, Handed, Picture, PictureKind, Shot, WallEvent } from "@/lib/live/types";

/** What the server has said to one window and the window hasn't played yet. */
export class Feed {
  private waiting: WallEvent[] = [];
  private wake: () => void = () => undefined;
  private over = false;
  /** Play the rest without the pauses. */
  fast = false;
  constructor(readonly app: App, readonly signal: AbortSignal) { signal.addEventListener("abort", () => this.wake(), { once: true }); }

  push(e: WallEvent) { this.waiting.push(e); this.wake(); }
  end() { this.over = true; this.wake(); }
  hurry() { this.fast = true; this.wake(); }
  /** Something for it to do besides looking around. */
  get busy() { return this.waiting.some((e) => e.t !== "read"); }
  /** The next thing that happened, or null when there's no more. */
  async next(): Promise<WallEvent | null> {
    for (;;) {
      if (this.signal.aborted) return null;
      const e = this.waiting.shift();
      if (e) return e;
      if (this.over) return null;
      await new Promise<void>((ok) => { this.wake = ok; });
    }
  }
}

export type Choice = { kind: PictureKind | "own"; image: string; alt: string };
export type Sent = { ok: boolean; text: string; link?: string };
/** One window's work, as far as it has got. Kept by the wall, so the one button sees what is on the screen. */
export type Piece =
  | { at: "working" }
  | { at: "stopped" }
  | { at: "pass"; why: string; fine?: boolean }
  | { at: "failed"; why: string }
  | { at: "ready"; made: Handed; text: string; pictures: Choice[]; chosen: number; canDraw: boolean; key: string; sent?: Sent; full?: boolean };
export type Ready = Extract<Piece, { at: "ready" }>;

/** Nothing in it for the owner to settle before it goes out. */
export const clean = (p: Ready) => !p.made.work.confirm.length && !p.made.work.unchecked;
export const asChoices = (p: Picture[]): Choice[] => p.map(({ kind, image, alt }) => ({ kind, image, alt }));

/** The page's photograph as one file in memory. Eight windows show it, and a copy each is a lot of phone. */
export function asFile(dataUrl: string): string {
  const [head, body] = dataUrl.split(","), raw = atob(body), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: head.slice(5, head.indexOf(";")) }));
}

export type Page = { url: string; title: string } & ({ shot: Shot; lines?: undefined } | { shot?: undefined; lines: string[] });
/** The pages that were opened, shared by every window. */
export type Pages = Map<string, Page>;

const FAILED = "The connection dropped before this one finished.";
/** One stream of news for several windows: each gets what is meant for it. */
export class Room {
  readonly feeds: Partial<Record<App, Feed>>;
  private over = new Set<App>();
  private first = true;
  constructor(readonly apps: readonly App[], readonly pages: Pages, private signal: AbortSignal, calm: boolean) {
    this.feeds = Object.fromEntries(apps.map((a) => [a, new Feed(a, signal)]));
    if (calm) this.hurry();
  }
  hurry() { for (const f of Object.values(this.feeds)) f.hurry(); }
  give(e: WallEvent) {
    if (e.t === "error") { for (const a of this.apps) this.over.add(a); return; }
    if ("app" in e) { if (e.t === "done" || e.t === "pass" || e.t === "fail") this.over.add(e.app); this.feeds[e.app]?.push(e); return; }
    if (e.t === "page" || e.t === "words") {
      const at = e.t === "page" ? e.shot.url : e.url;
      this.pages.set(at, e.t === "page" ? { url: at, title: e.shot.title, shot: { ...e.shot, image: asFile(e.shot.image) } } : { url: at, title: e.title, lines: e.lines });
      // The rest were opened for one window, which turns to them when it gets there.
      if (!this.first) return;
      this.first = false;
    }
    for (const f of Object.values(this.feeds)) f.push(e);
  }
  /** Nothing more is coming. A window still waiting is told so. */
  end() { for (const a of this.apps) { if (!this.over.has(a) && !this.signal.aborted) this.feeds[a]?.push({ t: "fail", app: a, message: FAILED }); this.feeds[a]?.end(); } }
}

/** A line of JSON at a time, as the server says them. */
export async function readLines<T>(res: Response, give: (e: T) => void): Promise<void> {
  const reader = res.body!.getReader(), decoder = new TextDecoder();
  for (let rest = ""; ;) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n"); rest = lines.pop() ?? "";
    for (const l of lines) if (l.trim()) give(JSON.parse(l) as T);
    if (done) break;
  }
}
