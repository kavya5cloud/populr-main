"use client";

import { useEffect, useRef, useState } from "react";
import { postsTo, type App, type Picture, type PictureKind } from "@/lib/live/types";
import { mailLink } from "@/lib/work/email";
import type { Work } from "@/lib/work/types";
import type { Account } from "./Autopilot";
import { LOOKS, told } from "./apps";
import type { Choice, Ready } from "./feed";

// One finished piece, big enough to read and change. What is here is what goes out.

const KIND: Record<PictureKind | "own", string> = { words: "Your words", site: "Your website", ai: "Drawn by AI", own: "Your photo" };

/** A photo off their phone, made small enough to send. */
async function shrink(file: File): Promise<string | null> {
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.86);
  } catch { return null; }
}

export function Copy({ text, label, big }: { text: string; label: string; big?: boolean }) {
  const [said, setSaid] = useState("");
  const copy = async () => { try { await navigator.clipboard.writeText(text); setSaid("Copied"); } catch { setSaid("Select it and copy it yourself"); } setTimeout(() => setSaid(""), 2_000); };
  return <button type="button" className={`lv-btn${big ? " big" : " quiet"}`} onClick={copy} disabled={!text.trim()}>{said || label}</button>;
}

export default function Big({ app, piece, brand, site, account, live, busy, onChange, onSend, onAgain, onClose }: {
  app: App; piece: Ready; brand: string; site: string; account?: Account; /** Populr can post here for somebody who connects it. */ live: boolean; busy: boolean;
  onChange: (p: Partial<Ready>) => void; onSend: () => void; onAgain: () => void; onClose: () => void;
}) {
  const look = LOOKS[app], noSite = told(site), box = useRef<HTMLDialogElement>(null), [drawing, setDrawing] = useState(false), [note, setNote] = useState("");
  useEffect(() => { box.current?.showModal(); }, []);
  const { made, text, pictures, chosen, sent, full } = piece, { work } = made, picture = chosen >= 0 ? pictures[chosen] : undefined, pictured = !!postsTo(app);
  const over = text.length > look.limit, mine = !!account, bare = app === "instagram" && !picture;

  const add = (c: Choice) => { const rest = pictures.filter((x) => x.kind !== c.kind); onChange({ pictures: [...rest, c], chosen: rest.length }); setNote(""); };
  const own = async (f: File | undefined) => { if (!f) return; const image = await shrink(f); if (image) add({ kind: "own", image, alt: "" }); else setNote("That photo didn't open. Use a JPG or a PNG."); };
  const ask = async (path: string, body: object, failed: string) => {
    setDrawing(true); setNote("");
    try { const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), d = await r.json().catch(() => null) as { picture?: Picture; work?: Work; hint?: string } | null; if (!d?.picture && !d?.work) setNote(d?.hint ?? failed); return d; }
    catch { setNote(failed); return null; } finally { setDrawing(false); }
  };
  const draw = async () => { const d = await ask("/api/live/picture", { title: made.title, text, brand }, "The picture didn't come out. Try again in a minute."); if (d?.picture) add(d.picture); };
  const whole = async () => { const d = await ask("/api/agents/work", { url: site, brand, job: { agent: "articles", title: made.title, quote: made.quote } }, "The page didn't come out. Try again in a minute."); if (d?.work) onChange({ text: d.work.text, made: { ...made, work: d.work }, full: true }); };

  // The words may have been changed since, so links that carry them are made again here.
  const link = app === "x" ? { href: `https://x.com/intent/post?text=${encodeURIComponent(text)}`, label: "Open in X" } : app === "email" ? { href: mailLink(text), label: "Open in your email" } : work.link ?? look.open;
  const save = picture && <a className="lv-btn quiet" href={picture.image} download={`${app}-post.${picture.image.startsWith("data:image/png") ? "png" : "jpg"}`}>Save the picture</a>;

  return (
    <dialog ref={box} className="wl-big" aria-labelledby="wl-big-h" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <div className="wl-big-in">
        <header style={{ "--c": look.colour } as React.CSSProperties}><span className="wl-mark">{look.mark}</span><h2 id="wl-big-h">{made.title}</h2><button type="button" className="wl-x" onClick={() => box.current?.close()}>Close</button></header>

        <div className={pictured ? "wl-two" : undefined}>
          <div>
            {app === "google" ? (
              <>
                {work.google && <div className="wl-was"><p>Google shows this now</p><b>{work.google.was.title || "Nothing"}</b><span>{work.google.was.description || "No description"}</span><p>After the fix</p><b>{work.google.title}</b><span>{work.google.description}</span></div>}
                {work.paste && <pre className="wl-code">{work.paste}</pre>}
                <p className="wl-how">{work.text}</p>
              </>
            ) : (
              <label className="wl-edit"><span className="sr">The words</span><textarea value={text} onChange={(e) => onChange({ text: e.target.value })} readOnly={sent?.ok} /></label>
            )}
            {over && <p className="lv-warn" role="alert">{look.name} takes {look.limit.toLocaleString("en")} characters. This is {text.length.toLocaleString("en")}.</p>}
            {work.confirm.length > 0 && <div className="lv-warn"><b>Is this true?</b> {noSite ? "You didn't say it" : "Your site doesn't say it"}: {work.confirm.map((c) => `“${c}”`).join(", ")}</div>}
            {work.unchecked && <div className="lv-warn"><b>Read it closely.</b> The check against {noSite ? "what you wrote" : "your site"} couldn&apos;t be made this time.</div>}
            {(work.cut?.length ?? 0) > 0 && <details className="wl-cut"><summary>Left out {work.cut!.length === 1 ? "one line" : `${work.cut!.length} lines`} {noSite ? "you didn't say" : "your site doesn't say"}</summary><ul>{work.cut!.map((c) => <li key={c.said}>{c.said}</li>)}</ul></details>}
          </div>

          {pictured && <div>
            {picture && <img className="wl-big-pic" src={picture.image} alt={picture.alt || "The picture you chose"} />}
            {!sent?.ok && <>
              <div className="lv-picks" role="group" aria-label="Choose a picture">
                {pictures.map((p, i) => <button type="button" key={p.kind} aria-pressed={chosen === i} onClick={() => onChange({ chosen: i })}><img src={p.image} alt="" />{KIND[p.kind]}</button>)}
                {app !== "instagram" && <button type="button" aria-pressed={chosen < 0} onClick={() => onChange({ chosen: -1 })}><i />No picture</button>}
              </div>
              <div className="lv-more">
                <label className="lv-btn quiet">Use my own photo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { void own(e.target.files?.[0]); e.target.value = ""; }} /></label>
                {piece.canDraw && <button type="button" className="lv-btn quiet" onClick={draw} disabled={drawing}>{drawing ? "Drawing…" : "Draw one with AI"}</button>}
              </div>
              {picture?.kind === "ai" && <p className="lv-small">This is a drawing made by AI, not a photo of your business.</p>}
            </>}
          </div>}
        </div>

        {note && <p className="lv-warn" role="alert">{note}</p>}
        {sent && <p className={sent.ok ? "lv-ok" : "lv-warn"} role="status">{sent.text} {sent.link && <a href={sent.link} target="_blank" rel="noopener noreferrer">See it</a>}</p>}
        <footer>
          {mine ? !sent?.ok && <button type="button" className="lv-btn" onClick={onSend} disabled={busy || over || bare || !text.trim()}>{busy ? "Posting…" : "Approve and post"}</button>
            : app === "blog" && !full && !noSite ? <button type="button" className="lv-btn" onClick={whole} disabled={drawing}>{drawing ? "Writing the page…" : "Write the whole page"}</button>
              : app === "google" ? work.paste && <Copy text={work.paste} label="Copy the fix" />
                : <Copy text={text} label="Copy the words" />}
          {mine || (app === "blog" && !full && !noSite) ? <Copy text={text} label="Copy the words" /> : null}
          {save}
          {link && !mine && <a className="lv-btn quiet" href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>}
          {work.find && <a className="lv-btn quiet" href={work.find.href}>{work.find.label}</a>}
          {app !== "google" && !sent?.ok && <button type="button" className="lv-link" onClick={onAgain}>Write a different one</button>}
        </footer>
        {mine && !sent?.ok && <p className="lv-small">Goes to {look.name} as {account.handle}, right away.</p>}
        {!mine && live && <p className="lv-small"><a href="/studio/integrations">Connect {look.name}</a> and Populr can post this for you.</p>}
        {mine && bare && <p className="lv-small">Instagram needs a picture with every post. Choose one, or use your own photo.</p>}
        {!mine && !live && postsTo(app) && <p className="lv-small">Populr can&apos;t post to {look.name} for you yet. Copy the words, save the picture, and post it yourself.</p>}
        {app === "reddit" && <p className="lv-small">Reddit bans accounts that post automatically, so a person sends this one.</p>}
      </div>
    </dialog>
  );
}
