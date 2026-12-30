"use client";
import { useRef, useState, type FormEvent } from "react";
import { headline, totals, type Market, type Receipt, type Sale } from "@/lib/lost-sales/shop";
import { ShareBar } from "../check/CheckClient";
import Slip, { Line, Reasons } from "./Slip";

// How often the page asks again by itself when it is busy, before it asks the person to come back.
const TURNS = 8;

type Said = { market?: Market; i?: number; sale?: Sale | null; receipt?: Receipt; error?: string; ask?: "sells" };

/** The form, then ten buyers paying one after another, then the receipt. */
export default function Shop({ initial = "", cta = "Send the buyers" }: { initial?: string; cta?: string }) {
  const [url, setUrl] = useState(initial);
  const [sells, setSells] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [paid, setPaid] = useState<Sale[]>([]);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const look = () => requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true); setWrong(null); setMarket(null); setPaid([]); setReceipt(null);
    const send = () => fetch("/api/lost-sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, sells: sells ?? "" }) }).catch(() => null);
    let r = await send();
    for (let turn = 1; r?.status === 503 && turn <= TURNS; turn++) {
      const d = await r.json().catch(() => null);
      setQueued(true);
      // Spread out, so everyone waiting doesn't knock in the same second.
      await new Promise((s) => setTimeout(s, ((Number(d?.wait) || 30) + Math.random() * 12) * 1000));
      r = await send();
    }
    setQueued(false);
    if (!r?.ok || !r.body) {
      const d = await r?.json().catch(() => null);
      setWrong(d?.message ?? "We couldn't reach the buyers. Check your connection and try again.");
      return setBusy(false);
    }
    // They all decide within a second or two. Letting them pay one at a time is the show.
    const waiting: Sale[] = [];
    let last: Receipt | null = null, ended = false, answered = false;
    const show = async () => {
      while (!ended || waiting.length) {
        const s = waiting.shift();
        if (s) setPaid((p) => [...p, s]);
        await new Promise((d) => setTimeout(d, s ? 650 : 80));
      }
    };
    const showing = show();
    const take = (line: string) => {
      const d = JSON.parse(line) as Said;
      if (d.market) { setMarket(d.market); look(); }
      if (d.sale) waiting.push(d.sale);
      if (d.receipt) { last = d.receipt; answered = true; }
      if (d.ask) { setSells(""); answered = true; }
      if (d.error) { setWrong(d.error); setMarket(null); answered = true; }
    };
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop() ?? "";
        for (const l of lines) if (l.trim()) take(l);
      }
    } catch { /* cut off part way: said below */ }
    ended = true;
    await showing;
    if (last) { setReceipt(last); look(); }
    else if (!answered) { setMarket(null); setWrong("The line dropped before they finished. Try again."); }
    setBusy(false);
  }

  const lost = receipt ? totals(receipt) : null;
  return (
    <>
      <form className="hm-form ls-form" onSubmit={submit}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourcompany.com" aria-label="Your website" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} required disabled={busy} />
        {sells !== null && <input value={sells} onChange={(e) => setSells(e.target.value)} placeholder="What do you sell?" aria-label="What do you sell?" maxLength={80} required autoFocus disabled={busy} />}
        <button type="submit" disabled={busy}>{queued ? "In the queue…" : busy ? "Shopping…" : cta}</button>
      </form>
      <p className="hm-note" role={wrong ? "alert" : "status"}>
        {wrong ?? (sells !== null && !busy && !receipt ? "That website turns readers away, so tell us what you sell and we'll go from there." : queued ? "Lots of people are sending buyers right now. You're in the queue, and yours will leave by themselves." : busy && !market ? "Reading your website to see who buys from you…" : "Free, no account. The money is pretend.")}
      </p>
      {(market || receipt) && (
        <div className="ls-live" ref={top}>
          {receipt && lost ? (
            <>
              <h2>{headline(receipt)}</h2>
              <Slip receipt={receipt} />
              <Next receipt={receipt} />
            </>
          ) : market && (
            <>
              <h2 role="status">{paid.length < 10 ? `Buyer ${paid.length + 1} of 10 is deciding…` : "Adding it up…"}</h2>
              <div className="ls-queue" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} data-you={paid[i]?.you} data-now={i === paid.length || undefined} />)}</div>
              <article className="sl sl-printing">
                <p className="sl-want">10 AI buyers want<br /><b>{market.sells}</b></p>
                <ol>{[...paid].reverse().map((s) => <Line key={s.who + s.budget} s={s} currency={market.currency} said />)}</ol>
              </article>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function Next({ receipt }: { receipt: Receipt }) {
  const t = totals(receipt);
  return (
    <div className="ls-next">
      <ShareBar path={receipt.typed ? "/lost-sales" : `/lost-sales/${receipt.domain}`} text={headline(receipt, receipt.domain)} />
      <Reasons receipt={receipt} />
      {t.lost > 0 && <p>{t.top && t.top.sales > 1 ? `${t.top.name} took ${t.top.sales} of them. ` : ""}Populr shows you what to change on your site so an AI can find you, and writes it for you.</p>}
      <div className="hm-acts-row">
        <a className="hm-btn" href={`/app?url=${encodeURIComponent(receipt.domain)}`}>See my plan, free</a>
        <a className="hm-btn hm-btn-line" href="/ai-report">Reports for bigger companies</a>
      </div>
    </div>
  );
}
