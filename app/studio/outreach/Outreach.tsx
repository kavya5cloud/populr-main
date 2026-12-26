"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadState } from "@/lib/store";
import { gapsIn, letterOf, letterText, openIn, INBOX_LABEL, INBOXES, isDue, dueAt, A_DAY, type Inbox, type Person, type Plan, type Stage } from "@/lib/outreach/types";
import { humanError, humanThrow } from "@/lib/ui/errors";
import { takeColdEmail } from "./handoff";
import "../launch/launch.css";
import "./outreach.css";

// Cold email, start to finish on one page: say who, read the email once, then send the ones
// that are ready and come back when one is due a second.
//
// Populr can't see their mailbox, so three things are asked instead of guessed: whether an
// email went, whether they answered, and whether the answer was no.

type Data = { signedIn: boolean; search: boolean; plan: Plan | null; people: Person[]; left: number };
type Answer = Data & { added?: number; looked?: number; dry?: boolean; refused?: { host: string; why: string }[] };
type Form = Pick<Plan, "kind" | "place" | "about" | "site" | "brand" | "sender" | "address" | "inbox" | "aDay" | "language">;

const BLANK: Form = { kind: "", place: "", about: "", site: "", brand: "", sender: "", address: "", inbox: "gmail", aDay: 5, language: "en-IN" };
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const weekend = () => [0, 6].includes(new Date().getDay());
const who = (p: Person) => p.name || p.host;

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
    const d = await post({ op: "fill", today: today() });
    if (!d) { setDoing(""); return; }
    setData(d);
    if (!d.added) {
      setDoing("");
      setSaid(d.dry ? `Nothing new left for ${plan.kind}${plan.place ? ` in ${plan.place}` : ""}. Try another place, or another kind of business.` : `Read ${n(d.looked ?? 0, "website")}, and none of them gives an address to write to. Look again, or try another place.`);
      return;
    }
    await writeAll(d.people);
  }, [post, writeAll]);

  // Today's list fills itself when the page is opened, once the first one has been asked for.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const [d, { saved }] = await Promise.all([
        fetch("/api/outreach", { cache: "no-store" }).then(async (r) => { const x = await r.json(); if (!r.ok || x.error) { setNote(humanError(x, r.status)); return null; } return x as Data; }).catch((e) => { setNote(humanThrow(e)); return null; }),
        loadState().catch(() => ({ saved: null })),
      ]);
      const from = takeColdEmail();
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
    const d = await post({ op: "add", list });
    setDoing("");
    if (!d) return;
    setData(d); setRefused(d.refused ?? []);
    if (d.added) setList("");
    await writeAll(d.people);
  };

  const plan = data?.plan ?? null, people = data?.people ?? [], now = Date.now();
  const of = (...s: Stage[]) => people.filter((p) => s.includes(p.stage));
  const ready = of("ready"), due = people.filter((p) => isDue(p, now)).sort((a, b) => dueAt(a) - dueAt(b));
  const waiting = of("sent", "followed").filter((p) => !isDue(p, now)), answered = of("replied", "no"), passed = of("skipped"), unwritten = of("found");
  const busy = !!doing;

  return (
    <section className="ln ce">
      <h1 ref={heading} tabIndex={-1}>Write to businesses that could buy</h1>
      <p className="ln-sub">{data && !data.search ? "Give Populr a list. It reads each website and writes each email." : "Populr finds them, reads their websites and writes each email."} You press send, from your own mailbox.</p>

      <p className="ce-doing" role="status">{doing && <><i className="ln-spin" aria-hidden="true" />{doing}…</>}{!doing && said}</p>
      <p className="ln-note" role="alert">{note}</p>

      {data && !data.signedIn && (
        <div className="ln-say">
          <p><b>Create a free account to start.</b> Your list is saved to it, and only you can see it.</p>
          <a className="ln-go" href="/app?signup=1&next=%2Fstudio%2Foutreach">Create an account</a>
          <a className="ln-do" href="/app?signin=1&next=%2Fstudio%2Foutreach">Log in</a>
        </div>
      )}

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

          {due.length > 0 && (
            <div className="ln-part">
              <h2>Time to write again <small>{due.length}</small></h2>
              <p>Four days without an answer. This is the last email they get.</p>
              <ul className="ce-list">{due.map((p) => <FollowUp key={p.id} p={p} plan={plan} act={act} />)}</ul>
            </div>
          )}

          <div className="ln-part">
            <div className="ce-top">
              <h2>Ready to send {ready.length > 0 && <small>{ready.length}</small>}</h2>
              {data.search && <button className={ready.length ? "ln-do" : "ln-go"} disabled={busy || !data.left} onClick={() => findSome(plan)}>{ready.length ? "Find more" : `Find ${Math.min(plan.aDay, data.left || plan.aDay)}`}</button>}
            </div>
            {!data.left && <p>That&apos;s today&apos;s limit of 20. More than that from one mailbox starts to look like spam.</p>}
            {ready.length > 0 ? <ul className="ce-list">{ready.map((p, i) => <Ready key={p.id} p={p} plan={plan} act={act} first={i === 0} />)}</ul>
              : !busy && !unwritten.length && <p>{data.search ? "Nothing waiting. Look for more, or add your own list below." : "Searching isn't on yet. Paste the websites you have in mind below, and Populr reads each one and writes the email."}</p>}
            {!busy && unwritten.length > 0 && data.left > 0 && <p className="ce-row"><span>{n(unwritten.length, "business", "businesses")} read, no email written yet.</span><button className="ln-do" onClick={() => writeAll(people)}>Write {unwritten.length === 1 ? "it" : "them"}</button></p>}
          </div>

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

type Act = (id: string, body: Record<string, unknown>) => Promise<boolean>;

/** After it opens in their mailbox, only they know whether it went. */
function DidItGo({ name, yes, no }: { name: string; yes: () => void; no: () => void }) {
  return <div className="ce-went" role="group" aria-label={`Did the email to ${name} go?`}><span>Did it go?</span><button className="ln-go" onClick={yes} autoFocus>Yes, I sent it</button><button className="ln-quiet show" onClick={no}>Not yet</button></div>;
}

function Ready({ p, plan, act, first }: { p: Person; plan: Plan; act: Act; first: boolean }) {
  const whole = letterText(plan, p), letter = letterOf(whole), gaps = gapsIn(whole);
  const [open, setOpen] = useState(first), [asking, setAsking] = useState(false);
  const [edit, setEdit] = useState<{ email: string; text: string } | null>(null);
  const save = async () => { if (edit && await act(p.id, { op: "edit", email: edit.email, text: edit.text })) setEdit(null); };
  return (
    <li className="ce-card">
      <div className="ce-head"><b>{who(p)}</b><span>{p.email}</span>{p.url && <a href={p.url} target="_blank" rel="noopener noreferrer">{p.host}</a>}</div>
      {edit ? (
        <div className="ce-edit">
          <label>To<input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
          <label>Email<textarea rows={20} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></label>
          <div className="ln-draft-acts"><button className="ln-go" onClick={save}>Save</button><button className="ln-quiet show" onClick={() => setEdit(null)}>Cancel</button></div>
        </div>
      ) : (
        <>
          {open ? (
            <div className="ce-letter"><b>{letter.subject}</b>{letter.first.split("\n\n").map((para, i) => (
              <p key={i} className={p.line && para === p.line ? "theirs" : undefined}>{para}{p.line && para === p.line && p.quoteUrl && <> <a href={p.quoteUrl} target="_blank" rel="noopener noreferrer">See it on their site</a></>}</p>
            ))}</div>
          ) : <p className="ce-line">{p.line || "No line about them. Add one if you can: it's what makes it a letter."}</p>}
          {gaps.length > 0 && <p className="ln-trouble">Fill in {gaps[0]} before it goes.</p>}
          {asking ? <DidItGo name={who(p)} yes={() => act(p.id, { op: "stage", stage: "sent" })} no={() => setAsking(false)} /> : (
            <div className="ce-acts">
              {gaps.length ? <button className="ln-go" onClick={() => setEdit({ email: p.email, text: whole })}>Fill it in</button>
                : <a className="ln-go" href={openIn(plan.inbox, p.email, letter.subject, letter.first)} target={plan.inbox === "app" ? undefined : "_blank"} rel="noopener noreferrer" onClick={() => setAsking(true)}>Open in {INBOX_LABEL[plan.inbox]}</a>}
              <button className="ln-do" onClick={() => setEdit({ email: p.email, text: whole })}>Edit</button>
              <button className="ln-quiet show" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Show less" : "Read it all"}</button>
              <button className="ln-quiet show" onClick={() => act(p.id, { op: "stage", stage: "skipped" })}>Skip</button>
            </div>
          )}
        </>
      )}
    </li>
  );
}

function FollowUp({ p, plan, act }: { p: Person; plan: Plan; act: Act }) {
  const { subject, second } = letterOf(letterText(plan, p));
  const [asking, setAsking] = useState(false), [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(second); setCopied(true); setAsking(true); } catch { setCopied(false); } };
  return (
    <li className="ce-card">
      <div className="ce-head"><b>{who(p)}</b><span>You wrote on {day(p.sentAt ?? 0)}</span></div>
      <div className="ce-letter">{second ? second.split("\n\n").map((para, i) => <p key={i}>{para}</p>) : <p>There&apos;s no second email in your wording. Add one under &quot;The email&quot;, or leave it here.</p>}</div>
      {asking ? <DidItGo name={who(p)} yes={() => act(p.id, { op: "stage", stage: "followed" })} no={() => setAsking(false)} /> : (
        <div className="ce-acts">
          {second && <a className="ln-go" href={openIn(plan.inbox, p.email, subject, second)} target={plan.inbox === "app" ? undefined : "_blank"} rel="noopener noreferrer" onClick={() => setAsking(true)}>Open in {INBOX_LABEL[plan.inbox]}</a>}
          {second && <button className="ln-do" onClick={copy}>Copy, to reply under the first</button>}
          <button className="ln-do" onClick={() => act(p.id, { op: "stage", stage: "replied" })}>They answered</button>
          <button className="ln-quiet show" onClick={() => act(p.id, { op: "stage", stage: "no" })}>They said no</button>
        </div>
      )}
      <span className="sr-only" role="status">{copied ? "Copied" : ""}</span>
    </li>
  );
}
