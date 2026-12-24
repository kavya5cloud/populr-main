"use client";

import { useEffect, useRef, useState } from "react";
import { captureReferral } from "@/lib/referral-client";
import Mark from "./Mark";

/** Which section is under the bar: over the light and the black section, its text turns white. */
export type Tone = "light" | "paper" | "black";

type Link = { href: string; label: string };
const VISITOR: Link[] = [{ href: "/account", label: "Billing" }, { href: "/app?signin=1", label: "Log in" }];

/** `account` adds billing, logging in and signing up. The translated pages do without: those screens are in English. */
export default function HomeNav({ links, start, home = "/", first = "light", account }: { links: Link[]; start: string; home?: string; first?: Tone; account?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [tone, setTone] = useState<Tone>(first);
  const [member, setMember] = useState(false);

  // These pages are the same file for everyone, so who is reading is asked afterwards, and only
  // in a browser that has opened Populr before. A first visit costs no request.
  useEffect(() => {
    if (!account) return;
    try { if (!localStorage.getItem("cosmos.wsid")) return; } catch { return; }
    fetch("/api/auth/me").then((r) => r.json()).then((d) => setMember(Boolean(d?.user))).catch(() => {});
  }, [account]);
  const own = !account ? [] : member ? VISITOR.slice(0, 1) : VISITOR;
  const go = !account ? { href: "/app", label: start } : member ? { href: "/app", label: "Open Populr" } : { href: "/app?signup=1", label: start };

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
    <header ref={ref} className="hm-nav" data-on={tone} data-full={account || undefined}>
      <div className="hm-nav-in">
        <a href={home} className="hm-logo" aria-label="Populr home"><Mark />Populr</a>
        <nav aria-label="Main">
          {links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
        </nav>
        {own.length > 0 && <nav aria-label="Account" className="hm-acct">{own.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}</nav>}
        <a href={go.href} className="hm-btn">{go.label}</a>
        {links.length > 1 && (
          // On a phone the links don't fit beside the button. Closes itself when one is followed,
          // because a link to a section of this same page never loads a new one.
          <details className="hm-menu" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) e.currentTarget.open = false; }}>
            <summary aria-label="Menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h16M4 15.5h16" /></svg></summary>
            <nav aria-label="Menu">
              {links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
              {own.length > 0 && <hr />}
              {own.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
              {account && <a href={go.href}>{go.label}</a>}
            </nav>
          </details>
        )}
      </div>
    </header>
  );
}
