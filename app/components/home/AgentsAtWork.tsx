"use client";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AGENTS } from "@/app/app/_lib/catalog";
import ReelView from "@/app/studio/ugc/ReelView";
import { reelFor } from "@/lib/ugc/reel";
import { stockSrc } from "@/lib/ugc/stock";
import { SHOTS, timing, type Bit, type Shot, type SitePage } from "./agent-shots";
import "./agents-at-work.css";

// Every agent doing its job, one after the other: it opens a page, marks the line it will use,
// writes, and checks what it wrote against the site.
//
// All of it is CSS, timed from the custom properties set here, so nothing re-renders while it
// plays. The bar under the open tab is one of those animations, and its end brings on the next
// agent: pausing the animations pauses that too. With reduced motion there is no bar, so each
// agent is simply shown finished.

const SCRIPT = SHOTS.find((s) => s.id === "ugc")!.bits;
const REEL = reelFor({
  hook: { id: "", text: SCRIPT[0].t, rationale: "", strength: 0 },
  scenes: SCRIPT.map((b, index) => ({ index, at: 0, line: b.t, visual: "" })),
}, "slideshow", "Latewren");

const ms = (n: number) => `${Math.round(n)}ms`;
const iconOf = (id: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">{AGENTS.find((a) => a.id === id)?.icon}</svg>;

/** Words that arrive one at a time. They hold their place from the start, so nothing jumps. */
function writer(s: Shot) {
  const t = timing(s);
  let n = 0;
  return (text: string): ReactNode => text.split(" ").map((w, i) => <span key={i} className="aw-w" style={{ animationDelay: ms(t.write + n++ * t.pace) }}>{i ? " " : ""}{w}</span>);
}

function Site({ page }: { page: SitePage }) {
  const line = (l: string, i: number) => {
    const at = l.indexOf(page.from), text = at < 0 ? l : <>{l.slice(0, at)}<mark>{page.from}</mark>{l.slice(at + page.from.length)}</>;
    return <p key={i}>{text}</p>;
  };
  return (
    <div className="aw-site" data-file={page.file || undefined}>
      <div className="aw-bar"><i /><i /><i /><span>{page.at || !page.file ? `latewren.example${page.at}` : "latewren.example, page source"}</span></div>
      <div className="aw-page">
        <div>
          {!page.file && <p className="aw-nav">{["Latewren", "How it works", "Pricing", "About", "Docs"].map((n) => <span key={n} data-on={page.at.slice(1) === n.toLowerCase().replaceAll(" ", "-") || undefined}>{n}</span>)}</p>}
          {page.heading && <h4>{page.heading}</h4>}
          {page.lines.map(line)}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {!page.file && <img src={stockSrc(page.at === "/about" ? "desk-coffee" : "laptop", true)} alt="" loading="lazy" />}
        </div>
      </div>
    </div>
  );
}

function Work({ s, playing }: { s: Shot; playing: boolean }) {
  const type = writer(s);
  const said = (b: Bit) => (b.mark ? <mark data-mark={b.mark}>{type(b.t)}</mark> : type(b.t));
  const note = s.note && <p className="aw-note" data-mark={s.bits.find((b) => b.mark)?.mark}>{s.note}</p>;

  if (s.id === "seo") return (
    <div className="aw-serp">
      <p className="aw-dim">Now, 99 characters</p>
      <p className="aw-link aw-old">Welcome to Latewren, the simple software that helps agencie…</p>
      <p className="aw-dim">New, 52 characters</p>
      <p className="aw-link">{type(s.bits[0].t)}</p>
      <p>Latewren emails your clients when an invoice is late, in your words, and stops the moment they pay. For small agencies and freelancers.</p>
    </div>
  );
  if (s.id === "geo") return (
    <>
      <p className="aw-bot">Perplexity<span><em>Shut out</em><b>Let in, once you paste this</b></span></p>
      <pre>{s.bits.map((b, i) => <span key={b.t}>{i > 0 && "\n"}{type(b.t)}</span>)}</pre>
    </>
  );
  if (s.id === "ugc") return (
    <div className="aw-film">
      <ReelView reel={REEL} back={stockSrc("laptop", true)} media={null} play={playing} label="" />
      <div><ol>{s.bits.map((b) => <li key={b.t}><span>{said(b)}</span></li>)}</ol>{note}</div>
    </div>
  );
  // Where the piece is in paragraphs, the note goes under the one it's about.
  return (
    <div className="aw-text">
      {s.title && <h4>{type(s.title)}</h4>}
      {s.title ? s.bits.map((b) => <Fragment key={b.t}><p>{said(b)}</p>{b.mark && note}</Fragment>) : <p>{s.bits.map((b, i) => <span key={b.t}>{i > 0 && " "}{said(b)}</span>)}</p>}
      {s.id === "linkedin" || s.id === "x" ? note : null}
    </div>
  );
}

export default function AgentsAtWork({ video }: { video: boolean }) {
  const shots = video ? SHOTS : SHOTS.filter((s) => s.id !== "ugc");
  const [on, setOn] = useState(0);
  // auto: one after the other. held: someone picked an agent, so it stays. paused: they stopped it.
  const [mode, setMode] = useState<"auto" | "held" | "paused">("auto");
  const [seen, setSeen] = useState(true);
  const [calm, setCalm] = useState(false);
  const [round, setRound] = useState(0);
  const box = useRef<HTMLDivElement>(null), tabs = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCalm(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    let first = true;
    const io = new IntersectionObserver(([e]) => {
      setSeen(e.isIntersecting);
      // The first agent starts when it's first looked at, not while it was off the screen.
      if (e.isIntersecting && first) { first = false; setRound(1); }
    }, { threshold: 0.3 });
    io.observe(box.current!);
    return () => io.disconnect();
  }, []);

  // Keep the open tab in view where they scroll sideways. Never scrollIntoView: it moves the page.
  useEffect(() => {
    const row = tabs.current, tab = row?.children[on] as HTMLElement | undefined;
    if (row && tab && row.scrollWidth > row.clientWidth) row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: calm ? "auto" : "smooth" });
  }, [on, calm]);

  const s = shots[on], t = timing(s), playing = seen && mode !== "paused" && !calm;
  const next = () => setOn((i) => (i + 1) % shots.length);
  const times = [[0, t.read], [t.read, t.write], [t.write, t.check], [t.check, t.done]];

  return (
    <div className="aw" ref={box} data-still={!playing || undefined}>
      <div className="aw-tabs" ref={tabs} role="group" aria-label="Agents">
        {shots.map((a, i) => (
          <button key={a.id} type="button" aria-pressed={i === on} onClick={() => { setOn(i); setMode("held"); setRound((n) => n + 1); }}>
            {iconOf(a.id)}{a.tab}
            {i === on && <i key={`${on}-${round}`} style={{ animationDuration: ms(t.total) }} onAnimationEnd={() => { if (mode === "auto") next(); }} />}
          </button>
        ))}
      </div>

      <div className="aw-stage" data-silk={s.silk} key={`${s.id}-${round}`} style={{ "--read": ms(t.read), "--write": ms(t.write), "--check": ms(t.check), "--done": ms(t.done) } as CSSProperties}>
        <p className="aw-does">The {["Video", "Articles", "Cold email"].includes(s.tab) ? s.tab.toLowerCase() : s.tab} agent {s.does}</p>
        <div className="aw-pair" aria-hidden="true" data-nosnippet="">
          <Site page={s.page} />
          <div className="aw-work" data-agent={s.id}>
            <p className="aw-who">{iconOf(s.id)}Latewren</p>
            <Work s={s} playing={playing} />
            {s.buttons.length > 0 && <p className="aw-acts">{s.buttons.map((b, i) => (i ? <span key={b}>{b}</span> : <b key={b}>{b}</b>))}</p>}
          </div>
        </div>
        <ol className="aw-steps">
          {s.steps.map((label, i) => {
            const [from, to] = i === s.steps.length - 1 ? [times[i][0], t.done] : times[i];
            return <li key={label} style={{ "--from": ms(from), "--to": ms(to) } as CSSProperties}><i aria-hidden="true" />{label}</li>;
          })}
        </ol>
      </div>

      {!calm && (
        <button type="button" className="aw-pause" onClick={() => { if (mode === "held") next(); setMode(mode === "auto" ? "paused" : "auto"); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{mode === "auto" ? <path d="M8 5v14M16 5v14" /> : <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />}</svg>
          {mode === "auto" ? "Pause" : mode === "held" ? "Play them all" : "Play"}
        </button>
      )}
    </div>
  );
}
