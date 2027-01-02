"use client";

import { useState } from "react";
import { PROVIDER_IDS, PROVIDERS, type ProviderId } from "@/lib/outreach/providers";
import { EMAIL } from "@/lib/outreach/types";

/** Connecting the mailbox their emails go out from. Two steps: the address, then the password its company gives for apps. */
export default function ConnectMailbox({ busy, trouble, whose, save, close }: {
  busy: boolean; trouble: string; whose: (email: string) => Promise<ProviderId | null>; save: (m: { email: string; password: string; provider: ProviderId; host: string; port: number }) => Promise<boolean>; close: () => void;
}) {
  const [email, setEmail] = useState(""), [provider, setProvider] = useState<ProviderId | null>(null), [password, setPassword] = useState(""), [host, setHost] = useState(""), [port, setPort] = useState(465);
  const p = provider ? PROVIDERS[provider] : null;
  const next = async () => { const at = await whose(email.trim()); if (at) setProvider(at); };
  return (
    <div className="mb">
      <form onSubmit={(e) => { e.preventDefault(); if (!provider) void next(); else if (!p?.not) void save({ email: email.trim(), password, provider, host, port }); }}>
        <div><h2>Send from your own address</h2><p>Emails go out as you, one at a time, and answers come to your inbox. An address at your own website&apos;s name does better than a Gmail one.</p></div>
        <label>Your email address<input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setProvider(null); }} placeholder="asha@yourbusiness.com" autoComplete="email" autoFocus required /></label>
        {p && provider && <>
          <label>Your mailbox is with<select value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>{PROVIDER_IDS.map((x) => <option key={x} value={x}>{PROVIDERS[x].name}</option>)}</select></label>
          {p.not ? <p>{p.not}</p> : <>
            <ol>{p.how.map((h, i) => <li key={h}>{h}{i === 0 && p.link && <> <a href={p.link} target="_blank" rel="noopener noreferrer">Open it</a></>}</li>)}</ol>
            {provider === "other" && <div className="mb-two"><label>Outgoing mail server<input value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.example.com" autoComplete="off" spellCheck={false} required /></label><label>Port<select value={port} onChange={(e) => setPort(Number(e.target.value))}><option value={465}>465</option><option value={587}>587</option></select></label></div>}
            <label>{p.password === "app" ? "App password" : "Mailbox password"}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required /></label>
            <p>It&apos;s kept locked, used only to send the emails you start, and never shown again. Disconnect any time.</p>
          </>}
        </>}
        {trouble && <p className="ln-note" role="alert">{trouble}</p>}
        <div className="mb-acts">{!p?.not && <button className="ln-go" disabled={busy || (!provider ? !EMAIL.test(email.trim()) : !password)}>{busy ? "Checking" : provider ? "Connect" : "Next"}</button>}<button type="button" className="ln-quiet show" onClick={close}>{p?.not ? "Close" : "Not now"}</button></div>
      </form>
    </div>
  );
}
