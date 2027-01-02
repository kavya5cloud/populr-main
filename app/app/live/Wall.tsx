"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BackLink from "@/app/components/BackLink";
import { Logo } from "@/app/components/home/Mark";
import { APPS, type App, type WallEvent } from "@/lib/live/types";
import type { SocialPlatform } from "@/lib/social/types";
import { loadLocal, workspaceId } from "@/lib/store";
import { FROM_OWNER } from "@/lib/work/types";
import Autopilot, { JOIN, usePilot } from "./Autopilot";
import Big from "./Big";
import { LOOKS, nice, told } from "./apps";
import { asFile, Feed, type Piece, type Ready, type Sent } from "./feed";
import Tile, { type Pages } from "./Tile";

// Every app at once: one website, eight windows, one button. The wall asks the server once and
// hands each window what is meant for it. It also holds what each one made, so the button sends
// exactly what is on the screen.
//
// Someone who typed their website on the home page finds it already working. Someone without a
// website describes the business, and the same agents work from that.

type Pieces = Partial<Record<App, Piece>>;
/** What the owner of a business with no website says about it. */
type Words = { name: string; about: string };
type Kept = { at: number; url: string; brand: string; pieces: Pieces; words?: Words; /** Made before they had an account, and not in it yet. */ loose?: boolean };
type Problem = { text: string; /** What would get them past it. */ way?: "join" | "tell" };
const KEPT = "populr-wall", HOURS_6 = 6 * 3_600_000;
/** What the drafts call each app. The rest are kept as plain words. */
const DRAFT_FOR: Partial<Record<App, SocialPlatform>> = { linkedin: "linkedin", x: "x", instagram: "instagram_business", facebook: "facebook_pages" };
/** Puts the words of each finished piece in their account's drafts. Says how many got there. */
async function toDrafts(pieces: Pieces): Promise<number> {
  let n = 0;
  for (const a of APPS) {
    const p = pieces[a];
    if (p?.at !== "ready") continue;
    const text = [p.text, p.made.work.paste].filter(Boolean).join("\n\n");
    const r = await fetch("/api/social/drafts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wsid: workspaceId(), title: `${LOOKS[a].name}: ${p.made.title}`, platforms: DRAFT_FOR[a] ? [DRAFT_FOR[a]] : [], content: { text } }) }).catch(() => null);
    if (r?.ok) n++;
  }
  return n;
}
const FAILED = "The connection dropped before this one finished.";
const NOTHING: Words = { name: "", about: "" };
/** These pages can't be read by anyone who isn't logged in there. */
const PROFILE = /^(?:https?:\/\/)?(?:[a-z]+\.)?(instagram\.com|facebook\.com|fb\.com|linkedin\.com|twitter\.com|x\.com|youtube\.com|wa\.me|t\.me)(?:\/@?([\w.-]+))?|^@([\w.]+)$/i;

/** Signing up or connecting LinkedIn leaves the page. What was made should still be here after. */
function keep(k: Omit<Kept, "at">) {
  const bare = (p: Pieces): Pieces => Object.fromEntries(Object.entries(p).map(([a, x]) => [a, x.at === "ready" ? { ...x, pictures: x.pictures.filter((c) => c.kind !== "site"), chosen: Math.min(x.chosen, 0) } : x]));
  for (const pieces of [k.pieces, bare(k.pieces)]) { try { sessionStorage.setItem(KEPT, JSON.stringify({ ...k, pieces, at: Date.now() })); return; } catch { /* too big: try again without the page's photographs */ } }
}
function kept(): Kept | null { try { const k = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as Kept | null; return k && Date.now() - k.at < HOURS_6 ? k : null; } catch { return null; } }

export default function Wall() {
  const [url, setUrl] = useState(""), [site, setSite] = useState(""), [brand, setBrand] = useState(""), [problem, setProblem] = useState<Problem | null>(null);
  /** The description form, or null while they are giving a website. */
  const [words, setWords] = useState<Words | null>(null);
  const [feeds, setFeeds] = useState<Partial<Record<App, Feed>>>({}), [pieces, setPieces] = useState<Pieces>({}), [big, setBig] = useState<App | null>(null), [sending, setSending] = useState<App | null>(null), [saved, setSaved] = useState(0);
  const pages = useRef<Pages>(new Map()), runs = useRef(new Map<App, AbortController>()), had = useRef<string[]>([]), latest = useRef(pieces), calm = useRef(false), from = useRef<Words | undefined>(undefined), site_ = useRef(""), loose = useRef(false);
  const pilot = usePilot(), member = pilot.pilot?.signedIn;
  const working = APPS.some((a) => pieces[a]?.at === "working"), made = APPS.filter((a) => pieces[a]?.at === "ready" || pieces[a]?.at === "pass").length, started = Object.keys(pieces).length > 0, ready = APPS.some((a) => pieces[a]?.at === "ready");

  const put = useCallback((app: App, p: Piece) => setPieces((all) => ({ ...all, [app]: p })), []);
  useEffect(() => { latest.current = pieces; if (started && !working) keep({ url: site, brand, pieces, words: from.current, loose: loose.current }); }, [pieces, started, working, site, brand]);
  // Somebody with no account was told that making one saves this. Here they are with one.
  useEffect(() => {
    if (member === false) loose.current = true;
    if (!member || !loose.current) return;
    loose.current = false;
    void toDrafts(latest.current).then((n) => { setSaved(n); if (!n) loose.current = true; else setPieces((p) => ({ ...p })); });
  }, [member]);

  const stop = useCallback(() => {
    for (const r of runs.current.values()) r.abort();
    setPieces((all) => Object.fromEntries(Object.entries(all).map(([a, p]) => [a, p.at === "working" ? { at: "stopped" } : p])));
  }, []);

  const begin = useCallback(async (where: string, apps: readonly App[], extra: { insist?: boolean; avoid?: string[] } = {}) => {
    const run = new AbortController(), mine = Object.fromEntries(apps.map((a) => [a, new Feed(a, run.signal)])) as Partial<Record<App, Feed>>, each = Object.values(mine);
    for (const a of apps) { runs.current.get(a)?.abort(); runs.current.set(a, run); }
    if (calm.current) for (const f of each) f.hurry();
    setProblem(null); setFeeds((f) => ({ ...f, ...mine })); setPieces((p) => ({ ...p, ...Object.fromEntries(apps.map((a) => [a, { at: "working" } as Piece])) }));

    const over = new Set<App>();
    let first = true, way: Problem["way"] = from.current ? undefined : "tell";
    const give = (e: WallEvent) => {
      if ("app" in e) { if (e.t === "done" || e.t === "pass" || e.t === "fail") over.add(e.app); if (e.t === "done") had.current = [...had.current, e.made.title].slice(-16); mine[e.app]?.push(e); return; }
      if (e.t === "error") {
        // Nobody could start, so it's said once, above them all.
        run.abort(); for (const a of apps) over.add(a);
        setProblem({ text: e.message, way }); setPieces((p) => { const q = { ...p }; for (const a of apps) if (q[a]?.at === "working") delete q[a]; return q; }); return;
      }
      if (e.t === "read") setBrand(e.brand);
      if (e.t === "page" || e.t === "words") {
        const at = e.t === "page" ? e.shot.url : e.url;
        pages.current.set(at, e.t === "page" ? { url: at, title: e.shot.title, shot: { ...e.shot, image: asFile(e.shot.image) } } : { url: at, title: e.title, lines: e.lines });
        // The rest were opened for one window, which turns to them when it gets there.
        if (!first) return;
        first = false;
      }
      for (const f of each) f.push(e);
    };
    try {
      const saved = loadLocal(), ours = saved?.url && nice(saved.url) === nice(where) ? saved.profile : undefined;
      const res = await fetch("/api/live/wall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(from.current ? { words: from.current } : { url: where, brand: ours?.name, language: ours?.language }), apps, ...extra }), signal: run.signal });
      if (!res.ok || !res.body) { const d = await res.json().catch(() => null) as { hint?: string; error?: string } | null; way = d?.error === "sign_in_required" ? "join" : undefined; give({ t: "error", message: d?.hint ?? "That didn't work on our side. Try again in a moment." }); return; }
      const reader = res.body.getReader(), decoder = new TextDecoder();
      for (let rest = ""; ;) {
        const { done, value } = await reader.read();
        rest += decoder.decode(value, { stream: !done });
        const lines = rest.split("\n"); rest = lines.pop() ?? "";
        for (const l of lines) if (l.trim()) give(JSON.parse(l) as WallEvent);
        if (done) break;
      }
    } catch { /* said below, in each window that was still waiting */ }
    finally { for (const a of apps) { if (!over.has(a) && !run.signal.aborted) mine[a]?.push({ t: "fail", app: a, message: FAILED }); mine[a]?.end(); } }
  }, []);

  const go = useCallback((typed: string, w: Words | null) => {
    const page = w ? null : typed.match(PROFILE);
    // A page they have instead of a website. Ask for the words, and keep the name they typed.
    if (page) { setWords({ name: page[2] ?? page[3] ?? "", about: "" }); setProblem({ text: "Populr can't read a page like that from outside. Say what you do in your own words, and the agents will work from it." }); return; }
    const where = w ? FROM_OWNER : typed, before = site_.current;
    for (const p of pages.current.values()) if (p.shot) URL.revokeObjectURL(p.shot.image);
    pages.current = new Map(); setBig(null); if (w || nice(where) !== nice(before)) { setBrand(w?.name ?? ""); had.current = []; }
    from.current = w ?? undefined; site_.current = where;
    setSite(where); void begin(where, APPS, { avoid: had.current });
  }, [begin]);

  useEffect(() => {
    calm.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const q = new URLSearchParams(location.search), asked = q.get("url")?.trim(), before = kept(), all = runs.current;
    let soon: ReturnType<typeof setTimeout> | undefined;
    if (before && (!asked || nice(asked) === nice(before.url))) {
      loose.current = !!before.loose; from.current = before.words; if (before.words) setWords(before.words); else setUrl(nice(before.url));
      site_.current = before.url; setSite(before.url); setBrand(before.brand); setPieces(before.pieces);
    } else if (asked) { setUrl(nice(asked)); soon = setTimeout(() => go(asked, null), 0); }
    else if (q.has("describe")) setWords(NOTHING);
    else setUrl(nice(loadLocal()?.url ?? ""));
    return () => { clearTimeout(soon); for (const r of all.values()) r.abort(); };
  }, [go]);

  const start = (e: React.FormEvent) => { e.preventDefault(); if (words ? words.name.trim() && words.about.trim() : url.trim()) go(url.trim(), words); };
  const again = (app: App, insist?: boolean) => { setBig(null); void begin(site, [app], { insist: true, avoid: insist ? [] : had.current }); };
  /** A finished piece opens. One that passed or failed has another go. */
  const open = (app: App) => { if (pieces[app]?.at === "ready") setBig(app); else again(app, true); };
  const change = (app: App, patch: Partial<Ready>) => setPieces((all) => { const p = all[app]; return p?.at === "ready" ? { ...all, [app]: { ...p, ...patch } } : all; });

  /** Sends one piece, as it is on the screen now. Pressed twice, it is still one post. */
  const send = async (app: App): Promise<Sent> => {
    const p = latest.current[app], account = pilot.pilot?.accounts.find((a) => a.platform === app), name = LOOKS[app].name;
    if (p?.at !== "ready" || !account) return { ok: false, text: `Connect ${name} first.` };
    const picture = app === "x" || p.chosen < 0 ? undefined : p.pictures[p.chosen];
    setSending(app);
    let sent: Sent, key = p.key;
    try {
      const r = await fetch("/api/live/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: account.id, text: p.text, picture: picture?.image, alt: picture?.alt, idempotencyKey: p.key, wsid: workspaceId() }) });
      const d = (await r.json().catch(() => null)) as { ok?: boolean; state?: string; permalink?: string; hint?: string } | null;
      if (d?.ok) sent = { ok: true, text: `It's on ${name}.`, link: d.permalink ?? undefined };
      else if (d?.state === "queued" || d?.state === "scheduled") sent = { ok: true, text: `${name} is busy. Populr will try again by itself in a few minutes.` };
      else { if (d) key = crypto.randomUUID(); sent = { ok: false, text: d?.hint ?? `${name} didn't answer. Look there before you press it again.` }; }
    } catch { sent = { ok: false, text: `The connection dropped. Look at ${name} before you press it again.` }; }
    change(app, { sent, key }); setSending(null);
    return sent;
  };

  const shown = big ? pieces[big] : undefined;
  return (
    <div className="appui lv">
      <div className="lv-in">
        <div className="asst-top"><BackLink /><Logo /></div>
        <header className="lv-head" data-busy={working || undefined}>
          <h1>{working ? `Working on ${told(site) ? brand : nice(site)}` : ready ? "Today's marketing is ready to read" : words ? "Tell them about your business" : "Watch your marketing team work"}</h1>
          <form className="lv-form" onSubmit={start}>
            {words ? <>
              <label htmlFor="lv-name">Your business&apos;s name</label>
              <input id="lv-name" value={words.name} onChange={(e) => setWords({ ...words, name: e.target.value })} maxLength={60} autoComplete="organization" />
              <label htmlFor="lv-about">What do you sell, who buys it, and what do people like about it?</label>
              <textarea id="lv-about" value={words.about} onChange={(e) => setWords({ ...words, about: e.target.value })} maxLength={1_500} rows={4} placeholder="Two or three sentences. Prices, places and names help the most." />
            </> : <label htmlFor="lv-url">Your website</label>}
            <div>
              {!words && <input id="lv-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourwebsite.com" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />}
              <button className="lv-btn" disabled={(words ? !words.name.trim() || !words.about.trim() : !url.trim()) || working}>{started ? "Start again" : "Start the agents"}</button>
            </div>
            {!working && <button type="button" className="lv-link" onClick={() => { setProblem(null); setWords(words ? null : NOTHING); }}>{words ? "I have a website" : "No website? Describe your business"}</button>}
          </form>
        </header>
        {problem && <div className="lv-warn" role="alert"><p>{problem.text}</p>
          {problem.way === "join" && <div className="lv-more"><a className="lv-btn" href={JOIN}>Create a free account</a></div>}
          {problem.way === "tell" && !words && <div className="lv-more"><button type="button" className="lv-btn quiet" onClick={() => { setProblem(null); setWords(NOTHING); }}>Describe your business instead</button></div>}
        </div>}
        {saved > 0 && <p className="lv-ok" role="status">{saved === 1 ? "What you made is" : `All ${saved} pieces you made are`} in <a href="/studio/social">your drafts</a>.</p>}
      </div>
      <div className="wl-room">
        <Autopilot pieces={pieces} working={working} made={made} site={site} brand={brand} {...pilot} send={send} onOpen={open} onHurry={() => { for (const f of Object.values(feeds)) f.hurry(); }} onStop={stop} />
        <div className="wl-grid">
          {APPS.map((a, i) => <Tile key={a} app={a} go={i} feed={feeds[a] ?? null} pages={pages.current} piece={pieces[a] ?? null} brand={brand} site={site} onReady={put} onOpen={open} />)}
        </div>
        {ready && !working && !told(site) && <section className="wl-next"><p><b>There&apos;s a plan for today too</b><span>Three things worth doing for {nice(site)}, and what to fix so Google and AI assistants can read it.</span></p><a className="lv-btn" href={`/app?url=${encodeURIComponent(nice(site))}`}>See my plan</a></section>}
      </div>
      {big && shown?.at === "ready" && <Big key={big} app={big} piece={shown} brand={brand} site={site} account={pilot.pilot?.accounts.find((a) => a.platform === big)} busy={sending === big} onChange={(p) => change(big, p)} onSend={() => void send(big)} onAgain={() => again(big)} onClose={() => setBig(null)} />}
    </div>
  );
}
