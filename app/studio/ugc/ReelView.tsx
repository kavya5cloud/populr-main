"use client";
import { useEffect, useRef, useState } from "react";
import type { Reel } from "@/lib/ugc/reel";
import { draw, posterTime, H, W, type Media } from "./draw";

const backs = new Map<string, HTMLImageElement>();
export function backImage(src: string): HTMLImageElement {
  let el = backs.get(src);
  if (!el) { el = new Image(); el.src = src; backs.set(src, el); }
  return el;
}

/**
 * A post, drawn small. It plays only while it's asked to and is on screen, so a page of them
 * costs no more than the ones you can see.
 */
export default function ReelView({ reel, back, media, frame = false, play, guides = false, at, onTime, label }: {
  reel: Reel; back: string; media: Media | null; frame?: boolean; play: boolean; guides?: boolean;
  /** Jump here. A new object each time, so the same second can be asked for twice. */
  at?: { t: number } | null;
  onTime?: (t: number) => void;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const now = useRef(0);
  const [size, setSize] = useState(0);
  const [seen, setSeen] = useState(false);
  const [ready, setReady] = useState(0);
  const tell = useRef(onTime);
  useEffect(() => { tell.current = onTime; }, [onTime]);

  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setSize(Math.round(el.clientWidth * Math.min(2, window.devicePixelRatio || 1))));
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { rootMargin: "80px" });
    ro.observe(el); io.observe(el);
    const again = () => setReady((n) => n + 1);
    const img = backImage(back);
    if (!img.complete) img.addEventListener("load", again, { once: true });
    void document.fonts?.ready.then(again);
    return () => { ro.disconnect(); io.disconnect(); img.removeEventListener("load", again); };
  }, [back]);

  useEffect(() => { if (at) now.current = at.t; }, [at]);

  useEffect(() => {
    const el = ref.current, c = el?.getContext("2d", { alpha: false });
    if (!el || !c || !size) return;
    if (el.width !== size) { el.width = size; el.height = Math.round((size * H) / W); }
    const stage = { back: backImage(back), media, frame, font: getComputedStyle(el).fontFamily, guides }, k = size / W;
    if (!play || !seen || reel.still) {
      draw(c, reel, at ? now.current : now.current > 0 && !reel.still ? Math.min(now.current, reel.seconds - 0.01) : posterTime(reel), stage, k);
      return;
    }
    let id = 0, last = performance.now(), painted = 0;
    const tick = (t: number) => {
      now.current = (now.current + (t - last) / 1000) % reel.seconds; last = t;
      if (t - painted > 30) { painted = t; draw(c, reel, now.current, stage, k); tell.current?.(now.current); }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [reel, back, media, frame, play, guides, size, seen, ready, at]);

  return <canvas ref={ref} className="ug-reel" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />;
}
