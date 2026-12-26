"use client";
import { useCallback, useEffect, useState } from "react";
import { DEFAULT_LANGUAGE, isEnglish, language as languageOf } from "@/lib/i18n/languages";
import { firstMessage, searchLinks, type SearchLink } from "@/lib/creators/find";
import { STAGES, STAGE_LABEL, type ListedCreator, type Saved, type Stage } from "@/lib/creators/types";
import type { FoundCreator } from "@/lib/creators/youtube";
import { loadState, workspaceId, type Profile } from "@/lib/store";
import { humanError, humanThrow } from "@/lib/ui/errors";

// Finding someone real to film, in four steps: look, save, message, film.

const count = (n: number | null) => (n === null ? "Subscriber count hidden" : `${new Intl.NumberFormat("en-IN", { notation: n >= 10_000 ? "compact" : "standard" }).format(n)} subscribers`);
const fold = (s: string) => s.toLowerCase().trim();

export default function CreatorsWorkspace() {
  const [topic, setTopic] = useState("");
  const [city, setCity] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [site, setSite] = useState("");
  const [saved, setSaved] = useState<Saved[]>([]);
  const [joined, setJoined] = useState<ListedCreator[]>([]);
  const [youtube, setYoutube] = useState(false);

  const [links, setLinks] = useState<SearchLink[]>([]);
  const [found, setFound] = useState<FoundCreator[] | null>(null);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    void loadState().then(({ saved: s }) => { if (s?.profile) setProfile(s.profile); if (s?.url) setSite(s.url); }).catch(() => {});
    void fetch(`/api/creators?wsid=${encodeURIComponent(workspaceId())}`).then((r) => r.json()).then((d) => {
      if (d?.ok) { setSaved(d.saved); setJoined(d.joined); setYoutube(d.youtube); }
    }).catch(() => {});
  }, []);

  const post = useCallback(async (body: Record<string, unknown>, tag: string) => {
    setBusy(tag); setErr(null);
    try {
      const r = await fetch("/api/creators", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wsid: workspaceId(), ...body }) });
      const d = await r.json();
      if (!r.ok || d.error) { setErr(humanError(d, r.status)); return false; }
      setSaved(d.saved);
      return true;
    } catch (e) { setErr(humanThrow(e)); return false; }
    finally { setBusy(null); }
  }, []);

  const look = async () => {
    if (!topic.trim()) { setErr("Say what you'd like filmed, for example invoicing apps or bridal makeup."); return; }
    setErr(null); setFound(null); setSearchNote(null);
    const lang = profile?.language ?? DEFAULT_LANGUAGE;
    setLinks(searchLinks({ topic, city, language: isEnglish(lang) ? "" : languageOf(lang).name }));
    if (!youtube) return;
    setBusy("look");
    try {
      const r = await fetch(`/api/creators/search?q=${encodeURIComponent(`${topic} ${city}`.trim())}`);
      const d = await r.json();
      if (d?.ok) setFound(d.found); else setSearchNote(humanError(d, r.status));
    } catch (e) { setSearchNote(humanThrow(e)); }
    finally { setBusy(null); }
  };

  const copy = async (s: Saved, text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { setErr("Your browser blocked copying. Select the message and copy it."); return; }
    setCopied(s.id); setTimeout(() => setCopied(null), 2000);
    if (s.stage === "saved") void post({ op: "stage", id: s.id, stage: "messaged" }, `s:${s.id}`);
  };

  const isSaved = (url: string) => saved.some((s) => s.url === url);
  const SaveButton = ({ url, name }: { url: string; name: string }) => (
    <button className="lwa-btn" disabled={isSaved(url) || busy === url} onClick={() => post({ op: "save", url, name }, url)}>{isSaved(url) ? "Saved" : "Save"}</button>
  );

  // The ones near them first, then the ones who film this. Nothing typed shows everyone.
  const words = fold(topic).split(/\s+/).filter((w) => w.length > 2);
  const people = joined
    .map((c) => ({ c, near: !!city.trim() && fold(c.city).includes(fold(city)), films: c.niches.some((n) => words.some((w) => fold(n).includes(w) || w.includes(fold(n)))) }))
    .sort((a, b) => Number(b.near) - Number(a.near) || Number(b.films) - Number(a.films));

  return (
    <section className="st-section">
      <header className="st-shead">
        <span className="label">UGC</span>
        <h1>Find someone to film</h1>
        <p>Real people near you who already make videos like the one you need. Look for small accounts: they answer, and their followers live nearby.</p>
        <a className="lwa-btn" href="/studio/ugc">Write the script first</a>
      </header>

      <form className="cmp-form" onSubmit={(e) => { e.preventDefault(); void look(); }}>
        <div className="cmp-fields" data-go="">
          <label>What to film<input className="mkt-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Invoicing for freelancers" maxLength={80} /></label>
          <label>City or area<input className="mkt-input" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Indiranagar" maxLength={60} /></label>
          <button className="st-card-cta st-card-gen" type="submit" disabled={busy === "look"}>{busy === "look" ? "Looking…" : "Look"}</button>
        </div>
      </form>

      {err && <div className="lw-card lwa-note lwa-sev-critical" role="alert">{err}</div>}

      {searchNote && <p className="lw-muted cr-note">{searchNote}</p>}
      {found && (
        <>
          <h3 className="lw-h2 cmp-h3">On YouTube</h3>
          {found.length === 0 ? <p className="lw-muted cr-note">Nobody came up for that. Try fewer words, or a bigger area.</p> : (
            <>
              <div className="lw-cards">
                {found.map((f) => (
                  <div key={f.url} className="lw-card">
                    <div className="lw-card-h">{f.name}</div>
                    <div className="lw-meta lw-muted">{count(f.subscribers)}{f.matches > 1 ? ` · ${f.matches} videos on this` : ""}</div>
                    <p className="lw-hyp">Filmed: <a href={f.video.url} target="_blank" rel="noopener noreferrer">{f.video.title}</a></p>
                    <div className="lwa-actions"><a className="lwa-btn" href={f.url} target="_blank" rel="noopener noreferrer">Open channel</a><SaveButton url={f.url} name={f.name} /></div>
                  </div>
                ))}
              </div>
              <p className="lw-muted cr-note">Results and subscriber counts from YouTube. <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube Terms</a></p>
            </>
          )}
        </>
      )}

      {links.length > 0 && (
        <>
          <h3 className="lw-h2 cmp-h3">Where to look</h3>
          <ul className="cr-links">
            {links.map((l) => (
              <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer"><span>{l.where}</span><b>{l.label}</b><em>{l.why}</em></a></li>
            ))}
          </ul>
        </>
      )}

      <h3 className="lw-h2 cmp-h3">Your list</h3>
      <form className="lwa-row cr-add" onSubmit={async (e) => { e.preventDefault(); if (await post({ op: "save", url: link }, "add")) setLink(""); }}>
        <input className="mkt-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste an Instagram or YouTube profile link" aria-label="Profile link" required />
        <button className="st-card-cta" type="submit" disabled={busy === "add"}>Add</button>
      </form>
      {saved.length === 0 ? <p className="lw-muted cr-note">Nobody here yet. Find three or four people you like and add them, because not everyone answers.</p> : (
        <div className="lw-cards">
          {saved.map((s) => {
            const text = firstMessage({ name: s.name.startsWith("@") ? "" : s.name, business: profile?.name ?? "", about: profile?.oneLiner ?? "", site, topic });
            return (
              <div key={s.id} className={"lw-card" + (open === s.id ? " lwa-open" : "")}>
                <div className="lw-rec-top lwa-cardtop">
                  <span className="lw-card-h">{s.name}</span>
                  <select className="lwa-select" aria-label={`Stage for ${s.name}`} value={s.stage} onChange={(e) => post({ op: "stage", id: s.id, stage: e.target.value as Stage }, `s:${s.id}`)}>
                    {STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}
                  </select>
                </div>
                <div className="lwa-actions">
                  <a className="lwa-btn" href={s.url} target="_blank" rel="noopener noreferrer">Open profile</a>
                  <button className="lwa-btn" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? "Hide message" : "First message"}</button>
                  <button className="lwa-btn" disabled={busy === `r:${s.id}`} onClick={() => post({ op: "remove", id: s.id }, `r:${s.id}`)}>Remove</button>
                </div>
                {open === s.id && (
                  <div className="lwa-detail">
                    <pre className="cmp-body cmp-body-sm">{text}</pre>
                    <p className="lw-hyp">Fill in the parts in brackets, then send it from your own account. Populr doesn&apos;t send it for you.</p>
                    <div className="lwa-actions"><button className="lwa-btn" onClick={() => copy(s, text)}>{copied === s.id ? "Copied" : "Copy message"}</button></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <h3 className="lw-h2 cmp-h3">Creators who joined Populr</h3>
      {people.length === 0
        ? <p className="lw-muted cr-note">Nobody has joined yet, because this is new. Know someone who films? Send them to <a href="/creators">trypopulr.in/creators</a>.</p>
        : (
          <div className="lw-cards">
            {people.map(({ c, near }) => (
              <div key={c.id} className="lw-card">
                <div className="lw-rec-top lwa-cardtop"><span className="lw-card-h">{c.name}</span>{near && <span className="lw-chip">Near you</span>}</div>
                <div className="lw-meta lw-muted">{c.city}{c.languages ? ` · ${c.languages}` : ""}</div>
                <p className="lw-hyp">Films {c.niches.join(", ").toLowerCase()}.{c.rate ? ` Charges: ${c.rate}` : ""}</p>
                <div className="lwa-actions"><a className="lwa-btn" href={c.url} target="_blank" rel="noopener noreferrer">{c.handle}</a><SaveButton url={c.url} name={c.name} /></div>
              </div>
            ))}
          </div>
        )}
    </section>
  );
}
