"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { CARDS, type CardName } from "./cards";
import { useScrollProgress } from "./useScrollProgress";

export type Stage = { word: string; name: string; around: [CardName, CardName, CardName, CardName]; window: ReactNode };

/**
 * One window, three screens. The section holds still while the page scrolls through it, and
 * the word in the heading that lights up is the screen being shown. The words are buttons
 * too: pressing one scrolls to its screen.
 */
export default function Stages({ stages, before, joins, after }: { stages: [Stage, Stage, Stage]; before: string; joins: [string, string]; after: string }) {
  const ref = useRef<HTMLElement>(null);
  const [on, setOn] = useState(0);
  const read = useCallback((p: number) => setOn(Math.min(2, Math.floor(p * 3))), []);
  useScrollProgress(ref, true, read);

  const go = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + scrollY;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollTo({ top: top + (el.offsetHeight - innerHeight) * ((i + 0.5) / 3), behavior: smooth ? "smooth" : "auto" });
  };

  const word = (i: number) => (
    <button type="button" className="hm-word" aria-pressed={on === i} onClick={() => go(i)}>{stages[i].word}</button>
  );

  return (
    <section id="plan" className="hm-stages" ref={ref} data-on={on}>
      <div className="hm-pin">
        <h2>{before} {word(0)}{joins[0]} {word(1)}{joins[1]} {word(2)}{after}</h2>
        <div className="hm-scene">
          {stages.map((s, i) => (
            <div key={s.name} className="hm-stage" data-show={on === i || undefined} aria-hidden={on !== i} inert={on !== i}>
              <div className="hm-around" aria-hidden="true" data-nosnippet="">
                {s.around.map((c, k) => <div key={c} className={`hm-float hm-float-${k + 1}`}>{CARDS[c]}</div>)}
              </div>
              {/* An example, not our facts: Google leaves it out of snippets and our own agents
                  leave it out of what they know about Populr. */}
              <div className="hm-win" data-nosnippet="">
                <div className="hm-win-bar"><i /><i /><i /><span>{s.name}</span></div>
                <div className="hm-win-body">{s.window}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
