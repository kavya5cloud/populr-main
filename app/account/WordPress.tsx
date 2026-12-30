"use client";

import { useEffect, useState, type FormEvent } from "react";

// Connecting a WordPress site, so finished articles can be saved there as drafts.
//
// Two steps, because the second needs something only their own site can give: they approve Populr
// in WordPress, it shows them a password made for us, and they paste it here. It is never their
// login password, and this screen never gets it back.

type Site = { home: string; name: string; user: string; problem: string | null };
type Found = { name: string; home: string; approve: string | null };

const host = (u: string) => { try { const x = new URL(u); return x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, ""); } catch { return u; } };

export default function WordPress() {
  const [state, setState] = useState<{ available: boolean; site: Site | null } | null>(null);
  const [url, setUrl] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"find" | "connect" | "remove" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/wordpress", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (d?.ok) { setState(d); if (d.site?.problem) setUrl(d.site.home); } }).catch(() => {});
  }, []);

  async function send(what: "find" | "connect" | "remove", body?: object) {
    setBusy(what); setErr(null);
    try {
      const r = await fetch("/api/wordpress", { method: what === "remove" ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const d = await r.json();
      if (!d?.ok) setErr(d?.message ?? "That didn't work. Nothing was changed.");
      else if (d.found) setFound(d.found);
      else { setState(d); setFound(null); setUser(""); setPassword(""); setUrl(""); }
    } catch { setErr("We couldn't reach Populr. Nothing was changed."); }
    setBusy(null);
  }

  if (!state || (!state.available && !state.site)) return null;
  const { site } = state, working = busy !== null;

  return (
    <div className="acct-card" id="wordpress">
      <div className="acct-label">WordPress</div>

      {site && (
        <div className="aik-on">
          <div><b>{site.name}</b><span>{host(site.home)}, as {site.user}</span></div>
          <em data-tone={site.problem ? "bad" : "ok"}>{site.problem ? "Not working" : "Connected"}</em>
        </div>
      )}
      {site?.problem && <p className="aik-bad">{site.problem}</p>}

      {site && !site.problem ? (
        <>
          <p className="acct-dim">Open a finished article and press &quot;Save to WordPress&quot;. It arrives as a draft, and you publish it.</p>
          <div className="aik-acts"><button className="acct-btn" onClick={() => send("remove")} disabled={working}>{busy === "remove" ? "Removing…" : "Disconnect"}</button></div>
        </>
      ) : !found ? (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send("find", { url }); }}>
          {!site && <p className="aik-lead">Save finished articles to your WordPress site as drafts, without copying and pasting.</p>}
          <label className="aik-key"><span>Your WordPress address</span><input value={url} onChange={(e) => { setUrl(e.target.value); setErr(null); }} placeholder="yourbusiness.com" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} /></label>
          <div className="aik-acts">
            <button className="acct-btn pri" disabled={working || !url.trim()}>{busy === "find" ? "Looking for WordPress…" : "Continue"}</button>
            {site && <button type="button" className="acct-btn" onClick={() => send("remove")} disabled={working}>{busy === "remove" ? "Removing…" : "Disconnect"}</button>}
          </div>
        </form>
      ) : (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send("connect", { url, user, password }); }}>
          <p className="aik-lead">We found <b>{found.name}</b>. Now let Populr in:</p>
          <ol className="wp-steps">
            {found.approve
              ? <li><a href={found.approve} target="_blank" rel="noopener noreferrer">Open the approval page on your site</a> and press &quot;Yes, I approve&quot;.</li>
              : <li>In WordPress, open Users, then Profile. Under Application Passwords, type Populr and press Add.</li>}
            <li>WordPress shows a new password. Copy it and paste it below. It isn&apos;t the one you log in with.</li>
          </ol>
          <label className="aik-key"><span>Your WordPress username</span><input value={user} onChange={(e) => { setUser(e.target.value); setErr(null); }} autoComplete="off" autoCapitalize="none" spellCheck={false} data-1p-ignore data-lpignore="true" /></label>
          <label className="aik-key"><span>The new password</span><input type="password" value={password} onChange={(e) => { setPassword(e.target.value); setErr(null); }} placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" /></label>
          <div className="aik-acts">
            <button className="acct-btn pri" disabled={working || !user.trim() || password.trim().length < 16}>{busy === "connect" ? "Checking with WordPress…" : "Connect"}</button>
            <button type="button" className="acct-btn" onClick={() => { setFound(null); setErr(null); }} disabled={working}>Another address</button>
          </div>
        </form>
      )}

      {err && <p className="aik-bad" role="alert">{err}</p>}
      <p className="aik-small">
        {site && !site.problem
          ? "You can also take the password back in WordPress, under Users, then Profile."
          : "Populr only saves drafts: it never publishes, deletes or changes your other posts. We keep the password encrypted. A user with the Contributor role is enough, and is the safest choice."}
      </p>
    </div>
  );
}
