"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BackLink from "@/app/components/BackLink";
import { Logo } from "@/app/components/home/Mark";
import { APPS, type App, type WallEvent } from "@/lib/live/types";
import { loadLocal, workspaceId } from "@/lib/store";
import Autopilot, { usePilot } from "./Autopilot";
import Big from "./Big";
import { LOOKS, nice } from "./apps";
import { asFile, Feed, type Piece, type Ready, type Sent } from "./feed";
import Tile, { type Pages } from "./Tile";

// Every app at once: one website, eight windows, one button. The wall asks the server once and
// hands each window what is meant for it. It also holds what each one made, so the button sends
// exactly what is on the screen.

type Pieces = Partial<Record<App, Piece>>;
type Kept = { at: number; url: string; brand: string; pieces: Pieces };
const KEPT = "populr-wall", HOURS_6 = 6 * 3_600_000;
const FAILED = "The connection dropped before this one finished.";

/** Signing up or connecting LinkedIn leaves the page. What was made should still be here after. */
function keep(k: Omit<Kept, "at">) {
  const bare = (p: Pieces): Pieces => Object.fromEntries(Object.entries(p).map(([a, x]) => [a, x.at === "ready" ? { ...x, pictures: x.pictures.filter((c) => c.kind !== "site"), chosen: Math.min(x.chosen, 0) } : x]));
  for (const pieces of [k.pieces, bare(k.pieces)]) { try { sessionStorage.setItem(KEPT, JSON.stringify({ ...k, pieces, at: Date.now() })); return; } catch { /* too big: try again without the page's photographs */ } }
}
function kept(): Kept | null { try { const k = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as Kept | null; return k && Date.now() - k.at < HOURS_6 ? k : null; } catch { return null; } }

export default function Wall() {
  const [url, setUrl] = useState(""), [site, setSite] = useState(""), [brand, setBrand] = useState(""), [problem, setProblem] = useState("");
  const [feeds, setFeeds] = useState<Partial<Record<App, Feed>>>({}), [pieces, setPieces] = useState<Pieces>({}), [big, setBig] = useState<App | null>(null), [sending, setSending] = useState<App | null>(null);
  const pages = useRef<Pages>(new Map()), runs = useRef(new Map<App, AbortController>()), had = useRef<string[]>([]), latest = useRef(pieces), calm = useRef(false);
  const pilot = usePilot();
  const working = APPS.some((a) => pieces[a]?.at === "working"), made = APPS.filter((a) => pieces[a]?.at === "ready" || pieces[a]?.at === "pass").length, started = Object.keys(pieces).length > 0, ready = APPS.some((a) => pieces[a]?.at === "ready");

  const put = useCallback((app: App, p: Piece) => setPieces((all) => ({ ...all, [app]: p })), []);
  useEffect(() => { latest.current = pieces; if (started && !working) keep({ url: site, brand, pieces }); }, [pieces, started, working, site, brand]);

  const stop = useCallback(() => {
    for (const r of runs.current.values()) r.abort();
    setPieces((all) => Object.fromEntries(Object.entries(all).map(([a, p]) => [a, p.at === "working" ? { at: "stopped" } : p])));
  }, []);

  const begin = useCallback(async (where: string, apps: readonly App[], extra: { insist?: boolean; avoid?: string[] } = {}) => {
    const run = new AbortController(), mine = Object.fromEntries(apps.map((a) => [a, new Feed(a, run.signal)])) as Partial<Record<App, Feed>>, each = Object.values(mine);
    for (const a of apps) { runs.current.get(a)?.abort(); runs.current.set(a, run); }
    if (calm.current) for (const f of each) f.hurry();
    setProblem(""); setFeeds((f) => ({ ...f, ...mine })); setPieces((p) => ({ ...p, ...Object.fromEntries(apps.map((a) => [a, { at: "working" } as Piece])) }));

    const over = new Set<App>();
    let first = true;
    const give = (e: WallEvent) => {
      if ("app" in e) { if (e.t === "done" || e.t === "pass" || e.t === "fail") over.add(e.app); if (e.t === "done") had.current = [...had.current, e.made.title].slice(-16); mine[e.app]?.push(e); return; }
      if (e.t === "error") {
        // Nobody could start, so it's said once, above them all.
        run.abort(); for (const a of apps) over.add(a);
        setProblem(e.message); setPieces((p) => { const q = { ...p }; for (const a of apps) if (q[a]?.at === "working") delete q[a]; return q; }); return;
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
      const res = await fetch("/api/live/wall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: where, apps, brand: ours?.name, language: ours?.language, ...extra }), signal: run.signal });
      if (!res.ok || !res.body) { const d = await res.json().catch(() => null) as { hint?: string } | null; give({ t: "error", message: d?.hint ?? "That didn't work on our side. Try again in a moment." }); return; }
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

  useEffect(() => {
    calm.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const asked = new URLSearchParams(location.search).get("url"), before = kept(), all = runs.current;
    if (before && (!asked || nice(asked) === nice(before.url))) { setUrl(nice(before.url)); setSite(before.url); setBrand(before.brand); setPieces(before.pieces); }
    else setUrl(nice(asked ?? loadLocal()?.url ?? ""));
    return () => { for (const r of all.values()) r.abort(); };
  }, []);

  const start = (e: React.FormEvent) => {
    e.preventDefault(); const where = url.trim(); if (!where) return;
    for (const p of pages.current.values()) if (p.shot) URL.revokeObjectURL(p.shot.image);
    pages.current = new Map(); setBig(null); if (nice(where) !== nice(site)) { setBrand(""); had.current = []; }
    setSite(where); void begin(where, APPS, { avoid: had.current });
  };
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
        <header className="lv-head">
          <h1>{working ? `Working on ${nice(site)}` : ready ? "Today's marketing is ready to read" : "Watch your marketing team work"}</h1>
          <form className="lv-form" onSubmit={start}>
            <label htmlFor="lv-url">Your website</label>
            <div>
              <input id="lv-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourwebsite.com" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              <button className="lv-btn" disabled={!url.trim() || working}>{started ? "Start again" : "Start all eight"}</button>
            </div>
          </form>
        </header>
        {problem && <p className="lv-warn" role="alert">{problem}</p>}
      </div>
      <div className="wl-room">
        <Autopilot pieces={pieces} working={working} made={made} site={site} brand={brand} {...pilot} send={send} onOpen={open} onHurry={() => { for (const f of Object.values(feeds)) f.hurry(); }} onStop={stop} />
        <div className="wl-grid">
          {APPS.map((a, i) => <Tile key={a} app={a} go={i} feed={feeds[a] ?? null} pages={pages.current} piece={pieces[a] ?? null} brand={brand} site={site} onReady={put} onOpen={open} />)}
        </div>
      </div>
      {big && shown?.at === "ready" && <Big key={big} app={big} piece={shown} brand={brand} site={site} account={pilot.pilot?.accounts.find((a) => a.platform === big)} busy={sending === big} onChange={(p) => change(big, p)} onSend={() => void send(big)} onAgain={() => again(big)} onClose={() => setBig(null)} />}
    </div>
  );
}
