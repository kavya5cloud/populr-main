"use client";

import { useEffect, useRef, useState } from "react";
import { captureReferral } from "@/lib/referral-client";
import Mark from "./Mark";

/** Which section is under the bar: over the light and the black section, its text turns white. */
export type Tone = "light" | "paper" | "black";

export default function HomeNav({ links, start, home = "/", first = "light" }: { links: { href: string; label: string }[]; start: string; home?: string; first?: Tone }) {
  const ref = useRef<HTMLElement>(null);
  const [tone, setTone] = useState<Tone>(first);

  // A referral link lands here. Store the code straight away: the account may not be created
  // until several screens later, long after the address has changed.
  useEffect(() => { captureReferral(window.location.search); }, []);

  useEffect(() => {
    const marked = [...document.querySelectorAll<HTMLElement>(".hm [data-tone]")];
    let raf = 0;
    const read = () => {
      raf = 0;
      const bar = ref.current?.getBoundingClientRect();
      if (!bar) return;
      const y = bar.top + bar.height / 2;
      const under = marked.find((el) => { const r = el.getBoundingClientRect(); return r.top <= y && r.bottom > y; });
      setTone((under?.dataset.tone as Tone) ?? "paper");
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", queue); removeEventListener("resize", queue); };
  }, []);

  return (
    <header ref={ref} className="hm-nav" data-on={tone}>
      <div className="hm-nav-in">
        <a href={home} className="hm-logo" aria-label="Populr home"><Mark />Populr</a>
        <nav aria-label="Main">
          {links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
        </nav>
        <a href="/app" className="hm-btn">{start}</a>
        {links.length > 1 && (
          // On a phone the links don't fit beside the button. Closes itself when one is followed,
          // because a link to a section of this same page never loads a new one.
          <details className="hm-menu" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) e.currentTarget.open = false; }}>
            <summary aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h16M4 15.5h16" /></svg></summary>
            <nav aria-label="Menu">{links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}</nav>
          </details>
        )}
      </div>
    </header>
  );
}
