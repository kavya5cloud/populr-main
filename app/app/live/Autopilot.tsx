"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { describeWhen } from "@/lib/assistant/status";
import { APPS, appOf, type App } from "@/lib/live/types";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import { workspaceId } from "@/lib/store";
import { LOOKS, nice, told } from "./apps";
import { clean, type Piece, type Ready, type Sent } from "./feed";

// The one button: send today's pieces now, and write and post one every day after this. It says
// exactly what will happen, and as whom, before anything does.

const BACK = encodeURIComponent("/app/live");
/** Signing up, and coming back here to what was made. */
export const JOIN = `/app?signup=1&next=${BACK}`;

export type Account = { id: string; platform: App; handle: string };
type Held = { id: string; platform: string; at: number; why: string | null; text: string; picture: string | null };
export type Pilot = {
  signedIn: boolean; /** The apps Populr can post to here, by the names the windows use. */ live: App[]; accounts: Account[]; held: Held[];
  plan: { on: boolean; cadence: string; platforms: string[]; reviewsAll: boolean; website: string | null; nextAt: number | null } | null;
};
const CADENCE: Record<string, string> = { daily: "a post every day", few_weekly: "a few posts a week", weekly: "one post a week" };
const list = (x: string[]) => (x.length < 2 ? x[0] ?? "" : `${x.slice(0, -1).join(", ")} and ${x.at(-1)}`);
const nameOf = (p: string) => LOOKS[appOf(p) ?? (p as App)]?.name ?? p;
/** Nine in the morning in London's winter, in this person's own time. That is when the daily posts go out. */
const daily = () => new Date(Date.UTC(2027, 0, 1, 9)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export function usePilot(): { pilot: Pilot | null; load: () => Promise<void>; ask: (body: Record<string, unknown>) => Promise<{ ok: boolean; hint?: string }> } {
  const [pilot, setPilot] = useState<Pilot | null>(null);
  const load = useCallback(async () => {
    const d = await fetch(`/api/live/autopilot?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as (Pilot & { ok?: boolean }) | null;
    if (d?.ok) setPilot(d);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const ask = useCallback(async (body: Record<string, unknown>) => {
    try {
      const r = await fetch("/api/live/autopilot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, wsid: workspaceId() }) }), d = await r.json().catch(() => null) as { ok?: boolean; hint?: string } | null;
      return { ok: !!d?.ok, hint: d?.ok ? undefined : d?.hint ?? "That didn't work on our side. Try again in a moment." };
    } catch { return { ok: false, hint: "The connection dropped. Try again." }; }
  }, []);
  return { pilot, load, ask };
}

function Waiting({ held, ask, load }: { held: Held; ask: ReturnType<typeof usePilot>["ask"]; load: () => Promise<void> }) {
  const [text, setText] = useState(held.text), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const say = async (op: "approve" | "skip") => { setBusy(true); const r = await ask({ op, id: held.id, text }); if (r.ok) await load(); else setNote(r.hint ?? ""); setBusy(false); };
  return (
    <div className="wl-held">
      {held.picture && <img src={held.picture} alt="" />}
      <div>
        <p><b>{nameOf(held.platform)}.</b> {held.why}</p>
        <label><span className="sr">The post</span><textarea value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="lv-more"><button type="button" className="lv-btn" disabled={busy || !text.trim()} onClick={() => say("approve")}>Yes, post it</button><button type="button" className="lv-btn quiet" disabled={busy} onClick={() => say("skip")}>Skip it</button></div>
        {note && <p className="lv-warn" role="alert">{note}</p>}
      </div>
    </div>
  );
}

export default function Autopilot({ pieces, working, made, site, brand, pilot, load, ask, send, onOpen, onHurry, onStop }: {
  pieces: Partial<Record<App, Piece>>; working: boolean; made: number; site: string; brand: string;
  send: (app: App) => Promise<Sent>; onOpen: (app: App) => void; onHurry: () => void; onStop: () => void;
} & ReturnType<typeof usePilot>) {
  const box = useRef<HTMLDialogElement>(null), [busy, setBusy] = useState(""), [note, setNote] = useState("");
  const ready = APPS.flatMap((a) => { const p = pieces[a]; return p?.at === "ready" ? [[a, p] as [App, Ready]] : []; });
  const account = (a: App) => pilot?.accounts.find((x) => x.platform === a);
  const open = ready.filter(([, p]) => !p.sent?.ok), fits = ([a, p]: [App, Ready]) => p.text.trim() && p.text.length <= LOOKS[a].limit && (a !== "instagram" || p.chosen >= 0);
  const going = open.filter((r) => account(r[0]) && clean(r[1]) && fits(r)), unsure = open.filter((r) => account(r[0]) && !(clean(r[1]) && fits(r))), yours = open.filter(([a]) => !account(a));
  const plan = pilot?.plan, on = !!plan?.on, everyDay = on && plan!.cadence === "daily" && !plan!.reviewsAll;
  // Already running just like this, so there is nothing to start again.
  const from = plan?.website ? nice(plan.website) : "", same = everyDay && from === nice(site) && !!pilot?.accounts.every((a) => plan!.platforms.some((p) => appOf(p) === a.platform));
  // Daily posts are written from a website. Without one, there is only today.
  const own = told(site), visitor = !!pilot && !pilot.signedIn;

  const yes = async () => {
    setNote("");
    const posted: App[] = [];
    for (const [app] of going) { setBusy(`Posting to ${LOOKS[app].name}…`); if ((await send(app)).ok) posted.push(app); }
    if (!same && !own) setBusy("Turning on daily posts…");
    const r = same || own ? { ok: true, hint: "" } : await ask({ op: "on", url: site, brand, posted });
    await load(); setBusy("");
    const missed = going.filter(([a]) => !posted.includes(a)).map(([a]) => LOOKS[a].name);
    if (r.ok && !missed.length) box.current?.close();
    else setNote([missed.length ? `${list(missed)} didn't go out. Open it to see why.` : "", r.ok ? (own ? "" : "Daily posts are on.") : `Daily posts are not on. ${r.hint}`].filter(Boolean).join(" "));
  };
  const off = async () => { setBusy("Turning it off…"); const r = await ask({ op: "off" }); await load(); setBusy(""); if (!r.ok) setNote(r.hint ?? ""); };

  const done = !working && ready.length > 0;
  return (
    <>
      <div className="wl-strip">
        <div role="status">
          <b>{working ? `${made} of ${APPS.length} done` : everyDay ? "Posting every day is on" : done ? `${ready.length} pieces are ready` : "Eight agents, one business"}</b>
          <span>{working ? own ? "Every window is a real agent working from what you wrote." : "Every window is a real agent working on your site right now." : busy && !box.current?.open ? busy
            : everyDay ? plan!.nextAt ? `Next: ${describeWhen(plan!.nextAt)} on ${list(plan!.platforms.map(nameOf))}.` : `On ${list(plan!.platforms.map(nameOf))}.`
              : done ? visitor ? `An account saves them to your drafts and can write new ones every day. ${TRIAL_DAYS} days free, no card.` : "Open any window to read it, change it or write another." : "They read the same thing, then each one makes something for its own app."}</span>
        </div>
        <div className="wl-do">
          {working && <><button type="button" className="wl-plain" onClick={onHurry}>Skip ahead</button><button type="button" className="wl-plain" onClick={onStop}>Stop</button></>}
          {everyDay && !working && <button type="button" className="wl-plain" onClick={off} disabled={!!busy}>Turn off</button>}
          {done && visitor ? <a className="wl-go" href={JOIN}>Save these, free</a> : (working || done) && !visitor && !(everyDay && !going.length) && <button type="button" className="wl-go" disabled={!done || !!busy} onClick={() => { setNote(""); box.current?.showModal(); }}>{everyDay || own ? "Approve today's posts" : "Approve today and post every day"}</button>}
        </div>
      </div>
      {note && !box.current?.open && <p className="lv-warn">{note}</p>}
      {(pilot?.held.length ?? 0) > 0 && <section className="wl-waits" aria-labelledby="wl-waits-h"><h2 id="wl-waits-h">Waiting for your yes</h2>{pilot!.held.map((h) => <Waiting key={h.id} held={h} ask={ask} load={load} />)}</section>}

      <dialog ref={box} className="wl-big wl-ask" aria-labelledby="wl-ask-h" onClick={(e) => { if (e.target === box.current && !busy) box.current.close(); }} onCancel={(e) => { if (busy) e.preventDefault(); }} onClose={() => setNote("")}>
        <div className="wl-big-in">
          {!pilot?.signedIn ? <>
            <h2 id="wl-ask-h">First, an account</h2>
            <p>Populr has to know whose posts these are before it can send any. What the agents made stays here while you sign up.</p>
            <footer><a className="lv-btn" href={JOIN}>Create an account</a><a className="lv-btn quiet" href={`/app?signin=1&next=${BACK}`}>Log in</a><button type="button" className="lv-link" onClick={() => box.current?.close()}>Not now</button></footer>
          </> : !pilot.accounts.length ? <>
            <h2 id="wl-ask-h">Connect an account to post to</h2>
            <p>{pilot.live.length ? `Populr can post by itself to ${list(pilot.live.map(nameOf))}. Connect it once, come back, and press the button again. What the agents made stays here.` : "Posting isn't switched on here yet. You can still open each window, copy the words and post them yourself."}</p>
            <footer>{pilot.live.length > 0 && <a className="lv-btn" href="/studio/integrations">Connect {list(pilot.live.map(nameOf))}</a>}<button type="button" className="lv-link" onClick={() => box.current?.close()}>Not now</button></footer>
          </> : <>
            <h2 id="wl-ask-h">{everyDay || own ? "Send today's posts?" : "Send today's posts, and one every day?"}</h2>
            <dl className="wl-what">
              <div><dt>Right now</dt><dd>{going.length ? <ul>{going.map(([a, p]) => <li key={a}>{LOOKS[a].name}, as {account(a)!.handle}{p.chosen >= 0 ? ", with the picture" : ""}</li>)}</ul> : "Nothing goes out today."}</dd></div>
              <div><dt>Every day</dt><dd>{own ? "Not yet. Daily posts are written from a website, so this starts when you have one." : <>At about {daily()}, Populr writes a new post from {nice(site)} and sends it to {list(pilot.accounts.map((a) => `${nameOf(a.platform)} as ${a.handle}`))}. If your website doesn&apos;t back up something in it, it waits here for your yes.{on && plan && !everyDay ? ` This takes the place of the plan you have now: ${CADENCE[plan.cadence] ?? "your plan"} on ${list(plan.platforms.map(nameOf))}${plan.reviewsAll ? ", each one waiting for you" : ""}.` : everyDay && from && from !== nice(site) ? ` Until now they were written from ${from}.` : ""}</>}</dd></div>
              {unsure.length > 0 && <div><dt>Not yet</dt><dd>Read {unsure.length === 1 ? "this one" : "these"} first: {unsure.map(([a], i) => <span key={a}>{i > 0 && ", "}<button type="button" className="lv-link" onClick={() => { box.current?.close(); onOpen(a); }}>{LOOKS[a].name}</button></span>)}.</dd></div>}
              {yours.length > 0 && <div><dt>Yours to send</dt><dd>{list(yours.map(([a]) => LOOKS[a].name))}. Open the window, copy it, and post it yourself.</dd></div>}
            </dl>
            <footer><button type="button" className="lv-btn" onClick={yes} disabled={!!busy || (own && !going.length)}>{busy || (everyDay || own ? "Yes, post now" : going.length ? "Yes, post now and every day" : "Yes, post every day")}</button>{!busy && <button type="button" className="lv-link" onClick={() => box.current?.close()}>Not now</button>}</footer>
            {!own && <p className="lv-small">You can turn daily posts off here whenever you like.</p>}
            {note && <p className="lv-warn" role="alert">{note}</p>}
          </>}
        </div>
      </dialog>
    </>
  );
}
