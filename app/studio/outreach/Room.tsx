"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Seen } from "@/lib/outreach/list";
import { again, gapsIn, INBOX_LABEL, letterOf, letterText, openIn, type Person, type Plan } from "@/lib/outreach/types";
import "./room.css";

// The sending room. On the left, everyone who gets an email. On the right, the email itself:
// written out in front of them, sent, and then the next one. What is typed is exactly what goes,
// to exactly the person named above it, and nothing starts until they press the button.

export type Went = "sent" | "gone" | "stop";
type State = "type" | "wait" | "send" | "sent" | "gone" | "over";
type Run = { rows: Person[]; at: number; state: State; until: number; done: Record<string, "sent" | "gone">; times: Record<string, number> };
/** Seconds between two emails, so they leave the way a person sends them. */
const PAUSE = [19_000, 32_000], DEMO_PAUSE = [5_200, 6_400];
export const who = (p: Pick<Person, "name" | "host">) => p.name || p.host;
const n = (c: number, one: string, many = `${one}s`) => `${c} ${c === 1 ? one : many}`;
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** What this person gets this time: the first email, or the second and last one. */
function emailFor(plan: Plan, p: Person, second: boolean) {
  const whole = letterText(plan, p), l = letterOf(whole);
  return { subject: second ? again(l.subject) : l.subject, body: second ? l.second : l.first, whole, gap: gapsIn(whole)[0] };
}

export default function Room({ plan, people, second = false, canSend, from, seen = [], busy, trouble, demo = false, send, edit, skip, byHand, connect }: {
  plan: Plan; people: Person[]; /** These have had one, and this is the second. */ second?: boolean; canSend: number;
  /** The mailbox it goes out from. Null until one is connected. */ from: string | null;
  /** Websites being opened right now. */ seen?: Seen[]; busy?: boolean; trouble?: string;
  /** Made-up people, and nothing is sent. */ demo?: boolean;
  send: (id: string) => Promise<Went>; edit?: (id: string, email: string, text: string) => Promise<boolean>; skip?: (id: string) => void; byHand?: (id: string) => void; connect?: () => void;
}) {
  const [pick, setPick] = useState<string | null>(null), [typed, setTyped] = useState(-1), [run, setRun] = useState<Run | null>(null), [asking, setAsking] = useState(false), [left, setLeft] = useState(0);
  const [cursor, setCursor] = useState({ x: 60, y: 90, on: false, press: false }), [editing, setEditing] = useState<{ email: string; text: string } | null>(null), [opened, setOpened] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null), box = useRef<HTMLDivElement>(null), button = useRef<HTMLSpanElement>(null), page = useRef<HTMLDivElement>(null), queue = useRef<HTMLOListElement>(null), go = useRef(send);
  useEffect(() => { go.current = send; });

  const going = !!run && run.state !== "over", unwritten = people.filter((p) => p.stage === "found"), mine = people.filter((p) => p.stage !== "found");
  const rows = run ? run.rows : mine, sendable = mine.filter((p) => p.email && !emailFor(plan, p, second).gap), batch = Math.min(sendable.length, canSend);
  const shown = (going ? run.rows[run.at] : rows.find((p) => p.id === pick)) ?? rows[0] ?? null, letter = shown && emailFor(plan, shown, second);
  const sent = run ? Object.values(run.done).filter((x) => x === "sent").length : 0;

  const begin = useCallback(async () => {
    const list = sendable.slice(0, canSend);
    if (!list.length) return;
    const ctl = new AbortController(), { signal } = ctl, calm = matchMedia("(prefers-reduced-motion: reduce)").matches, [lo, hi] = demo ? DEMO_PAUSE : PAUSE;
    stop.current?.abort(); stop.current = ctl; setAsking(false); setEditing(null); setOpened(null);
    const sleep = (ms: number) => new Promise<void>((ok) => { if (signal.aborted || ms <= 0) return ok(); const t = setTimeout(end, ms); function end() { clearTimeout(t); signal.removeEventListener("abort", end); ok(); } signal.addEventListener("abort", end, { once: true }); });
    const type = (body: string, ms: number) => new Promise<void>((ok) => {
      const t0 = performance.now(), step = () => { if (signal.aborted) return ok(); const k = Math.min(1, (performance.now() - t0) / ms); setTyped(Math.round(body.length * k)); const el = page.current; if (el) el.scrollTop = el.scrollHeight; if (k < 1) setTimeout(step, 34); else ok(); };
      step();
    });
    let last = 0;
    const done: Run["done"] = {}, times: Run["times"] = {}, put = (at: number, state: State, until = 0) => setRun({ rows: list, at, state, until, done: { ...done }, times: { ...times } });
    for (let i = 0; i < list.length && !signal.aborted; i++) {
      const p = list[i], { body } = emailFor(plan, p, second), due = last ? last + lo + Math.random() * (hi - lo) : 0;
      setTyped(calm ? -1 : 0); setCursor({ x: 70, y: 120, on: !calm, press: false }); put(i, "type");
      await sleep(calm ? 400 : 350);
      if (!calm) await type(body, Math.min(demo ? 3_600 : 7_500, 1_200 + body.length * 11));
      if (signal.aborted) break;
      setTyped(-1);
      if (due > Date.now()) { put(i, "wait", due); await sleep(due - Date.now()); }
      if (signal.aborted) break;
      const b = button.current?.getBoundingClientRect(), r = box.current?.getBoundingClientRect();
      if (b && r && !calm) { setCursor({ x: b.left - r.left + b.width * 0.55, y: b.top - r.top + b.height * 0.55, on: true, press: false }); await sleep(620); if (signal.aborted) break; setCursor((c) => ({ ...c, press: true })); await sleep(140); setCursor((c) => ({ ...c, press: false })); }
      if (signal.aborted) break;
      put(i, "send");
      const went = await go.current(p.id);
      last = Date.now();
      if (went === "stop") break;
      done[p.id] = went; times[p.id] = last; put(i, went);
      // Only the list moves. Asking the row to come into view would drag the whole page with it.
      const ol = queue.current, row = ol?.querySelector<HTMLElement>(`[data-id="${p.id}"]`);
      if (ol && row) ol.scrollTo({ top: row.offsetTop - ol.offsetTop - row.offsetHeight, behavior: calm ? "auto" : "smooth" });
      await sleep(went === "sent" ? 1_250 : 700);
    }
    setTyped(-1); setCursor((c) => ({ ...c, on: false })); put(Math.max(0, list.findIndex((p) => !done[p.id])), "over");
  }, [sendable, canSend, demo, plan, second]);

  useEffect(() => () => stop.current?.abort(), []);
  // The example plays by itself, and starts again a little after it ends.
  const played = useRef(false);
  useEffect(() => {
    if (!demo || (run && run.state !== "over")) return;
    const t = setTimeout(() => void begin(), played.current ? 4_000 : 700); played.current = true;
    return () => clearTimeout(t);
  }, [demo, run, begin]);
  // Leaving would stop it halfway. Nothing is lost, but they should know.
  useEffect(() => { if (!going || demo) return; const ask = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", ask); return () => removeEventListener("beforeunload", ask); }, [going, demo]);
  useEffect(() => { if (run?.state !== "wait") return; const tick = () => setLeft(Math.max(0, Math.ceil((run.until - Date.now()) / 1_000))); tick(); const t = setInterval(tick, 250); return () => clearInterval(t); }, [run]);

  const opening = seen.filter((s) => s.t === "open" && !seen.some((x) => x.t !== "open" && x.host === s.host)), out = seen.filter((s): s is Extract<Seen, { t: "left" }> => s.t === "left"), got = seen.filter((s): s is Extract<Seen, { t: "got" }> => s.t === "got" && !people.some((p) => p.host === s.host));
  const looking = seen.length > 0 && !rows.length, over = run?.state === "over";
  const title = going ? `${sent} of ${run.rows.length} sent` : over ? (sent ? `${n(sent, "email")} sent` : "Nothing sent") : opening.length ? "Reading their websites" : unwritten.length && busy ? "Writing to each one" : second ? `${n(mine.length, "business", "businesses")} to write to again` : mine.length ? `${n(mine.length, "email")} ready` : "Nobody on the list yet";
  const under = asking ? `They go one at a time from ${from}, about half a minute apart. Keep this page open, and stop whenever you like.`
    : going ? (run.state === "wait" ? `The next one goes in ${left} ${left === 1 ? "second" : "seconds"}.` : run.state === "send" ? `Sending to ${who(run.rows[run.at])}.` : run.state === "sent" ? `Sent to ${who(run.rows[run.at])}.` : run.state === "gone" ? `${who(run.rows[run.at])}'s address doesn't exist, so they're off your list.` : `Writing to ${who(run.rows[run.at])}.`)
    : over ? (demo ? "Starting again." : second ? "That was the last one they get, unless they answer." : sent ? `Answers come to ${from}. If one hasn't come in four days, the second email waits for you here.` : "")
    : opening.length ? "What they do, and whether they have an address for the public." : second ? "Four days without an answer. This is the last email they get." : mine.length ? "Each one is different. Read a few before they go." : "";

  const save = async () => { if (editing && shown && await edit?.(shown.id, editing.email, editing.text)) setEditing(null); };
  const choose = (id: string) => { if (going) return; setPick(id); setEditing(null); setOpened(null); };
  return (
    <section className="sr-room" aria-label={second ? "Second emails" : "Emails going out"} data-going={going || undefined}>
      <header>
        <div><h2>{title}</h2><p role="status">{under}</p></div>
        <div className="sr-acts">
          {demo ? <span className="sr-eg">An example. Nothing here is real or sent.</span>
            : going ? <button type="button" className="sr-main" onClick={() => stop.current?.abort()}>Stop</button>
            : asking ? <><button type="button" className="sr-main" onClick={() => void begin()}>Start sending</button><button type="button" className="sr-side" onClick={() => setAsking(false)}>Not yet</button></>
            : over ? <button type="button" className="sr-main" onClick={() => { setRun(null); setPick(null); }}>{mine.length ? "Show the rest" : "Done"}</button>
            : mine.length > 0 && (from ? <button type="button" className="sr-main" disabled={!batch || busy} onClick={() => setAsking(true)}>{batch ? batch === 1 && mine.length === 1 ? "Send it" : `Send ${batch === mine.length ? "all " : ""}${batch}` : canSend ? "Fill the gaps first" : "Enough for today"}</button>
              : connect && <button type="button" className="sr-main" onClick={connect}>{mine.length > 1 ? "Send them all from here" : "Send it from here"}</button>)}
        </div>
      </header>
      {run && <div className="sr-bar" role="progressbar" aria-label="Sent so far" aria-valuemin={0} aria-valuemax={run.rows.length} aria-valuenow={Object.keys(run.done).length}><i style={{ width: `${(Object.keys(run.done).length / run.rows.length) * 100}%` }} /></div>}
      {trouble && <p className="sr-trouble" role="alert">{trouble}</p>}

      <div className="sr-two">
        <ol className="sr-queue" ref={queue}>
          {rows.map((p, i) => {
            const state = run?.done[p.id] ?? (going && run.at === i ? "now" : "ready"), gap = emailFor(plan, p, second).gap;
            return (
              <li key={p.id} data-id={p.id} data-s={state} data-on={shown?.id === p.id || undefined}>
                <button type="button" onClick={() => choose(p.id)} aria-current={shown?.id === p.id || undefined}>
                  <i aria-hidden="true">{state === "sent" ? <svg viewBox="0 0 20 20" width="13" height="13"><path d="m4 10.5 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg> : state === "gone" ? "!" : ""}</i>
                  <span><b>{who(p)}</b><small>{state === "sent" ? `Sent ${clock(run!.times[p.id])}` : state === "gone" ? "That address doesn't exist" : state === "now" ? (run!.state === "wait" ? `Goes in ${left}s` : run!.state === "send" ? "Sending" : "Writing") : gap ? `Needs ${gap}` : p.email || "No address"}</small></span>
                </button>
              </li>);
          })}
          {unwritten.map((p) => <li key={p.id} data-s="busy"><div><i aria-hidden="true" /><span><b>{who(p)}</b><small>{busy ? "Writing the line about them" : "Read, not written yet"}</small></span></div></li>)}
          {got.map((s) => <li key={s.host} data-s="got"><div><i aria-hidden="true" /><span><b>{s.name || s.host}</b><small>{s.email}</small></span></div></li>)}
          {opening.map((s) => <li key={s.host} data-s="busy"><div><i aria-hidden="true" /><span><b>{s.host}</b><small>Reading their website</small></span></div></li>)}
          {out.map((s) => <li key={s.host} data-s="left"><div><i aria-hidden="true">–</i><span><b>{s.host}</b><small>{s.why || "Left out"}</small></span></div></li>)}
        </ol>

        <div className="sr-win" ref={box} data-s={going ? run.state : undefined}>
          {shown && letter ? <>
            <div className="sr-head"><b>{second ? "Second email" : "New email"}</b>{shown.url && !demo && <a href={shown.url} target="_blank" rel="noopener noreferrer">{shown.host}</a>}</div>
            {editing ? (
              <div className="sr-edit">
                <label>To<input type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} /></label>
                <label>Email<textarea value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} /></label>
              </div>
            ) : <>
              <dl>{from && <div><dt>From</dt><dd>{plan.sender} <small>{from}</small></dd></div>}<div><dt>To</dt><dd>{who(shown)} <small>{shown.email}</small></dd></div><div><dt>Subject</dt><dd>{letter.subject}</dd></div></dl>
              <div className="sr-page" ref={page} tabIndex={0} aria-label="The email">
                <Body text={letter.body} shown={going ? typed : -1} line={second ? "" : shown.line} source={demo ? "" : shown.quoteUrl} />
              </div>
            </>}
            <footer>
              {editing ? <><button type="button" className="ln-go" onClick={() => void save()}>Save</button><button type="button" className="ln-quiet show" onClick={() => setEditing(null)}>Cancel</button></>
                : going || demo ? <><span className="sr-send" ref={button}>{going && run.state === "sent" ? "Sent" : "Send"}</span><small>{going && run.state === "send" ? "Handing it to your mail server" : ""}</small></>
                : run?.done[shown.id] ? <small>{run.done[shown.id] === "sent" ? `Sent ${clock(run.times[shown.id])}` : "Taken off your list"}</small>
                : opened === shown.id ? <><span className="sr-q">Did it go?</span><button type="button" className="ln-go" onClick={() => { setOpened(null); byHand?.(shown.id); }}>Yes, I sent it</button><button type="button" className="ln-quiet show" onClick={() => setOpened(null)}>Not yet</button></>
                : <>
                  {letter.gap ? <button type="button" className="ln-go" onClick={() => setEditing({ email: shown.email, text: letter.whole })}>Fill in {letter.gap}</button>
                    : byHand && letter.body && <a className={from ? "ln-do" : "ln-go"} href={openIn(plan.inbox, shown.email, letter.subject, letter.body)} target={plan.inbox === "app" ? undefined : "_blank"} rel="noopener noreferrer" onClick={() => setOpened(shown.id)}>Open in {INBOX_LABEL[plan.inbox]}</a>}
                  {edit && !letter.gap && <button type="button" className="ln-do" onClick={() => setEditing({ email: shown.email, text: letter.whole })}>Edit</button>}
                  {skip && <button type="button" className="ln-quiet show" onClick={() => skip(shown.id)}>{second ? "They answered" : "Skip"}</button>}
                </>}
            </footer>
            <div className="sr-cursor" aria-hidden="true" data-on={cursor.on || undefined} data-press={cursor.press || undefined} style={{ transform: `translate(${cursor.x}px,${cursor.y}px)` }}><svg viewBox="0 0 24 24" width="24" height="24"><path d="M5 3l14 8.2-6.3 1.5L9.4 19z" fill="#2f6a4c" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg></div>
          </> : <div className="sr-none">{looking ? <><i className="ln-spin" aria-hidden="true" /><p>{opening[0] ? <>Opening <b>{opening[0].host}</b></> : "Nearly there"}</p></> : busy ? <><i className="ln-spin" aria-hidden="true" /><p>Writing the first one</p></> : <p>Emails show up here, written and ready to read.</p>}</div>}
        </div>
      </div>
    </section>
  );
}

/** The letter, as much of it as has been typed. The line that is only about them is marked. */
function Body({ text, shown, line, source }: { text: string; shown: number; line: string; source: string }) {
  let at = 0;
  return <>{text.split("\n\n").map((para, i) => {
    const from = at; at += para.length + 2;
    if (shown >= 0 && from > shown) return null;
    const own = !!line && para === line, part = shown < 0 ? para : para.slice(0, shown - from), typing = shown >= 0 && shown <= from + para.length;
    return <p key={i} className={own ? "theirs" : undefined}>{part}{typing && <em aria-hidden="true" />}{own && !typing && source && <> <a href={source} target="_blank" rel="noopener noreferrer">See it on their site</a></>}</p>;
  })}</>;
}
