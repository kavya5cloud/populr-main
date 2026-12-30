"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { versusPath } from "@/lib/check/versus";

// The interactive bits of /check: the form, comparing two sites, re-running a check, and sharing.

/** `alongside` marks the second of a pair, so one comparison is counted as one check. */
export async function runCheck(url: string, alongside = false): Promise<{ domain?: string; score?: number; error?: string }> {
  const r = await fetch("/api/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, alongside }) }).catch(() => null);
  if (!r) return { error: "We couldn't reach Populr. Check your connection and try again." };
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { error: d.message ?? "The check failed. Try again in a moment." };
  return { domain: d.result?.domain, score: d.result?.score };
}

export function CheckForm({ initial = "", cta = "Check my site" }: { initial?: string; cta?: string }) {
  const router = useRouter();
  const [url, setUrl] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true); setError(null);
    const r = await runCheck(url.trim());
    if (r.domain) { router.push(`/check/${r.domain}`); return; }
    setBusy(false); setError(r.error ?? "The check failed.");
  };

  return (
    <form className="ck-form" onSubmit={submit}>
      <div className="ck-field">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourbusiness.com" aria-label="Website address" inputMode="url" autoComplete="url" spellCheck={false} required disabled={busy} />
        <button type="submit" disabled={busy}>{busy ? "Checking…" : cta}</button>
      </div>
      {busy && <p className="ck-hint" role="status">Reading the page, robots.txt, llms.txt and sitemap — about ten seconds.</p>}
      {error && <p className="ck-error" role="alert">{error}</p>}
    </form>
  );
}

export function RunCheck({ domain, label = "Run the check" }: { domain: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="ck-run">
      <button className="hm-btn" disabled={busy} onClick={async () => {
        setBusy(true); setError(null);
        const r = await runCheck(domain);
        if (r.domain) router.refresh(); else setError(r.error ?? "The check failed.");
        setBusy(false);
      }}>{busy ? "Checking…" : label}</button>
      {error && <p className="ck-error" role="alert">{error}</p>}
    </div>
  );
}

/** Both at once. Says which address went wrong, when one did. */
async function runBoth(a: string, b: string): Promise<{ path?: string; error?: string }> {
  const [x, y] = await Promise.all([runCheck(a), runCheck(b, true)]);
  if (!x.domain || !y.domain) return { error: [...new Set([x.error, y.error].filter(Boolean))].join(" ") || "The check failed. Try again in a moment." };
  if (x.domain === y.domain) return { error: "Those are the same website. Enter two different ones." };
  return { path: versusPath(x.domain, y.domain) };
}

export function CompareForm({ mine = "", other = "" }: { mine?: string; other?: string }) {
  const router = useRouter();
  const [a, setA] = useState(mine);
  const [b, setB] = useState(other);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!a.trim() || !b.trim() || busy) return;
    setBusy(true); setError(null);
    const r = await runBoth(a.trim(), b.trim());
    if (r.path) { router.push(r.path); return; }
    setBusy(false); setError(r.error ?? null);
  };

  return (
    <form className="ck-form ck-two" onSubmit={submit}>
      <div className="ck-field">
        <label><span>Your site</span><input value={a} onChange={(e) => setA(e.target.value)} placeholder="yourbusiness.com" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} required disabled={busy} /></label>
        <label><span>The other site</span><input value={b} onChange={(e) => setB(e.target.value)} placeholder="competitor.com" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} required disabled={busy} /></label>
        <button type="submit" disabled={busy}>{busy ? "Comparing…" : "Compare"}</button>
      </div>
      {busy && <p className="ck-hint" role="status">Reading both home pages, about ten seconds.</p>}
      {error && <p className="ck-error" role="alert">{error}</p>}
    </form>
  );
}

export function RunBoth({ a, b, label }: { a: string; b: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="ck-run">
      <button className="hm-btn" disabled={busy} onClick={async () => {
        setBusy(true); setError(null);
        const r = await runBoth(a, b);
        if (r.path) router.refresh(); else setError(r.error ?? null);
        setBusy(false);
      }}>{busy ? "Comparing…" : label}</button>
      {error && <p className="ck-error" role="alert">{error}</p>}
    </div>
  );
}

export function ShareBar({ path, text }: { path: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const link = `https://www.trypopulr.in${path}`;
  const enc = encodeURIComponent;
  const targets = [
    { name: "X", href: `https://x.com/intent/post?text=${enc(text)}&url=${enc(link)}` },
    { name: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(link)}` },
    { name: "WhatsApp", href: `https://wa.me/?text=${enc(`${text} ${link}`)}` },
  ];
  return (
    <div className="ck-share">
      <span>Share</span>
      {targets.map((t) => <a key={t.name} href={t.href} target="_blank" rel="noopener noreferrer">{t.name}</a>)}
      <button onClick={() => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}>{copied ? "Copied" : "Copy link"}</button>
    </div>
  );
}

export function CopySnippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ck-snippet">
      <code>{code}</code>
      <button onClick={() => navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}
