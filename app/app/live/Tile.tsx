"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/app/components/Icon";
import { postsItself, type App, type Shot, type Spot, type WallEvent } from "@/lib/live/types";
import { LOOKS, nice, spoken, told } from "./apps";
import { asChoices, clean, type Choice, type Feed, type Piece } from "./feed";

// One agent's window. The server did the work and said what it did; this plays it back at a speed
// a person can follow. The cursor only goes to places the agent was really looking at, and the
// words are typed from the real draft. When the server is still busy, the window says so and waits.

type Scene = "site" | "write";
export type Page = { url: string; title: string } & ({ shot: Shot; lines?: undefined } | { shot?: undefined; lines: string[] });
/** The pages that were opened, shared by every window. */
export type Pages = Map<string, Page>;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const common = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };

/** A line with the parts being taken out struck through. */
function Struck({ text, struck }: { text: string; struck: string[] }) {
  const cuts = struck.flatMap((s) => { const i = text.indexOf(s); return i < 0 ? [] : [[i, i + s.length] as const]; }).sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const [a, b] of cuts) { if (a < at) continue; out.push(text.slice(at, a), <s key={a}>{text.slice(a, b)}</s>); at = b; }
  return <>{out}{text.slice(at)}</>;
}

/** What is being written, set the way that place sets it. */
function Lines({ app, text, struck, typing, listing }: { app: App; text: string; struck: string[]; typing: boolean; listing: boolean }) {
  const lines = text.split("\n");
  return <>{lines.map((l, i) => {
    const kind = app === "google" ? (listing ? (i ? "desc" : "link") : "code") : app === "email" && /^Subject:/.test(l) ? "subject" : app === "blog" && l.startsWith("# ") ? "h1" : app === "blog" && l.startsWith("## ") ? "h2" : undefined;
    return <span key={i} className="wl-l" data-k={kind}><Struck text={kind === "h1" || kind === "h2" ? l.replace(/^#+ /, "") : kind === "subject" ? l.replace(/^Subject: ?/, "") : l} struck={struck} />{typing && i === lines.length - 1 && <em />}</span>;
  })}</>;
}

export default function Tile({ app, feed, pages, piece, brand, site, go, onReady, onOpen }: {
  app: App; feed: Feed | null; pages: Pages; piece: Piece | null; brand: string; site: string; go: number;
  onReady: (app: App, p: Piece) => void; onOpen: (app: App) => void;
}) {
  const look = LOOKS[app], own = told(site);
  const [scene, setScene] = useState<Scene>("site"), [address, setAddress] = useState(""), [status, setStatus] = useState("");
  const [page, setPage] = useState<Page | null>(null), [cam, setCam] = useState({ x: 0, y: 0, s: 0.24 }), [marks, setMarks] = useState<Spot[]>([]), [marked, setMarked] = useState(-1);
  const [cursor, setCursor] = useState({ x: 40, y: 40, ms: 0, press: false }), [text, setText] = useState(""), [struck, setStruck] = useState<string[]>([]), [listing, setListing] = useState(false), [job, setJob] = useState("");
  const stage = useRef<HTMLDivElement>(null), paper = useRef<HTMLDivElement>(null), words = useRef<HTMLDivElement>(null), ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; });

  useEffect(() => {
    if (!feed) return;
    const { signal } = feed, mem = { text: "", page: null as Page | null, scene: "site" as Scene, pictures: [] as Choice[], canDraw: false };
    setScene("site"); setAddress(""); setStatus(own ? "Reading what you wrote" : "Opening your website"); setPage(null); setMarks([]); setMarked(-1); setText(""); setStruck([]); setListing(false);
    setCursor({ x: 30 + go * 9, y: 24, ms: 0, press: false });

    const wait = (ms: number) => new Promise<void>((ok) => { if (feed.fast || signal.aborted) return ok(); const t = setTimeout(done, ms); function done() { clearTimeout(t); signal.removeEventListener("abort", done); ok(); } signal.addEventListener("abort", done, { once: true }); });
    const size = () => { const r = stage.current?.getBoundingClientRect(); return { w: r?.width || 300, h: r?.height || 250 }; };
    const move = async (x: number, y: number, ms = 620) => { const { w, h } = size(); setCursor({ x: clamp(x, 4, w - 18), y: clamp(y, 4, h - 18), ms: feed.fast ? 0 : ms, press: false }); await wait(ms); };
    const press = async () => { setCursor((c) => ({ ...c, press: true })); await wait(130); setCursor((c) => ({ ...c, press: false })); await wait(110); };
    /** The page moved so that this part of it is in view, and where that part then is. */
    const show = (p: Shot, s: Spot, close = 1) => {
      const { w, h } = size(), fit = w / p.width, k = clamp(close === 1 ? fit : Math.min((w * 0.84) / Math.max(s.w, 260), fit * close), fit, 1.1);
      const x = clamp(s.x + s.w / 2 - w / k / 2, 0, p.width - w / k), y = clamp(s.y + s.h / 2 - (h / k) * 0.45, 0, Math.max(0, p.height - h / k));
      setCam({ x, y, s: k });
      return (px: number, py: number) => [(px - x) * k, (py - y) * k] as const;
    };
    const to = async (el: Element | null | undefined, dx = 16, dy = 12, ms?: number) => { const a = el?.getBoundingClientRect(), b = stage.current?.getBoundingClientRect(); if (a && b) await move(a.left - b.left + dx, a.top - b.top + dy, ms); };
    const put = (t: string) => { mem.text = t; setText(t); };
    /** Just under the last word, where a hand would be: never on top of what is being written. */
    const follow = () => { const a = paper.current?.querySelector("em")?.getBoundingClientRect(), b = stage.current?.getBoundingClientRect(); if (a && b) setCursor({ x: clamp(a.left - b.left + 6, 4, b.width - 24), y: clamp(a.bottom - b.top + 4, 4, b.height - 24), ms: 240, press: false }); };
    // Eight windows type at once, so each types a few letters at a time.
    const type = async (full: string) => {
      const from = common(mem.text, full); let steps = 0;
      for (let t = mem.text; t.length > from && !feed.fast && !signal.aborted;) { t = t.slice(0, Math.max(from, t.length - 26)); put(t); await wait(34); }
      for (let i = from; i < full.length && !feed.fast && !signal.aborted;) {
        i = Math.min(full.length, i + 4 + Math.floor(Math.random() * 4)); put(full.slice(0, i));
        paper.current?.scrollTo({ top: paper.current.scrollHeight });
        if (++steps % 6 === 0) follow();
        await wait(/[.!?]\s?$/.test(full.slice(0, i)) ? 170 : 46);
      }
      if (!signal.aborted) { put(full); paper.current?.scrollTo({ top: 0 }); }
    };
    const open = async (s: Scene) => { if (mem.scene !== s) { mem.scene = s; setScene(s); await wait(360); } };
    const turn = async (p: Page) => {
      if (p.shot) { const img = new Image(); img.src = p.shot.image; await img.decode().catch(() => undefined); }
      if (signal.aborted) return;
      await open("site"); setMarks([]); setMarked(-1); mem.page = p; setPage(p); setAddress(nice(p.url));
      if (p.shot) show(p.shot, { x: 0, y: 0, w: p.shot.width, h: 10 }); else words.current?.scrollTo({ top: 0 });
    };
    /** Down the page until there's something to do. Each starts somewhere else, so they don't read in step. */
    const wander = async (p: Page) => {
      const spots = p.shot?.looks ?? [];
      for (let n = 0; n < 12 && !signal.aborted && !feed.fast && !feed.busy; n++) {
        if (p.shot && spots.length) {
          const l = spots[(go + n * (go % 2 ? 2 : 3)) % spots.length], at = show(p.shot, l.spot, 1.5);
          await move(...at(l.spot.x + Math.min(l.spot.w * 0.3, 160), l.spot.y + l.spot.h * 0.6), 780); if (feed.busy) return;
          await move(...at(l.spot.x + Math.min(l.spot.w * 0.85, 420), l.spot.y + l.spot.h * 0.7), 640);
        } else {
          const all = words.current?.querySelectorAll("p"); if (!all?.length) return;
          const el = all[(go * 3 + n * 2) % all.length]; el.parentElement?.scrollTo({ top: el.offsetTop - 60, behavior: "smooth" });
          await wait(340); await to(el, 30, 12, 620);
        }
        await wait(260);
      }
    };

    const act = async (e: WallEvent): Promise<void> => {
      if (e.t === "open") {
        await wait(go * 110); await move(110, 6, 420); const a = nice(e.url);
        for (let i = 2; i < a.length && !feed.fast && !signal.aborted; i += 2) { setAddress(a.slice(0, i)); await wait(60); }
        setAddress(a);
      } else if (e.t === "page" || e.t === "words") {
        const p = pages.get(e.t === "page" ? e.shot.url : e.url); if (!p) return;
        await turn(p); setStatus(own ? "Reading what you wrote" : "Reading your website"); await wait(500 + go * 60); await wander(p);
      } else if (e.t === "read") {
        setStatus(own ? "Read what you wrote" : e.pages.length === 1 ? "Read your home page" : `Read ${e.pages.length} pages of your site`); await wait(300); if (mem.page) await wander(mem.page);
      } else if (e.t === "pick") {
        const p = pages.get(e.url); if (p && p !== mem.page) { await turn(p); await wait(420); }
        setJob(e.title); setStatus(e.quote ? "Found a line to use" : "Found something to fix");
        if (p?.shot && e.spots.length) {
          const left = Math.min(...e.spots.map((s) => s.x)), first = e.spots[0], last = e.spots.at(-1)!;
          const at = show(p.shot, { x: left, y: first.y, w: Math.max(...e.spots.map((s) => s.x + s.w)) - left, h: last.y + last.h - first.y }, 4);
          await move(...at(first.x, first.y + first.h * 0.6), 860); await press(); setMarks(e.spots); await move(...at(last.x + last.w, last.y + last.h * 0.7), 760);
        } else if (p?.lines && e.quote) {
          const start = spoken(e.quote).slice(0, 36).toLowerCase(), i = p.lines.findIndex((l) => l.toLowerCase().includes(start));
          if (i >= 0) { setMarked(i); await wait(30); const el = words.current?.querySelectorAll("p")[i]; words.current?.scrollTo({ top: (el?.offsetTop ?? 60) - 60, behavior: "smooth" }); await wait(420); await to(el, 60, 14, 700); await press(); }
        }
        await wait(e.quote ? 1_100 : 700);
      } else if (e.t === "draft") {
        setListing(app === "google" && !/^\s*</.test(e.text)); setStatus("Writing"); await open("write"); await to(paper.current); await press(); await type(e.text); setStatus(own ? "Checking every line with your words" : "Checking every line with your site");
      } else if (e.t === "strike") {
        for (const s of e.said) {
          if (!mem.text.includes(s)) continue;
          await wait(220); setStruck((x) => [...x, s]); await wait(30);
          const all = paper.current?.querySelectorAll("s"), el = all?.[all.length - 1]; if (el) paper.current?.scrollTo({ top: (el as HTMLElement).offsetTop - 70 }); await to(el, 8, 8, 420); await wait(380);
        }
        setStatus(e.said.length ? `Crossed out ${e.said.length === 1 ? "a line" : `${e.said.length} lines`}. ${own ? "You didn't say" : "Your site doesn't say"} ${e.said.length === 1 ? "it" : "them"}` : "Writing it again, tighter");
      } else if (e.t === "pictures") {
        mem.pictures = asChoices(e.pictures); mem.canDraw = e.canMakeAi; if (e.pictures.length) setStatus("Made a picture");
      } else if (e.t === "done") {
        // The instructions around a Google fix are for the big view. The window shows the fix.
        const full = app === "google" ? mem.text : e.made.work.text;
        await open("write"); await wait(300); setStruck([]); await type(full); await wait(300);
        if (!signal.aborted) ready.current(app, { at: "ready", made: e.made, text: full, pictures: mem.pictures, chosen: mem.pictures.length ? 0 : -1, canDraw: mem.canDraw, key: crypto.randomUUID() });
      } else if (e.t === "pass") ready.current(app, { at: "pass", why: e.why, fine: e.fine });
      else ready.current(app, { at: "failed", why: e.message });
    };
    void (async () => { for (let e = await feed.next(); e; e = await feed.next()) await act(e); })();
  }, [feed, app, go, pages, own]);

  const at = piece?.at ?? "idle", done = piece?.at === "ready" ? piece : null, picture = done && done.chosen >= 0 ? done.pictures[done.chosen] : undefined;
  const working = at === "working", writing = !!done || (working && scene === "write"), said = done ? done.text : text;
  const showsList = app === "google" && (done ? !/^\s*</.test(done.text) : listing);
  const line = done ? (done.sent ? done.sent.text : !clean(done) ? "Read this one before it goes out" : postsItself(app) ? "Ready to go out" : "Ready for you to use")
    : piece?.at === "pass" ? (piece.fine ? (own ? "Waiting for a website" : "Nothing to fix today") : "Not a good place for you") : piece?.at === "failed" ? "Didn't work this time" : piece?.at === "stopped" ? "Stopped" : working ? status : "Ready to start";
  // Sent is settled, even when it had a line to read first.
  const state = done ? (done.sent ? done.sent.ok : clean(done)) ? "yes" : "look" : piece?.at === "pass" && piece.fine && !own ? "yes" : undefined;
  const body = <div className="wl-paper" ref={paper}><Lines app={app} text={said} struck={done ? [] : struck} typing={working} listing={showsList} /></div>;
  const pic = picture ? <img className="wl-pic" src={picture.image} alt="" /> : null;
  return (
    <article className="wl-tile" data-at={at} data-app={app} style={{ "--c": look.colour } as React.CSSProperties} aria-label={look.agent}>
      <header className="wl-bar"><span className="wl-mark">{look.mark}</span><b>{look.name}</b><span className="wl-addr">{working || done ? (writing ? look.address : address) : ""}</span></header>
      <div className="wl-stage" ref={stage}>
        {at === "idle" && <p className="wl-does">{look.does}</p>}
        {at === "stopped" && <div className="wl-does"><p>{look.does}</p><button type="button" className="wl-again" onClick={() => onOpen(app)}>Start this one</button></div>}
        {(piece?.at === "pass" || piece?.at === "failed") && <div className="wl-does"><p>{piece.why}</p>{!(piece.at === "pass" && piece.fine) && <button type="button" className="wl-again" onClick={() => onOpen(app)}>{piece.at === "pass" ? "Write one anyway" : "Try again"}</button>}</div>}
        {working && <div className={`wl-site${writing ? " off" : ""}`} aria-hidden="true">
          {page?.shot ? (
            <div className="wl-page" style={{ width: page.shot.width, height: page.shot.height, transform: `scale(${cam.s}) translate(${-cam.x}px,${-cam.y}px)` }}>
              {/* A photograph that was just taken, sent with the page. There is nothing for next/image to fetch. */}
              <img src={page.shot.image} width={page.shot.width} height={page.shot.height} alt="" />
              {marks.map((m, i) => <span key={i} className="lv-mark" style={{ left: m.x - 3, top: m.y - 2, width: m.w + 6, height: m.h + 4, animationDelay: `${i * 200}ms` }} />)}
            </div>
          ) : page?.lines ? <div className="wl-words" ref={words}><b>{page.title}</b>{page.lines.map((l, i) => <p key={i}>{i === marked ? <mark>{l}</mark> : l}</p>)}</div>
            : <div className="wl-blank"><i /><i /><i /><i /></div>}
        </div>}
        {(working || done) && <div className={`wl-write${writing ? "" : " off"}`}>
          {app === "google" ? showsList ? <div className="wl-find">{brand || nice(site)}</div> : <b className="wl-job">{done?.made.title ?? job}</b>
            : app === "email" ? <div className="wl-to">To <span>a business that could buy</span></div>
              : app === "blog" ? null
                : <div className="wl-by"><i>{(brand || nice(site) || "P").slice(0, 1).toUpperCase()}</i><b>{brand || nice(site)}</b></div>}
          {app === "instagram" && pic}{body}{app !== "instagram" && pic}
        </div>}
        {working && <svg className={`wl-cur${cursor.press ? " press" : ""}`} aria-hidden="true" viewBox="0 0 20 22" width="19" height="21" style={{ translate: `${cursor.x}px ${cursor.y}px`, transitionDuration: `${cursor.ms}ms` }}><path d="M2 1.5 17.5 12l-7 1.3L7 20 2 1.5Z" /></svg>}
        {done && <button type="button" className="wl-open" onClick={() => onOpen(app)}><span>Open<span className="sr"> the {look.name} piece</span></span></button>}
      </div>
      <p className="wl-now" data-ok={state}>
        {working ? <i className="wl-spin" /> : state ? <Icon name={state === "yes" ? "check" : "alert"} size={15} /> : null}<span>{line}</span>
      </p>
    </article>
  );
}
