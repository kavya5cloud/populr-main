"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CopySnippet, runCheck } from "@/app/check/CheckClient";
import { BADGES, badgeCode, badgeSrc, type BadgeStyle } from "@/lib/check/badge";

const STYLES = ["light", "dark", "classic"] as const satisfies readonly BadgeStyle[];

export default function BadgeMaker() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [got, setGot] = useState<{ domain: string; score: number } | null>(null);
  const [style, setStyle] = useState<BadgeStyle>("light");
  const asked = useRef(false);

  async function make(address: string) {
    if (!address.trim()) return;
    setBusy(true); setError(null);
    const r = await runCheck(address.trim());
    if (r.domain && r.score !== undefined) setGot({ domain: r.domain, score: r.score });
    else setError(r.error ?? "The check failed. Try again in a moment.");
    setBusy(false);
  }

  // Coming from a result page, the site is already known.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    const site = new URLSearchParams(window.location.search).get("site");
    if (site) { setUrl(site); void make(site); }
  }, []);

  return (
    <div className="tl-tool">
      <form className="ck-form" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!busy) void make(url); }}>
        <div className="ck-field">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourbusiness.com" aria-label="Website address" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} required disabled={busy} />
          <button type="submit" disabled={busy}>{busy ? "Checking…" : "Make my badge"}</button>
        </div>
        {busy && <p className="ck-hint" role="status">Checking your home page, about ten seconds.</p>}
        {error && <p className="ck-error" role="alert">{error}</p>}
      </form>

      {got && (
        <div className="tl-result">
          <p className={`tl-verdict ${got.score >= 75 ? "good" : "bad"}`}>
            {got.score >= 75
              ? `${got.domain} scores ${got.score} out of 100. That's one to show.`
              : `${got.domain} scores ${got.score} out of 100. You may want to fix a few things first. The badge follows your score, so it goes up when you do.`}
          </p>
          <fieldset className="tl-badges">
            <legend>Pick a look</legend>
            {STYLES.map((s) => (
              <label key={s}>
                <input type="radio" name="badge-style" checked={style === s} onChange={() => setStyle(s)} />
                {/* The score in the address keeps the browser from showing last time's picture. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`${badgeSrc(got.domain, s)}${s === "classic" ? "?" : "&"}v=${got.score}`} alt="" width={BADGES[s].width} height={BADGES[s].height} />
                {BADGES[s].name}
              </label>
            ))}
          </fieldset>
          <CopySnippet code={badgeCode(got.domain, style)} />
          <p><a className="ck-link" href={`/check/${got.domain}`}>See what the score is made of</a></p>
        </div>
      )}
    </div>
  );
}
