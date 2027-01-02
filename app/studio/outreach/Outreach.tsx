"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadState } from "@/lib/store";
import type { Seen } from "@/lib/outreach/list";
import type { Mailbox, ProviderId } from "@/lib/outreach/providers";
import { INBOX_LABEL, INBOXES, isDue, dueAt, A_DAY, type Inbox, type Person, type Plan, type Stage } from "@/lib/outreach/types";
import { humanError, humanThrow } from "@/lib/ui/errors";
import { readLines } from "@/app/app/live/feed";
import { EXAMPLE_PEOPLE, EXAMPLE_PLAN } from "./example";
import { kindAndPlace, takeColdEmail } from "./handoff";
import ConnectMailbox from "./Mailbox";
import Room, { who, type Went } from "./Room";
import "../launch/launch.css";
import "./outreach.css";

// Cold email, start to finish on one page: say who, read the email once, then watch them go out
// and come back when one is due a second.
//
// Populr can't read their mailbox, so whether somebody answered, and whether the answer was no,
// are asked and never guessed.

type Data = { signedIn: boolean; search: boolean; plan: Plan | null; people: Person[]; mailbox: Mailbox | null; left: number; canSend: number };
type Answer = Data & { added?: number; looked?: number; dry?: boolean; refused?: { host: string; why: string }[]; sent?: string; gone?: string };
type Form = Pick<Plan, "kind" | "place" | "about" | "site" | "brand" | "sender" | "address" | "inbox" | "aDay" | "language">;

const BLANK: Form = { kind: "", place: "", about: "", site: "", brand: "", sender: "", address: "", inbox: "gmail", aDay: 5, language: "en-IN" };
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const weekend = () => [0, 6].includes(new Date().getDay());

export default function Outreach() {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form>(BLANK);
  const [brought, setBrought] = useState("");
  const [view, setView] = useState<"list" | "setup" | "words">("list");
  const [doing, setDoing] = useState("");
  const [note, setNote] = useState("");
  const [said, setSaid] = useState("");
  const [list, setList] = useState("");
  const [refused, setRefused] = useState<{ host: string; why: string }[]>([]);
  const [seen, setSeen] = useState<Seen[]>([]), [mailbox, setMailbox] = useState(false), [sending, setSending] = useState(false), [trouble, setTrouble] = useState("");
  const started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const post = useCallback(async (body: Record<string, unknown>): Promise<Answer | null> => {
    try {
      const r = await fetch("/api/outreach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (r.ok && !d.error) return d;
      setNote(humanError(d, r.status));
    } catch (e) { setNote(humanThrow(e)); }
    return null;
  }, []);

  /** The same, told as it happens: each website as it is opened. */
  const watch = useCallback(async (body: Record<string, unknown>): Promise<Answer | null> => {
    setSeen([]);
    let end: { status: number; d: Answer & { error?: string } } | null = null;
    try {
      const r = await fetch("/api/outreach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, watch: true }) });
      if (!r.ok || !r.body) { setNote(humanError(await r.json().catch(() => null), r.status)); return null; }
      await readLines<Seen | { t: "end"; status: number; d: Answer }>(r, (e) => { if (e.t === "end") end = e; else setSeen((all) => [...all, e]); });
    } catch (e) { setNote(humanThrow(e)); return null; }
    const last = end as { status: number; d: Answer & { error?: string } } | null;
    if (last && last.status < 400 && !last.d.error) return last.d;
    setNote(humanError(last?.d ?? null, last?.status ?? 500));
    return null;
  }, []);

  /** Writes the ones that have been read, two at a time, each appearing as it's done. */
  const writeAll = useCallback(async (people: Person[]) => {
    const queue = people.filter((p) => p.stage === "found"), all = queue.length;
    let done = 0, stopped = false;
    const worker = async () => {
      for (let p = queue.shift(); p && !stopped; p = queue.shift()) {
        const at = p;
        setDoing(all > 1 ? `Writing to ${who(at)} (${done + 1} of ${all})` : `Writing to ${who(at)}`);
        const d = await post({ op: "line", id: at.id });
        if (!d) { stopped = true; return; }
        done++;
        const fresh = d.people.find((x) => x.id === at.id);
        setData((old) => old && { ...old, left: Math.min(old.left, d.left), people: old.people.map((x) => (x.id === at.id && fresh ? fresh : x)) });
      }
    };
    await Promise.all([worker(), worker()]);
    setDoing("");
  }, [post]);

  const findSome = useCallback(async (plan: Plan) => {
    setNote(""); setSaid("");
    setDoing(`Looking for ${plan.kind}${plan.place ? ` in ${plan.place}` : ""}, and reading their sites`);
    const d = await watch({ op: "fill", today: today() });
    if (!d) { setDoing(""); setSeen([]); return; }
    setData(d); setSeen((all) => all.filter((e) => e.t === "left"));
    if (!d.added) {
      setDoing("");
      setSaid(d.dry ? `Nothing new left for ${plan.kind}${plan.place ? ` in ${plan.place}` : ""}. Try another place, or another kind of business.` : `Read ${n(d.looked ?? 0, "website")}, and none of them gives an address to write to. Look again, or try another place.`);
      return;
    }
    await writeAll(d.people);
  }, [watch, writeAll]);

  // Today's list fills itself when the page is opened, once the first one has been asked for.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const [d, { saved }] = await Promise.all([
        fetch("/api/outreach", { cache: "no-store" }).then(async (r) => { const x = await r.json(); if (!r.ok || x.error) { setNote(humanError(x, r.status)); return null; } return x as Data; }).catch((e) => { setNote(humanThrow(e)); return null; }),
        loadState().catch(() => ({ saved: null })),
      ]);
      // Brought from the dashboard, or asked for in the chat ("dentists in Pune"). Either only fills in the form.
      const find = new URLSearchParams(location.search).get("find")?.slice(0, 80).trim(), from = takeColdEmail() ?? (find ? { about: d?.plan?.about ?? "", ...kindAndPlace(find), text: "" } : null);
      if (find) history.replaceState(null, "", location.pathname);
      const mine: Form = { ...BLANK, ...(d?.plan ?? {}), site: d?.plan?.site || saved?.url || "", brand: d?.plan?.brand || saved?.profile?.name || "", language: saved?.profile?.language ?? d?.plan?.language ?? BLANK.language };
      if (from) { mine.about = from.about; mine.kind = from.kind || mine.kind; mine.place = from.kind ? from.place : mine.place; setBrought(from.text); }
      setForm(mine);
      if (!d) return;
      setData(d);
      if (!d.signedIn) return;
      if (from || !d.plan) { setView("setup"); return; }
      if (!d.plan.text) { setView("words"); return; }
      if (d.people.some((p) => p.stage === "found")) { await writeAll(d.people); return; }
      if (d.search && d.left && d.plan.filledOn && d.plan.filledOn !== today() && !weekend() && !d.people.some((p) => p.stage === "ready")) await findSome(d.plan);
    })();
  }, [findSome, writeAll]);

  const show = (v: typeof view) => { setView(v); setNote(""); setSaid(""); requestAnimationFrame(() => heading.current?.focus()); };

  const write = async () => {
    setNote(""); setDoing("Reading your site and writing the email");
    const d = await post({ op: "wording" });
    setDoing("");
    if (d) setData(d);
  };
  const start = async () => {
    setNote(""); setDoing("Saving");
    const d = await post({ op: "plan", ...form, ...(brought ? { text: brought } : {}) });
    setDoing("");
    if (!d) return;
    setBrought(""); setData(d); show("words");
    if (!d.plan?.text) await write();
  };
  const act = async (id: string, body: Record<string, unknown>) => {
    setNote("");
    const d = await post({ id, ...body });
    if (d) setData(d);
    return !!d;
  };
  const addOwn = async () => {
    setNote(""); setSaid(""); setRefused([]); setDoing("Reading their sites");
    const d = await watch({ op: "add", list });
    setDoing("");
    if (!d) { setSeen([]); return; }
    setData(d); setRefused(d.refused ?? []); setSeen([]);
    if (d.added) setList("");
    await writeAll(d.people);
  };

  /** One email to one person. The answer says whether to go on to the next. */
  const send = async (id: string): Promise<Went> => {
    setTrouble(""); setSending(true);
    try {
      const r = await fetch("/api/outreach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "send", id }) }), d = await r.json() as Answer & { error?: string };
      if (r.ok && !d.error) { setData(d); return d.gone === id ? "gone" : "sent"; }
      setTrouble(humanError(d, r.status));
    } catch (e) { setTrouble(humanThrow(e)); }
    return "stop";
  };
  const connectMailbox = async (m: { email: string; password: string; provider: ProviderId; host: string; port: number }) => {
    setNote(""); setDoing("Logging in to your mailbox");
    const d = await post({ op: "mailbox", ...m });
    setDoing("");
    if (d) { setData(d); setMailbox(false); setTrouble(""); }
    return !!d;
  };

  // The work starts in the room, so that is where they should be looking.
  const reading = seen.length > 0;
  useEffect(() => { if (reading) document.querySelector(".sr-room")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, [reading]);

  const plan = data?.plan ?? null, people = data?.people ?? [], now = Date.now();
  const of = (...s: Stage[]) => people.filter((p) => s.includes(p.stage));
  const ready = of("ready"), due = people.filter((p) => isDue(p, now)).sort((a, b) => dueAt(a) - dueAt(b));
  const waiting = of("sent", "followed").filter((p) => !isDue(p, now)), answered = of("replied", "no"), passed = of("skipped"), unwritten = of("found");
  const busy = !!doing;

  return (
    <section className="ln ce">
      <h1 ref={heading} tabIndex={-1}>Write to businesses that could buy</h1>
      <p className="ln-sub">{data && !data.search ? "Give Populr a list. It reads each website and writes each one its own email." : "Populr finds them, reads their websites and writes each one its own email."} Then press once, and watch them go out from your own address.</p>

      <p className="ce-doing" role="status">{doing && <><i className="ln-spin" aria-hidden="true" />{doing}…</>}{!doing && said}</p>
      <p className="ln-note" role="alert">{mailbox ? "" : note}</p>

      {data && !data.signedIn && (
        <div className="ln-say">
          <p><b>Create a free account to start.</b> Your list is saved to it, and only you can see it.</p>
          <a className="ln-go" href="/app?signup=1&next=%2Fstudio%2Foutreach">Create an account</a>
          <a className="ln-do" href="/app?signin=1&next=%2Fstudio%2Foutreach">Log in</a>
        </div>
      )}
      {data && !data.signedIn && <Room demo plan={EXAMPLE_PLAN} people={EXAMPLE_PEOPLE} canSend={6} from="asha@latewren.example" send={async () => { await new Promise((ok) => setTimeout(ok, 500)); return "sent"; }} />}

      {data?.signedIn && view === "setup" && <Setup form={form} set={setForm} busy={busy} start={start} back={plan ? () => show("list") : undefined} />}

      {data?.signedIn && view === "words" && plan && (
        <Words key={plan.text} plan={plan} busy={busy} again={write} change={() => show("setup")} first={!people.length}
          keep={async (text) => {
            if (text !== plan.text) { const d = await post({ op: "words", text }); if (!d) return; setData(d); }
            show("list");
            if (!people.length && data.search) await findSome(plan);
          }} />
      )}

      {data?.signedIn && view === "list" && plan && (
        <>
          <div className="ln-say">
            <p>Writing to <b>{plan.kind}{plan.place ? ` in ${plan.place}` : ""}</b>.</p>
            <button className="ln-do" onClick={() => show("words")} disabled={busy}>The email</button>
            <button className="ln-do" onClick={() => show("setup")} disabled={busy}>Change</button>
          </div>

          {mailbox && !data.mailbox && <ConnectMailbox busy={busy} trouble={note} whose={async (email) => { const d = await post({ op: "whose", email }); return (d as unknown as { provider?: ProviderId } | null)?.provider ?? null; }} save={connectMailbox} close={() => { setMailbox(false); setNote(""); }} />}
          {(ready.length > 0 || unwritten.length > 0 || seen.length > 0 || sending) && <Room plan={plan} people={[...ready, ...unwritten]} canSend={data.canSend} from={data.mailbox?.email ?? null} seen={seen} busy={busy} trouble={trouble} send={send}
            edit={(id, email, text) => act(id, { op: "edit", email, text })} skip={(id) => void act(id, { op: "stage", stage: "skipped" })} byHand={(id) => void act(id, { op: "stage", stage: "sent" })} connect={() => { setNote(""); setMailbox(true); }} />}
          {data.mailbox && <p className="mb-from"><span>They go out from <b>{data.mailbox.email}</b>.</span><button className="ln-quiet show" disabled={busy} onClick={async () => { const d = await post({ op: "unmailbox" }); if (d) setData(d); }}>Disconnect</button></p>}

          <div className="ce-more">
            {data.search && <button className={ready.length ? "ln-do" : "ln-go"} disabled={busy || !data.left} onClick={() => findSome(plan)}>{ready.length ? "Find more" : `Find ${Math.min(plan.aDay, data.left || plan.aDay)}`}</button>}
            {!busy && unwritten.length > 0 && data.left > 0 && <button className="ln-do" onClick={() => writeAll(people)}>Write {unwritten.length === 1 ? "the last one" : `the other ${unwritten.length}`}</button>}
            {!data.left && <p>That&apos;s today&apos;s limit of 20 new emails. More than that from one mailbox starts to look like spam.</p>}
            {!data.search && !people.length && <p>Searching isn&apos;t on yet. Paste the websites you have in mind, and Populr reads each one and writes its email.</p>}
          </div>

          {due.length > 0 && <Room second plan={plan} people={due} canSend={data.canSend} from={data.mailbox?.email ?? null} busy={busy} send={send}
            edit={(id, email, text) => act(id, { op: "edit", email, text })} skip={(id) => void act(id, { op: "stage", stage: "replied" })} byHand={(id) => void act(id, { op: "stage", stage: "followed" })} connect={() => setMailbox(true)} />}

          <details className="ce-own" open={!data.search && !people.length}>
            <summary>Add your own list</summary>
            <form onSubmit={(e) => { e.preventDefault(); void addOwn(); }}>
              <label htmlFor="ce-list">Websites or email addresses, one on each line. Up to 20 at a time.</label>
              <textarea id="ce-list" rows={5} value={list} onChange={(e) => setList(e.target.value)} placeholder={"theirwebsite.com\nhello@theirwebsite.com"} spellCheck={false} />
              <button className="ln-do" disabled={busy || !list.trim()}>Add them</button>
            </form>
            {refused.length > 0 && <ul className="ce-refused" aria-label="Left out">{refused.map((r) => <li key={r.host}><b>{r.host}</b> {r.why}</li>)}</ul>}
          </details>

          {waiting.length > 0 && (
            <div className="ln-part">
              <h2>Waiting for an answer <small>{waiting.length}</small></h2>
              <p>Populr can&apos;t see your mailbox, so tell it when one answers.</p>
              <ul className="ce-rows">{waiting.map((p) => (
                <li key={p.id}>
                  <span><b>{who(p)}</b><small>{p.stage === "followed" ? "Written to twice. Leave it there." : `Sent ${day(p.sentAt ?? now)}. Write again on ${day(dueAt(p))}.`}</small></span>
                  <span className="ln-acts"><button className="ln-do" onClick={() => act(p.id, { op: "stage", stage: "replied" })}>They answered</button><button className="ln-quiet show" onClick={() => act(p.id, { op: "stage", stage: "no" })}>They said no</button></span>
                </li>
              ))}</ul>
            </div>
          )}

          {answered.length > 0 && (
            <div className="ln-part">
              <h2>Answered <small>{answered.length}</small></h2>
              <ul className="ce-rows">{answered.map((p) => (
                <li key={p.id}><span><b>{who(p)}</b><small>{p.stage === "no" ? "Said no. Populr won't suggest them again." : "Answered. Over to you."}</small></span>
                  {p.stage === "replied" && <span className="ln-acts"><button className="ln-quiet show" onClick={() => act(p.id, { op: "stage", stage: "no" })}>It was a no</button></span>}</li>
              ))}</ul>
            </div>
          )}

          {passed.length > 0 && (
            <details className="ce-own">
              <summary>Passed on ({passed.length})</summary>
              <ul className="ce-rows">{passed.map((p) => (
                <li key={p.id}><span><b>{who(p)}</b><small>{p.why || "You skipped this one."}</small></span><span className="ln-acts"><button className="ln-quiet show" onClick={() => act(p.id, { op: "stage", stage: "ready" })}>Write to them anyway</button></span></li>
              ))}</ul>
            </details>
          )}

          <p className="ce-small">Addresses come from each business&apos;s own website. Sites that say they don&apos;t want sales email are left out. Some countries want permission before a first email, Germany for one, so check yours.</p>
        </>
      )}
    </section>
  );
}

function Setup({ form, set, busy, start, back }: { form: Form; set: (f: Form) => void; busy: boolean; start: () => void; back?: () => void }) {
  const field = (k: "kind" | "place" | "about" | "site" | "sender" | "address", label: string, placeholder: string, more: { hint?: string; max: number; need?: boolean }) => (
    <div className="ce-field"><label><span>{label}</span><input value={form[k]} onChange={(e) => set({ ...form, [k]: e.target.value })} placeholder={placeholder} maxLength={more.max} required={more.need} aria-describedby={more.hint ? `ce-${k}` : undefined} /></label>{more.hint && <small id={`ce-${k}`}>{more.hint}</small>}</div>
  );
  return (
    <form className="ln-form ce-setup" onSubmit={(e) => { e.preventDefault(); start(); }}>
      <fieldset disabled={busy}>
        <div className="ce-two">
          {field("kind", "Kind of business", "Design studios", { max: 60, need: true })}
          {field("place", "City and country", "Bengaluru India", { max: 60, hint: "Leave it empty if it doesn't matter." })}
        </div>
        {field("about", "What problem do you solve for them?", "Clients who pay late", { max: 140, need: true })}
        <div className="ce-two">
          {field("sender", "Your name", "Asha", { max: 60, need: true })}
          {field("site", "Your website", "yourbusiness.com", { max: 300, need: true })}
        </div>
        <div className="ce-two">
          <label><span>You send from</span><select value={form.inbox} onChange={(e) => set({ ...form, inbox: e.target.value as Inbox })}>{INBOXES.map((i) => <option key={i} value={i}>{i === "app" ? "The mail app on this device" : INBOX_LABEL[i]}</option>)}</select></label>
          <label><span>New businesses a day</span><select value={form.aDay} onChange={(e) => set({ ...form, aDay: Number(e.target.value) })}>{A_DAY.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
        </div>
        {field("address", "Postal address (optional)", "", { max: 200, hint: "Goes under your name. Some countries ask for one in every email like this, the US for one." })}
      </fieldset>
      <div className="ln-form-acts ce-acts">
        <button className="ln-go" disabled={busy}>{back ? "Save" : "Write the email"}</button>
        {back && <button type="button" className="ln-quiet" onClick={back}>Cancel</button>}
      </div>
    </form>
  );
}

/** The wording everyone gets, read once before anything goes out. */
function Words({ plan, busy, first, keep, again, change }: { plan: Plan; busy: boolean; first: boolean; keep: (text: string) => void; again: () => void; change: () => void }) {
  const [text, setText] = useState(plan.text);
  if (!plan.text) return busy ? null : <div className="ln-say"><p>The email isn&apos;t written yet.</p><button className="ln-go" onClick={again}>Write it</button></div>;
  return (
    <div className="ln-draft ce-words">
      <label htmlFor="ce-words">The email. Each business gets this, with its own name and a line about it where the square brackets are.</label>
      <textarea id="ce-words" rows={24} value={text} onChange={(e) => setText(e.target.value)} />
      {plan.confirm.length > 0 && <div className="ln-check"><b>Check these. Your site doesn&apos;t clearly say them.</b><ul>{plan.confirm.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      <div className="ln-draft-acts">
        <button className="ln-go" disabled={busy} onClick={() => keep(text)}>{first ? "Use this email" : "Save"}</button>
        <button className="ln-do" disabled={busy} onClick={again}>Write another</button>
        {first && <button className="ln-quiet" disabled={busy} onClick={change}>Back</button>}
      </div>
    </div>
  );
}
