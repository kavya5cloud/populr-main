import type { App, Handed, Picture, PictureKind, WallEvent } from "@/lib/live/types";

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
