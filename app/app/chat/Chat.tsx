"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BackLink from "@/app/components/BackLink";
import { Logo } from "@/app/components/home/Mark";
import type { Card, ChatEvent, Focus, Turn } from "@/lib/chat/types";
import { sayWhen } from "@/lib/chat/when";
import { POSTING_APPS, postsTo, type App, type Picture } from "@/lib/live/types";
import { loadLocal, loadState } from "@/lib/store";
import { boardForChat } from "@/lib/work/pick";
import { FROM_OWNER } from "@/lib/work/types";
import { usePilot } from "../live/Autopilot";
import Big from "../live/Big";
import { LOOKS, nice } from "../live/apps";
import { readLines, Room, type Pages, type Piece, type Ready } from "../live/feed";
import { sendPiece } from "../live/send";
import Tile from "../live/Tile";
import { Connect, Mark, Painter, Posts, Research, Send, WhichSite, zone, type News, type Site } from "./cards";
import { carried } from "./say";

// One chat for everything. The founder types, the agents do it in front of them in windows, and
// what comes out sits right there to change, give a picture, post now or post later.

type Key = `${string}:${App}`;
type Bit =
  | { k: "say"; text: string }
  | { k: "room"; id: string; apps: App[]; /** The piece being changed, and how it read when they asked. */ was?: Key; text?: string }
  | { k: "card"; id: string; card: Card; /** The piece it is about. */ on?: Key; picture?: Picture; news?: News; /** A site was given here. */ shut?: boolean }
  | { k: "oops"; text: string; way?: "join" };
type Msg = { id: string; you: string } | { id: string; you?: undefined; bits: Bit[] };
type Pieces = Record<Key, Piece>;
type Saved = { at: number; site: Site | null; brand: string; msgs: Msg[]; pieces: Pieces; focus: Key | null };

const KEPT = "populr-chat", MOST = 40, id = () => crypto.randomUUID();
const appOfKey = (k: Key) => k.slice(k.indexOf(":") + 1) as App;
const key = (room: string, app: App): Key => `${room}:${app}`;
const JOIN = `/app?signup=1&next=${encodeURIComponent("/app/chat")}`;
const ADDRESS = /^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i;

/** Kept in this browser. Pictures are big, so when there's no room for them the words are kept without. */
function keep(s: Omit<Saved, "at">) {
  const still = (p: Piece): Piece => (p.at === "working" ? { at: "stopped" } : p);
  const all = { ...s, msgs: s.msgs.slice(-MOST), pieces: Object.fromEntries(Object.entries(s.pieces).map(([k, p]) => [k, still(p)])) as Pieces };
  const light = { ...all, msgs: all.msgs.map((m) => (m.you !== undefined ? m : { ...m, bits: m.bits.map((b) => (b.k === "card" ? { ...b, picture: undefined, shut: b.card.kind === "picture" ? true : b.shut } : b)) })), pieces: Object.fromEntries(Object.entries(all.pieces).map(([k, p]) => [k, p.at === "ready" ? { ...p, pictures: [], chosen: -1 } : p])) as Pieces };
  for (const x of [all, light]) { try { localStorage.setItem(KEPT, JSON.stringify({ ...x, at: Date.now() })); return; } catch { /* too big: once more without the pictures */ } }
}
function kept(): Saved | null { try { const s = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Saved | null; return s && Array.isArray(s.msgs) ? s : null; } catch { return null; } }

/** What they asked for before we knew who it was for. It still has to be done. */
function waiting(msgs: Msg[]): string {
  const i = msgs.findLastIndex((m) => m.you === undefined && m.bits.some((b) => b.k === "card" && b.card.kind === "site" && !b.shut)), before = i > 0 ? msgs[i - 1] : undefined;
  return before?.you ?? "";
}
/** The question about the business, answered. */
const shut = (msgs: Msg[]): Msg[] => msgs.map((m) => (m.you !== undefined ? m : { ...m, bits: m.bits.map((b) => (b.k === "card" && b.card.kind === "site" ? { ...b, shut: true } : b)) }));

export default function Chat() {
  const [loaded, setLoaded] = useState(false), [site, setSite] = useState<Site | null>(null), [brand, setBrand] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]), [pieces, setPieces] = useState<Pieces>({}), [focus, setFocus] = useState<Key | null>(null), [typed, setTyped] = useState(""), [busy, setBusy] = useState(false);
  const [big, setBig] = useState<Key | null>(null), [sending, setSending] = useState<Key | null>(null), [asked, setAsked] = useState(false);
  const rooms = useRef(new Map<string, { room: Room; pages: Pages }>()), run = useRef<AbortController | null>(null), now = useRef({ msgs, pieces, focus, site, brand }), calm = useRef(false), later = useRef(new Map<string, { to: string; bits: Bit[] }>()), end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), low = useRef(true);
  const { pilot, load } = usePilot(), signedIn = !!pilot?.signedIn, accounts = useMemo(() => pilot?.accounts ?? [], [pilot]), live = pilot?.live ?? [];
  useEffect(() => { now.current = { msgs, pieces, focus, site, brand }; if (loaded && (msgs.length || site)) keep({ site, brand, msgs, pieces, focus }); }, [loaded, msgs, pieces, focus, site, brand]);

  const grow = useCallback((m: string, bit: Bit) => setMsgs((all) => all.map((x) => (x.id === m && x.you === undefined ? { ...x, bits: [...x.bits, bit] } : x))), []);
  const mark = useCallback((card: string, patch: Partial<Extract<Bit, { k: "card" }>>) => setMsgs((all) => all.map((m) => (m.you !== undefined ? m : { ...m, bits: m.bits.map((b) => (b.k === "card" && b.id === card ? { ...b, ...patch } : b)) }))), []);
  const change = useCallback((k: Key, patch: Partial<Ready>) => setPieces((all) => { const p = all[k]; return p?.at === "ready" ? { ...all, [k]: { ...p, ...patch } } : all; }), []);

  const again = useRef<(text: string, as?: { site?: Site; brand?: string; quiet?: boolean }) => Promise<void>>(async () => undefined);
  const say = useCallback(async (text: string, as?: { site?: Site; brand?: string; quiet?: boolean }) => {
    const said = text.trim(); if (!said) return;
    const me = id(), here = now.current, where = as?.site ?? here.site, called = as?.brand ?? here.brand, on = here.focus, piece = on ? here.pieces[on] : undefined;
    setTyped(""); setBusy(true); low.current = true;
    const before = where ? "" : waiting(here.msgs);
    setMsgs((all) => [...all, ...(as?.quiet ? [] : [{ id: id(), you: said }]), { id: me, bits: [] }]);
    // A web address on its own, before we have one, is the answer to "what's your website?".
    if (!where && ADDRESS.test(said)) {
      const s: Site = { url: said }; setSite(s); setBrand(""); setAsked(false); now.current = { ...now.current, site: s, brand: "" };
      if (before) { setMsgs((all) => shut(all.filter((m) => m.id !== me))); void again.current(before, { site: s, brand: "", quiet: true }); return; }
      grow(me, { k: "say", text: `Got it, ${nice(said)}. What should we do first?` }); setBusy(false); return;
    }

    const ctl = new AbortController(); run.current = ctl;
    let room: Room | null = null, at = "", was: Key | undefined;
    // What comes after the work is said after the work is seen: the windows type slower than the answer arrives.
    const put = (bit: Bit) => { if (at && room) { const l = later.current.get(at) ?? { to: me, bits: [] }; l.bits.push(bit); later.current.set(at, l); setPieces((p) => ({ ...p })); } else grow(me, bit); };
    const give = (e: ChatEvent) => {
      if (e.t === "say") put({ k: "say", text: e.text });
      else if (e.t === "error") put({ k: "oops", text: e.message, way: e.way });
      else if (e.t === "start") {
        room?.end(); at = id(); was = e.change && on ? on : undefined;
        const pages: Pages = new Map(); room = new Room(e.apps, pages, ctl.signal, calm.current); rooms.current.set(at, { room, pages });
        setPieces((p) => ({ ...p, ...Object.fromEntries(e.apps.map((a) => [key(at, a), { at: "working" } as Piece])) }));
        grow(me, { k: "room", id: at, apps: e.apps, was, text: was && piece?.at === "ready" ? piece.text : undefined });
      } else if (e.t === "wall") {
        if (e.e.t === "read" && e.e.brand) setBrand((b) => b || (e.e.t === "read" ? e.e.brand : b));
        if (e.e.t === "error") { grow(me, { k: "oops", text: e.e.message }); setPieces((p) => Object.fromEntries(Object.entries(p).filter(([k, x]) => !(k.startsWith(at) && x.at === "working"))) as Pieces); setMsgs((all) => all.map((m) => (m.you === undefined && m.id === me ? { ...m, bits: m.bits.filter((b) => !(b.k === "room" && b.id === at)) } : m))); }
        room?.give(e.e);
      } else {
        const c = e.card; if (c.kind === "site") setAsked(true);
        put({ k: "card", id: id(), card: c, on: c.kind === "send" ? (at && room?.apps.includes(c.app) ? key(at, c.app) : on ?? undefined) : c.kind === "picture" ? on ?? undefined : undefined });
      }
    };
    try {
      const ours = loadLocal(), mine = where?.url && ours?.url && nice(ours.url) === nice(where.url) ? ours.profile : null;
      const turns: Turn[] = here.msgs.slice(-8).flatMap((m): Turn[] => (m.you !== undefined ? [{ who: "you", text: m.you }] : [{ who: "populr", text: m.bits.flatMap((b) => (b.k === "say" ? [b.text] : b.k === "room" ? [`(made: ${b.apps.map((a) => { const p = here.pieces[key(b.id, a)]; return `${LOOKS[a].name}${p?.at === "ready" ? `, "${p.made.title}"` : ""}`; }).join("; ")})`] : [])).join(" ") }]));
      const about: Focus | undefined = on && piece?.at === "ready" ? { app: appOfKey(on), title: piece.made.title, text: piece.text, quote: piece.made.quote } : undefined;
      const avoid = Object.values(here.pieces).flatMap((p) => (p.at === "ready" ? [p.made.title] : [])).slice(-12);
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: said, ...(where ?? {}), brand: called || mine?.name, language: mine?.language, turns, focus: about, board: mine && ours?.board ? boardForChat(ours.board) : undefined, tz: zone(), avoid }), signal: ctl.signal });
      if (!res.ok || !res.body) { const d = await res.json().catch(() => null) as { hint?: string; error?: string } | null; grow(me, { k: "oops", text: d?.hint ?? "That didn't work on our side. Try again in a moment.", way: d?.error === "sign_in_required" ? "join" : undefined }); }
      else await readLines<ChatEvent>(res, give);
    } catch { if (!ctl.signal.aborted) grow(me, { k: "oops", text: "The connection dropped. Send it again." }); }
    finally { (room as Room | null)?.end(); if (run.current === ctl) { run.current = null; setBusy(false); } }
  }, [grow]);

  useEffect(() => { again.current = say; }, [say]);

  useEffect(() => {
    for (const [room, l] of later.current) if (!Object.entries(pieces).some(([k, p]) => k.startsWith(room) && p.at === "working")) { later.current.delete(room); for (const b of l.bits) grow(l.to, b); }
  }, [pieces, grow]);

  // Where they left off, and whatever they typed on another page to get here.
  useEffect(() => {
    calm.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const before = kept(), ours = loadLocal(), typedElsewhere = carried(), all = rooms.current;
    const theirs: Site | null = before?.site ?? (ours?.url ? { url: ours.url } : null), called = before?.site ? before.brand : ours?.profile?.name ?? "";
    if (before) { setMsgs(before.msgs); setPieces(before.pieces ?? {}); setFocus(before.focus ?? null); }
    setSite(theirs); setBrand(called); setLoaded(true);
    now.current = { msgs: before?.msgs ?? [], pieces: before?.pieces ?? {}, focus: before?.focus ?? null, site: theirs, brand: called };
    if (typedElsewhere) setTimeout(() => void say(typedElsewhere), 0);
    else if (!theirs) void loadState().then(({ saved }) => { if (saved?.url && !now.current.site) { setSite({ url: saved.url }); setBrand(saved.profile?.name ?? ""); } }).catch(() => undefined);
    return () => { run.current?.abort(); for (const r of all.values()) for (const p of r.pages.values()) if (p.shot) URL.revokeObjectURL(p.shot.image); };
  }, [say]);

  // Down with the newest thing, unless they have scrolled up to read.
  useEffect(() => { const on = () => { low.current = innerHeight + scrollY > document.documentElement.scrollHeight - 160; }; addEventListener("scroll", on, { passive: true }); return () => removeEventListener("scroll", on); }, []);
  /** Opening an old chat starts at its end. Only what arrives after that slides. */
  const opened = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    if (low.current) end.current?.scrollIntoView({ block: "end", behavior: calm.current || !opened.current ? "instant" : "smooth" });
    opened.current = true;
  }, [msgs, pieces, loaded]);
  useEffect(() => { const b = box.current; if (b) { b.style.height = "auto"; b.style.height = `${Math.min(b.scrollHeight, 180)}px`; } }, [typed]);

  const ready = useCallback((room: string, was: Key | undefined) => (app: App, p: Piece) => {
    const k = key(room, app);
    setPieces((all) => {
      const old = was ? all[was] : undefined;
      // The words changed and the picture didn't, so it comes along.
      return { ...all, [k]: p.at === "ready" && old?.at === "ready" ? { ...p, pictures: old.pictures, chosen: old.chosen, canDraw: old.canDraw } : p };
    });
    if (p.at === "ready") setFocus((f) => (f?.startsWith(room) ? f : k));
  }, []);

  const send = async (k: Key, app: App, when: number | null) => {
    const p = now.current.pieces[k], account = accounts.find((a) => a.platform === app);
    if (p?.at !== "ready" || !account) return;
    setSending(k);
    const { sent, key: next } = await sendPiece(p, app, account, when ? { at: when, tz: zone(), said: sayWhen(when, Date.now(), zone()) } : undefined);
    change(k, { sent, key: next }); setSending(null);
    if (sent.ok) void load();
  };
  const onSite = (card: string, s: Site) => {
    const called = s.words?.name ?? "", first = waiting(now.current.msgs);
    setSite(s); setBrand(called); setAsked(false); mark(card, { shut: true });
    now.current = { ...now.current, site: s, brand: called };
    if (first) void say(first, { site: s, brand: called, quiet: true });
  };
  const fresh = () => { run.current?.abort(); setBusy(false); setMsgs([]); setPieces({}); setFocus(null); setBig(null); setAsked(false); try { localStorage.removeItem(KEPT); } catch { /* nothing kept */ } box.current?.focus(); };

  const about = focus ? pieces[focus] : undefined, on = focus && about?.at === "ready" ? { k: focus, app: appOfKey(focus), p: about } : null, empty = loaded && !msgs.length, shown = big ? pieces[big] : undefined;
  const line = useMemo(() => (loaded ? loadLocal()?.board?.jobs?.find((j) => j.agent === "linkedin" || j.agent === "x")?.title : undefined), [loaded]);
  const starters = [
    "Write today's posts", line ? `Write a LinkedIn post: ${line}` : "Write a LinkedIn post about what we do best", "Draw a picture for our next post",
    "Find businesses that would buy from us, and email them", "Fix how Google shows our website", "Connect my accounts",
  ];
  const next = busy ? [] : on ? [
    ...(on.p.sent?.ok ? ["Write another one"] : accounts.some((a) => a.platform === on.app) ? ["Post it", "Schedule it for tomorrow at 9am"] : live.includes(on.app as never) ? [`Connect ${LOOKS[on.app].name}`] : []),
    ...(on.p.sent?.ok ? [] : ["Make it shorter", "Make it more personal"]), ...(postsTo(on.app) && !on.p.sent?.ok ? ["Make a picture for it"] : []), ...(on.app === "linkedin" ? [] : ["Turn it into a LinkedIn post"]),
  ].slice(0, 5) : msgs.length && site ? ["Write today's posts", "What should I do first?", "What's scheduled?"] : [];
  const place = site?.words ? site.words.name : site ? nice(site.url) : "";

  return (
    <div className="appui lv ct" data-empty={empty || undefined}>
      <div className="ct-top"><BackLink /><Logo />{msgs.length > 0 ? <button type="button" className="lv-link" onClick={fresh}>New chat</button> : <span />}</div>

      {empty && <header className="ct-hello"><h1>What should we get done?</h1><p>{site ? `Type it, and your agents do it for ${brand || place} while you watch.` : "Type it, and a team of agents does it while you watch."}</p></header>}

      {!empty && <div className="ct-log" role="log" aria-label="Your chat with Populr">
        {msgs.map((m, i) => m.you !== undefined ? <p key={m.id} className="ct-you">{m.you}</p> : (
          <div key={m.id} className="ct-them">
            {m.bits.map((b, n) => b.k === "say" ? <div key={n} className="ct-say">{b.text.split(/\n+/).map((p, j) => <p key={j} className={/^- /.test(p) ? "li" : undefined}>{p.replace(/^- /, "")}</p>)}</div>
              : b.k === "oops" ? <div key={n} className="lv-warn" role="alert"><p>{b.text}</p>{b.way === "join" && <div className="ct-acts"><a className="lv-btn" href={JOIN}>Create a free account</a></div>}</div>
              : b.k === "room" ? <div key={b.id} className="ct-room" data-n={Math.min(b.apps.length, 3)}>
                {b.apps.map((a, j) => { const k = key(b.id, a), p = pieces[k] ?? null, r = rooms.current.get(b.id); return (
                  <div key={a} className="ct-win" data-on={focus === k || undefined}>
                    <Tile app={a} go={j} feed={r?.room.feeds[a] ?? null} pages={r?.pages ?? NONE} piece={p} brand={brand} site={site?.words ? FROM_OWNER : site?.url ?? ""} posts={live.includes(a as never)} was={b.text} onReady={ready(b.id, b.was)} onOpen={() => (p?.at === "ready" ? setBig(k) : void say(`Write one for ${LOOKS[a].name}`))} />
                    {p?.at === "ready" && b.apps.length > 1 && <button type="button" className="ct-pick" aria-pressed={focus === k} onClick={() => { setFocus(k); box.current?.focus(); }}>{focus === k ? "You're talking about this one" : "Talk about this one"}</button>}
                  </div>); })}
              </div>
              : <div key={b.id}>{cardOf(b)}</div>)}
            {busy && i === msgs.length - 1 && !m.bits.length && <p className="ct-think" role="status"><i className="wl-spin" /> Working out what you need</p>}
          </div>
        ))}
        <div ref={end} className="ct-end" />
      </div>}

      <div className="ct-foot">
        {next.length > 0 && <div className="ct-chips">{next.map((c) => <button key={c} type="button" onClick={() => void say(c)}>{c}</button>)}</div>}
        <form className="ct-box" onSubmit={(e) => { e.preventDefault(); if (!busy) void say(typed); }}>
          {on && <p className="ct-about"><Mark app={on.app} /><span>{on.p.made.title}</span><button type="button" aria-label="Stop talking about this piece" onClick={() => setFocus(null)}>×</button></p>}
          <div>
            <label className="sr" htmlFor="ct-in">What should we do?</label>
            <textarea id="ct-in" ref={box} rows={1} value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={2_000} autoFocus
              placeholder={on ? "Change it, post it, or ask for more" : asked ? "Your website, or anything else" : empty ? "Write a LinkedIn post about our new price, and post it tomorrow at 9" : "What should we do next?"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) void say(typed); } }} />
            {busy ? <button type="button" className="ct-go" onClick={() => { run.current?.abort(); run.current = null; setBusy(false); setPieces((all) => Object.fromEntries(Object.entries(all).map(([k, p]) => [k, p.at === "working" ? { at: "stopped" } : p])) as Pieces); }} aria-label="Stop"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" /></svg></button>
              : <button className="ct-go" disabled={!typed.trim()} aria-label="Send"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 16V4M4.8 9.2 10 4l5.2 5.2" /></svg></button>}
          </div>
        </form>
        <p className="ct-apps">
          {place && <span>For <b>{place}</b> <button type="button" onClick={() => { setSite(null); setBrand(""); setFocus(null); setAsked(true); const c = id(); setMsgs((all) => [...all, { id: id(), bits: [{ k: "say", text: "Which business is this for?" }, { k: "card", id: c, card: { kind: "site" } }] }]); }}>Change</button></span>}
          {pilot && <span>{accounts.length ? <>Connected {accounts.map((a) => <Mark key={a.id} app={a.platform} />)}</> : <i className="ct-none">No accounts connected</i>} {POSTING_APPS.some((a) => live.includes(a) && !accounts.some((x) => x.platform === a)) && <button type="button" onClick={() => void say("Connect my accounts")}>Connect{accounts.length ? " more" : " accounts"}</button>}</span>}
        </p>
        {empty && <div className="ct-start">{starters.map((s) => <button key={s} type="button" onClick={() => void say(s)}>{s}</button>)}</div>}
      </div>

      {big && shown?.at === "ready" && <Big key={big} app={appOfKey(big)} piece={shown} brand={brand} site={site?.words ? FROM_OWNER : site?.url ?? ""} account={accounts.find((a) => a.platform === appOfKey(big))} live={live.includes(appOfKey(big) as never)} busy={sending === big} onChange={(p) => change(big, p)} onSend={() => void send(big, appOfKey(big), null)} onAgain={() => { const a = appOfKey(big); setBig(null); setFocus(null); now.current.focus = null; void say(a === "google" ? "Fix something else about how Google shows our website" : `Write a different one for ${LOOKS[a].name}`); }} onClose={() => setBig(null)} />}
    </div>
  );

  function cardOf(b: Extract<Bit, { k: "card" }>) {
    const c = b.card, p = b.on ? pieces[b.on] : undefined, piece = p?.at === "ready" ? p : undefined;
    if (c.kind === "connect") return <Connect apps={c.apps} signedIn={signedIn} accounts={accounts} />;
    if (c.kind === "send") return <Send app={c.app} at={c.at} piece={piece} account={accounts.find((a) => a.platform === c.app)} busy={sending === b.on} onSend={() => b.on && void send(b.on, c.app, c.at)} onOpen={() => b.on && setBig(b.on)} />;
    if (c.kind === "picture") return b.shut && !b.picture ? <p className="ct-gone">A picture was here. Ask for it again and I&apos;ll make a new one.</p> : <Painter app={c.app} show={c.show} line={c.line} brand={brand} site={site?.words ? FROM_OWNER : site?.url ?? ""} signedIn={signedIn} fits={piece} was={b.picture} onDone={(x) => mark(b.id, { picture: x })} onUse={(x) => { if (b.on && piece) { const rest = piece.pictures.filter((y) => y.kind !== x.kind); change(b.on, { pictures: [...rest, x], chosen: rest.length }); } }} />;
    if (c.kind === "posts") return <Posts signedIn={signedIn} nextAt={pilot?.plan?.on ? pilot.plan.nextAt : null} />;
    if (c.kind === "news") return <Research question={c.question} brand={brand} was={b.news} onDone={(x) => mark(b.id, { news: x })} />;
    if (c.kind === "find") return <div className="ct-card"><div className="ct-acts"><a className="lv-btn" href={`/studio/outreach?find=${encodeURIComponent(c.search)}`}>Email {c.search}</a></div></div>;
    if (c.kind === "link") return <div className="ct-card"><div className="ct-acts"><a className="lv-btn" href={c.href.startsWith("/api/slack") ? `${c.href}?tz=${encodeURIComponent(zone())}` : c.href}>{c.label}</a></div></div>;
    return b.shut ? null : <WhichSite onSite={(s) => onSite(b.id, s)} />;
  }
}
const NONE: Pages = new Map();
