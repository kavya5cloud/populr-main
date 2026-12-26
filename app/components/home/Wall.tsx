"use client";

import { useCallback, useRef, type CSSProperties } from "react";
import { CARDS, type CardName } from "./cards";
import { useScrollProgress } from "./useScrollProgress";

const ROWS: CardName[][] = [
  ["title", "linkedin", "llms", "crawlers", "skipped", "schema"],
  ["hindi", "score", "competitor", "plan", "image", "search"],
  ["editor", "ledger", "robots", "answers", "launch", "preview"],
];

/**
 * The cards on the inside of a curved wall. Each knows its place along the curve and CSS does
 * the bending (home.css, .hm-wall li); scrolling slides the rows past each other a little.
 */
export default function Wall() {
  const ref = useRef<HTMLDivElement>(null);
  const slide = useCallback((p: number) => ref.current?.style.setProperty("--slide", String(Math.round((p - 0.5) * 320))), []);
  useScrollProgress(ref, false, slide);

  return (
    <div className="hm-wall" ref={ref} data-nosnippet="">
      <ul>
        {ROWS.flatMap((row, r) => row.map((name, i) => (
          <li key={name} style={{ "--col": i - (row.length - 1) / 2, "--row": r - 1, "--way": r === 1 ? 1 : -1 } as CSSProperties}>{CARDS[name]}</li>
        )))}
      </ul>
    </div>
  );
}
