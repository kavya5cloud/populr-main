"use client";

import { useEffect, type RefObject } from "react";

/**
 * Calls back with how far an element has travelled through the window, at most once a frame:
 * 0 as its top edge arrives at the bottom of the window, 1 as its bottom edge leaves the top.
 * With `pinned`, 0 is when it sticks and 1 when it lets go. Idle while it is off screen.
 */
export function useScrollProgress(ref: RefObject<HTMLElement | null>, pinned: boolean, onChange: (p: number) => void) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const r = el.getBoundingClientRect(), vh = window.innerHeight;
      const p = pinned ? -r.top / Math.max(1, r.height - vh) : (vh - r.top) / (vh + r.height);
      onChange(Math.min(1, Math.max(0, p)));
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(read); };
    const io = new IntersectionObserver((seen) => {
      // The last entry: a fast jump can report "left" and "arrived" in one go.
      if (seen[seen.length - 1].isIntersecting) { addEventListener("scroll", queue, { passive: true }); addEventListener("resize", queue); queue(); }
      else { removeEventListener("scroll", queue); removeEventListener("resize", queue); }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
    };
  }, [ref, pinned, onChange]);
}
