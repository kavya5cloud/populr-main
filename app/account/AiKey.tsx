"use client";

import { useEffect, useState, type FormEvent } from "react";
import { money, OWN_KEY_OFF, PRICE, PRO_PLAN, withOwnKey } from "@/lib/billing/plans";
import { draftCost, KEY_PROVIDERS, modelFor, providerOfKey, type KeyProvider } from "@/lib/own-key/models";
import "./ai-key.css";

// Connecting your own OpenAI or Claude key.
//
// The key goes to our server once, over the same connection as everything else, and never comes
// back: all this screen is ever told is its last four characters.

type State = { available: boolean; discount: boolean; key: { provider: KeyProvider; model: string; last4: string; problem: string | null } | null };
type Busy = "connect" | "model" | "check" | "remove" | null;

const PROVIDERS = Object.keys(KEY_PROVIDERS) as KeyProvider[];

export default function AiKey() {
  const [s, setS] = useState<State | null>(null);
  const [provider, setProvider] = useState<KeyProvider>("openai");
  const [model, setModel] = useState(KEY_PROVIDERS.openai.models[0].id);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/account/ai-key", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (d?.ok) setS(d); }).catch(() => {});
  }, []);

  async function send(what: Exclude<Busy, null>, method: "POST" | "PATCH" | "DELETE", body?: object) {
    setBusy(what); setErr(null);
    try {
      const r = await fetch("/api/account/ai-key", { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const d = await r.json();
      if (d?.ok) { setS(d); setKey(""); window.dispatchEvent(new Event("populr:plan")); }
      else setErr(d?.message ?? "That didn't work. Nothing was changed.");
    } catch {
      setErr("We couldn't reach Populr. Nothing was changed.");
    }
    setBusy(null);
  }

  function choose(p: KeyProvider) { setProvider(p); setModel((m) => modelFor(p, m)); }
  function typed(v: string) { setKey(v); setErr(null); const p = providerOfKey(v.trim()); if (p && p !== provider) choose(p); }
  function connect(e: FormEvent) { e.preventDefault(); void send("connect", "POST", { key, model }); }

  // Nothing to offer: no card at all, unless a key is already there to be looked after.
  if (!s || (!s.available && !s.key)) return null;

  const on = s.key, of = KEY_PROVIDERS[on?.provider ?? provider];

  return (
    <div className="acct-card" id="ai-key">
      <div className="acct-label">Your own AI key</div>

      {on ? (
        <>
          <div className="aik-on">
            <div>
              <b>{of.name}</b>
              <span>Key ending {on.last4}</span>
            </div>
            <em data-tone={on.problem ? "bad" : "ok"}>{on.problem ? "Not working" : "Connected"}</em>
          </div>
          {on.problem ? (
            <p className="aik-bad">{on.problem} Until then Populr&apos;s own AI does the work{s.discount ? ", and the discount stops from your next payment" : ""}.</p>
          ) : s.discount && (
            <p className="acct-dim">You get {OWN_KEY_OFF}% off Populr and Pro, from your next payment.</p>
          )}
          <Models provider={on.provider} value={on.model} busy={busy !== null} onPick={(id) => { if (id !== on.model) void send("model", "PATCH", { model: id }); }} />
          <div className="aik-acts">
            {on.problem && <button className="acct-btn pri" onClick={() => send("check", "PATCH")} disabled={busy !== null}>{busy === "check" ? "Checking…" : "Check again"}</button>}
            <button className="acct-btn" onClick={() => send("remove", "DELETE")} disabled={busy !== null}>{busy === "remove" ? "Removing…" : "Remove key"}</button>
            {busy === "model" && <span className="acct-dim">Trying the new model…</span>}
          </div>
        </>
      ) : (
        <form onSubmit={connect}>
          <p className="aik-lead">
            {s.discount
              ? <>Connect an OpenAI or Claude key and pay {OWN_KEY_OFF}% less: Populr is ${money(withOwnKey(PRICE.monthly))} a month and Pro ${money(withOwnKey(PRO_PLAN.monthly))}.</>
              : <>Connect an OpenAI or Claude key, and it writes your posts, articles and answers.</>}
          </p>
          <fieldset className="aik-who">
            <legend>Whose key is it?</legend>
            {PROVIDERS.map((p) => (
              <label key={p}><input type="radio" name="aik-provider" checked={provider === p} onChange={() => choose(p)} />{KEY_PROVIDERS[p].name}</label>
            ))}
          </fieldset>
          <Models provider={provider} value={model} busy={busy !== null} onPick={setModel} />
          <label className="aik-key">
            <span>{of.name} key</span>
            <input type="password" value={key} onChange={(e) => typed(e.target.value)} placeholder={`${of.prefix}…`} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
          </label>
          <div className="aik-acts">
            <button className="acct-btn pri" disabled={busy !== null || key.trim().length < 20}>{busy === "connect" ? "Testing your key…" : "Connect key"}</button>
            <a href={of.keysAt} target="_blank" rel="noopener noreferrer">Get a key from {of.company}</a>
          </div>
        </form>
      )}

      {err && <p className="aik-bad" role="alert">{err}</p>}
      <p className="aik-small">
        {of.company} charges you for what the key writes, separately from Populr. Images, videos and the work Populr does while you&apos;re away stay on us.
        {!on && " We keep the key encrypted and send one short test message with it now."}
      </p>
    </div>
  );
}

function Models({ provider, value, busy, onPick }: { provider: KeyProvider; value: string; busy: boolean; onPick: (id: string) => void }) {
  return (
    <fieldset className="aik-models" disabled={busy}>
      <legend>Which model writes?</legend>
      {KEY_PROVIDERS[provider].models.map((m) => (
        <label key={m.id} data-on={m.id === value || undefined}>
          <input type="radio" name="aik-model" checked={m.id === value} onChange={() => onPick(m.id)} />
          <span><b>{m.name}</b>{m.hint}</span>
          <i>{draftCost(m)}</i>
        </label>
      ))}
    </fieldset>
  );
}
