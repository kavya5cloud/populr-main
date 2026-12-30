"use client";

import { useEffect, useRef, useState } from "react";

// Sends a finished article to the workspace's WordPress as a draft, and hands back the link to it.

type Said = { tone: "ok" | "bad"; text: string; edit?: string; fix?: { href: string; label: string } };

const SAID: Record<string, string> = {
  new: "Saved as a draft. Nothing is published until you press Publish in WordPress.",
  updated: "Your draft in WordPress now has this version.",
  theirs: "This one is already in WordPress and has changed there since, so we left it alone.",
};

export default function SaveToWordPress({ title, text }: { title: string; text: string }) {
  const [site, setSite] = useState<"asking" | "none" | "off" | { name: string }>("asking");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const going = useRef(false);

  useEffect(() => {
    let here = true;
    fetch("/api/wordpress", { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (here) setSite(!d?.ok || (!d.available && !d.site) ? "off" : d.site && !d.site.problem ? { name: d.site.name } : "none");
    }).catch(() => { if (here) setSite("off"); });
    return () => { here = false; };
  }, []);

  async function save() {
    if (going.current) return;
    going.current = true; setBusy(true); setSaid(null);
    try {
      const r = await fetch("/api/wordpress/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, text }) });
      const d = await r.json().catch(() => null);
      if (d?.ok) setSaid({ tone: d.outcome === "theirs" ? "bad" : "ok", text: SAID[d.outcome] ?? SAID.new, edit: d.edit });
      else setSaid({
        tone: "bad", text: d?.message ?? d?.hint ?? "That didn't work. Check your WordPress drafts before trying again.",
        fix: r.status === 402 ? { href: "/account", label: "See your plan" } : r.status === 409 ? { href: "/account#wordpress", label: "Connect again" } : undefined,
      });
    } catch { setSaid({ tone: "bad", text: "We lost the connection. Check your WordPress drafts before trying again." }); }
    going.current = false; setBusy(false);
  }

  if (site === "asking" || site === "off") return null;
  return (
    <div className="doc-foot">
      {site === "none"
        ? <a className="td-do" href="/account#wordpress">Connect WordPress</a>
        : <button className="td-go" onClick={() => void save()} disabled={busy}>{busy ? <><span className="btn-spin" aria-hidden="true" /> Saving to WordPress</> : said?.tone === "ok" ? "Save again" : "Save to WordPress"}</button>}
      {said?.edit && <a className="td-do" href={said.edit} target="_blank" rel="noopener noreferrer">Open it in WordPress</a>}
      {said?.fix && <a className="td-do" href={said.fix.href}>{said.fix.label}</a>}
      <p role="status" data-tone={said?.tone}>{said?.text ?? (site === "none" ? "Then articles like this one go to your site as drafts, without copying." : `Goes to ${site.name} as a draft. You publish it.`)}</p>
    </div>
  );
}
