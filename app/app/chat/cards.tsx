"use client";

import { useEffect, useRef, useState } from "react";
import { sayWhen } from "@/lib/chat/when";
import { PLATFORM, type App, type Picture, type PostingApp } from "@/lib/live/types";
import { workspaceId } from "@/lib/store";
import type { Account } from "../live/Autopilot";
import { LOOKS, nice, told } from "../live/apps";
import type { Ready, Sent } from "../live/feed";

// The things in the chat you can press. Each says what it will do, and as whom, before it does it.

export const Mark = ({ app }: { app: App }) => <span className="wl-mark" style={{ "--c": LOOKS[app].colour } as React.CSSProperties}>{LOOKS[app].mark}</span>;
export const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
const join = (what: "signup" | "signin") => `/app?${what}=1&next=${encodeURIComponent("/app/chat")}`;

export function Connect({ apps, signedIn, accounts }: { apps: PostingApp[]; signedIn: boolean; accounts: Account[] }) {
  const [busy, setBusy] = useState(""), [note, setNote] = useState("");
  const go = async (app: PostingApp) => {
    const to = `/api/social/oauth/${PLATFORM[app]}/start?next=${encodeURIComponent("/app/chat")}`;
    setBusy(app); setNote("");
    try {
      // Asked first, so a refusal is a sentence here and not a page of its own.
      const r = await fetch(to, { redirect: "manual" });
      if (r.type === "opaqueredirect" || r.status === 0) { window.location.href = to; return; }
      const d = await r.json().catch(() => null) as { hint?: string } | null;
      setNote(r.status === 402 || r.status === 403 ? d?.hint ?? "That isn't open yet." : "That connection isn't available yet. Nothing is wrong on your side.");
    } catch { setNote("The connection dropped. Try again."); }
    setBusy("");
  };
  if (!signedIn) return <div className="ct-card"><p>An account comes first, so Populr knows whose posts these are. It&apos;s free, and this chat stays here.</p><div className="ct-acts"><a className="lv-btn" href={join("signup")}>Create a free account</a><a className="lv-btn quiet" href={join("signin")}>Log in</a></div></div>;
  return (
    <div className="ct-card">
      <ul className="ct-connect">{apps.map((a) => { const on = accounts.find((x) => x.platform === a); return <li key={a}><Mark app={a} /><b>{LOOKS[a].name}</b>{on ? <span className="ct-on">Connected as {on.handle}</span> : <button type="button" className="lv-btn quiet" disabled={!!busy} onClick={() => void go(a)}>{busy === a ? "Opening…" : "Connect"}</button>}</li>; })}</ul>
      {note && <p className="lv-warn" role="alert">{note}</p>}
    </div>
  );
}

/** What will go out, where, as whom and when. The press on this is the owner's yes. */
export function Send({ app, at, piece, account, busy, onSend, onOpen }: { app: App; at: number | null; piece?: Ready; account?: Account; busy: boolean; onSend: () => void; onOpen: () => void }) {
  const look = LOOKS[app], picture = piece && piece.chosen >= 0 ? piece.pictures[piece.chosen] : undefined, when = at ? sayWhen(at, Date.now(), zone()) : "";
  if (!piece) return <div className="ct-card ct-wait"><i className="wl-spin" /> Ready to send as soon as it&apos;s written.</div>;
  const over = piece.text.length > look.limit, bare = app === "instagram" && !picture, late = at !== null && at < Date.now() && !piece.sent?.ok, doubt = piece.made.work.confirm.length > 0;
  return (
    <div className="ct-card ct-send">
      <div className="ct-send-in">
        {picture && <img src={picture.image} alt="" />}
        <p>{piece.text}</p>
      </div>
      <p className="ct-to"><Mark app={app} /><span>{look.name}{account ? <> as <b>{account.handle}</b></> : ""}, {at ? when : "right now"}</span></p>
      {doubt && !piece.sent?.ok && <p className="lv-warn"><b>Is this true?</b> Nothing backs up: {piece.made.work.confirm.map((c) => `“${c}”`).join(", ")}</p>}
      {over && <p className="lv-warn">{look.name} takes {look.limit.toLocaleString("en")} characters and this is {piece.text.length.toLocaleString("en")}. Ask me to make it shorter.</p>}
      {bare && <p className="lv-warn">Instagram needs a picture with every post. Ask me for one, or open the piece and add your own.</p>}
      {late && <p className="lv-warn">That time has gone. Tell me another one.</p>}
      {piece.sent && <p className={piece.sent.ok ? "lv-ok" : "lv-warn"} role="status">{piece.sent.text} {piece.sent.link && <a href={piece.sent.link} target="_blank" rel="noopener noreferrer">See it</a>}</p>}
      {!piece.sent?.ok && <div className="ct-acts"><button type="button" className="lv-btn" disabled={busy || over || bare || late || !account} onClick={onSend}>{busy ? (at ? "Setting it…" : "Posting…") : at ? `Yes, post it ${when}` : "Yes, post it now"}</button><button type="button" className="lv-btn quiet" onClick={onOpen} disabled={busy}>Read it first</button></div>}
    </div>
  );
}

type Drawn = { at: "working" } | { at: "ready"; picture: Picture; note?: string } | { at: "failed"; why: string };

/** A picture, made while they look at it. */
export function Painter({ app, show, line, brand, site, signedIn, fits, was, onDone, onUse }: { app: App | null; show: string; line: string; brand: string; site: string; signedIn: boolean; /** The piece it could go on. */ fits?: Ready; was?: Picture; onDone: (p: Picture) => void; onUse: (p: Picture) => void }) {
  const [now, setNow] = useState<Drawn>(was ? { at: "ready", picture: was } : { at: "working" }), [used, setUsed] = useState(false), begun = useRef(!!was), done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  const make = async (words: string) => {
    setNow({ at: "working" }); setUsed(false);
    const ask = async (body: object) => { try { const r = await fetch("/api/live/picture", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brand, square: app === "instagram", ...body }) }); return await r.json() as { picture?: Picture; hint?: string; error?: string }; } catch { return { hint: "The connection dropped. Try again." } as { picture?: Picture; hint?: string; error?: string }; } };
    const onIt = { line: words, domain: told(site) ? "" : nice(site) };
    let got = await ask(words ? onIt : { show, title: fits?.made.title, text: fits?.text }), note = "";
    // Drawing can be off, used up or busy. Their own words on a picture always work.
    const own = fits?.pictures.find((p) => p.kind === "words"), quote = fits?.made.quote?.text;
    if (!got.picture && !words && (own || quote)) { note = `${got.hint ?? "The drawing didn't come out."} Here is one with your own words on it.`; got = own ? { picture: { kind: "words", image: own.image, alt: own.alt } } : await ask({ ...onIt, line: quote!.slice(0, 120) }); }
    if (got.picture) { setNow({ at: "ready", picture: got.picture, note }); done.current(got.picture); } else setNow({ at: "failed", why: got.error === "sign_in_required" ? "Drawing a picture takes a free account. Or tell me the words to put on one, and I'll make that now." : got.hint ?? "The picture didn't come out. Try again in a minute." });
  };
  useEffect(() => { if (!begun.current) { begun.current = true; void make(line); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (now.at === "working") return <div className="ct-pic" data-square={app === "instagram" || undefined} role="status"><div className="ct-paint"><span>{line ? "Setting your words" : "Drawing it"}</span></div></div>;
  if (now.at === "failed") return <div className="ct-card"><p>{now.why}</p><div className="ct-acts">{signedIn ? <button type="button" className="lv-btn quiet" onClick={() => void make(line)}>Try again</button> : <a className="lv-btn" href={join("signup")}>Create a free account</a>}</div></div>;
  const { picture } = now;
  return (
    <figure className="ct-pic" data-square={app === "instagram" || undefined}>
      <img src={picture.image} alt={picture.alt} />
      <figcaption>
        {now.note && <p>{now.note}</p>}
        {picture.kind === "ai" && <p>Drawn by AI. It isn&apos;t a photo of your business.</p>}
        <div className="ct-acts">
          {fits && !fits.sent?.ok && <button type="button" className="lv-btn" disabled={used} onClick={() => { onUse(picture); setUsed(true); }}>{used ? "It's on the post" : "Put it on the post"}</button>}
          <a className="lv-btn quiet" href={picture.image} download={`picture.${picture.image.startsWith("data:image/png") ? "png" : "jpg"}`}>Save</a>
          {picture.kind === "ai" && <button type="button" className="lv-btn quiet" onClick={() => void make(line)}>Draw another</button>}
        </div>
      </figcaption>
    </figure>
  );
}

type Row = { id: string; platform: string; text: string; at: number | null; state: string; link?: string; error?: string };
/** What is lined up and what went out, as it is this minute. */
export function Posts({ signedIn, nextAt }: { signedIn: boolean; nextAt: number | null }) {
  const [rows, setRows] = useState<{ next: Row[]; past: Row[] } | null>(null), [note, setNote] = useState("");
  const load = async () => {
    try {
      const d = await fetch(`/api/social/dashboard?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" }).then((r) => r.json()) as { ok?: boolean; calendar?: { id: string; platform: string; scheduledAt: number | null; text: string }[]; jobs?: { id: string; text: string }[]; history?: { id: string; jobId: string; platform: string; state: string; permalink: string | null; publishedAt: number | null; error: string | null }[] };
      if (!d.ok) throw new Error();
      setRows({ next: (d.calendar ?? []).map((c) => ({ id: c.id, platform: c.platform, text: c.text, at: c.scheduledAt, state: "scheduled" })).sort((x, y) => (x.at ?? 0) - (y.at ?? 0)),
        past: (d.history ?? []).slice(0, 5).map((h) => ({ id: h.id, platform: h.platform, text: d.jobs?.find((j) => j.id === h.jobId)?.text ?? "", at: h.publishedAt, state: h.state, link: h.permalink ?? undefined, error: h.error ?? undefined })) });
    } catch { setNote("That didn't load. Try again in a moment."); }
  };
  useEffect(() => { void load(); }, []);
  const cancel = async (id: string) => { const r = await fetch("/api/social/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: id, wsid: workspaceId() }) }).catch(() => null); if (r?.ok) void load(); else setNote("That one couldn't be stopped. It may already be going out."); };
  const app = (p: string) => (Object.keys(PLATFORM) as PostingApp[]).find((a) => PLATFORM[a] === p), when = (at: number | null) => (at ? sayWhen(at, Date.now(), zone()) : "");
  const line = (r: Row, end: React.ReactNode) => { const a = app(r.platform); return <li key={r.id}>{a && <Mark app={a} />}<span><b>{r.text || "A post"}</b><small>{r.state === "scheduled" ? when(r.at) : r.error ? `Didn't go out. ${r.error}` : r.at ? new Date(r.at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : ""}</small></span>{end}</li>; };
  return (
    <div className="ct-card">
      {!rows ? <p>{note || "Looking…"}</p> : <>
        {nextAt && <p>Your daily post goes out {when(nextAt)}.</p>}
        {rows.next.length > 0 ? <ul className="ct-posts">{rows.next.map((r) => line(r, <button type="button" className="lv-link" onClick={() => void cancel(r.id)}>Stop it</button>))}</ul> : !nextAt && <p>Nothing is lined up.{signedIn ? " Ask me for a post and a time, and it will be." : ""}</p>}
        {rows.past.length > 0 && <><h3>Lately</h3><ul className="ct-posts">{rows.past.map((r) => line(r, r.link ? <a className="lv-link" href={r.link} target="_blank" rel="noopener noreferrer">See it</a> : null))}</ul></>}
        {note && <p className="lv-warn" role="alert">{note}</p>}
      </>}
    </div>
  );
}

type Step = { id: string; agent: string; label: string; status: string; detail?: string };
type Source = { n: number; title: string; url: string; publisher?: string };
export type News = { text: string; sources: Source[] };

/** The research agents, out in the open: what they searched, what came back, and where it's from. */
export function Research({ question, brand, was, onDone }: { question: string; brand: string; was?: News; onDone: (n: News) => void }) {
  const [steps, setSteps] = useState<Step[]>([]), [news, setNews] = useState<News | null>(was ?? null), begun = useRef(!!was), done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    void (async () => {
      let sources: Source[] = [], text = "";
      try {
        const { loadLocal } = await import("@/lib/store"), { readLines } = await import("../live/feed"), saved = loadLocal();
        const r = await fetch("/api/agents/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wsid: workspaceId(), question, profile: { name: brand || saved?.profile?.name, oneLiner: saved?.profile?.oneLiner, audience: saved?.profile?.audience, competitors: saved?.competitors?.map((c) => c.n) } }) });
        if (!r.ok || !r.body) { const d = await r.json().catch(() => null) as { hint?: string } | null; throw new Error(d?.hint ?? ""); }
        await readLines<{ type: string; step?: Step; sources?: Source[]; text?: string }>(r, (e) => {
          if (e.type === "step" && e.step) { const s = e.step; setSteps((x) => [...x.filter((y) => y.id !== s.id), s]); }
          else if (e.type === "sources") sources = e.sources ?? []; else if (e.type === "answer") text = e.text ?? "";
        });
      } catch (e) { text = (e instanceof Error && e.message) || "The search didn't go through. Try again in a moment."; }
      const made = { text: text || "Nothing came back this time.", sources }; setNews(made); done.current(made);
    })();
  }, [question, brand]);
  return (
    <div className="ct-news">
      {!news && <ol className="ct-steps" role="status">{(steps.length ? steps : [{ id: "0", agent: "", label: "Starting the search", status: "running" } as Step]).map((s) => <li key={s.id} data-s={s.status}>{s.status === "running" ? <i className="wl-spin" /> : <i className="ct-dot" />}{s.label}{s.detail && <small> {s.detail}</small>}</li>)}</ol>}
      {news && <div className="ct-say">{news.text.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div>}
      {news && news.sources.length > 0 && <ol className="ct-sources">{news.sources.map((s) => <li key={s.n}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>{s.publisher && <small> {s.publisher}</small>}</li>)}</ol>}
    </div>
  );
}

export type Site = { url: string; words?: undefined } | { url?: undefined; words: { name: string; about: string } };
/** Who this is for. Asked once. */
export function WhichSite({ onSite }: { onSite: (s: Site) => void }) {
  const [url, setUrl] = useState(""), [words, setWords] = useState<{ name: string; about: string } | null>(null), [note, setNote] = useState("");
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (!words) { if (url.trim()) onSite({ url: url.trim() }); return; }
    if (words.name.trim().length < 2 || words.about.replace(/\s/g, "").length < 50) { setNote("Give the name and two or three sentences, so there is something real to work from."); return; }
    onSite({ words: { name: words.name.trim(), about: words.about.trim() } });
  };
  return (
    <form className="ct-card ct-site" onSubmit={go}>
      {words ? <>
        <label>Your business&apos;s name<input value={words.name} onChange={(e) => setWords({ ...words, name: e.target.value })} maxLength={60} autoFocus /></label>
        <label>What do you sell, who buys it, and what do people like about it?<textarea rows={4} value={words.about} onChange={(e) => setWords({ ...words, about: e.target.value })} maxLength={1_500} /></label>
      </> : <label>Your website<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourwebsite.com" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>}
      {note && <p className="lv-warn" role="alert">{note}</p>}
      <div className="ct-acts"><button className="lv-btn" disabled={words ? !words.name.trim() || !words.about.trim() : !url.trim()}>That&apos;s us</button><button type="button" className="lv-link" onClick={() => setWords(words ? null : { name: "", about: "" })}>{words ? "I have a website" : "We don't have a website"}</button></div>
    </form>
  );
}
