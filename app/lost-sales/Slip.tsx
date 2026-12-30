import { headline, money, totals, type Receipt, type Sale } from "@/lib/lost-sales/shop";

// The receipt. The same one is printed live, shown on a shared link, and drawn on the picture
// a link shows, so what someone shares is what they saw.

const short = (who: string) => who.replace(/^an? /i, "").replace(/^./, (c) => c.toUpperCase());

/** Bars that belong to one website. Decoration: nothing scans it. */
export function bars(domain: string): number[] {
  let h = 7;
  return Array.from({ length: 46 }, (_, i) => { h = (h * 31 + domain.charCodeAt(i % domain.length) + i) % 9973; return 1 + (h % 4); });
}

/** `said` prints the buyer's reason too. The finished receipt leaves it off, so it fits in one screenshot. */
export function Line({ s, currency, said }: { s: Sale; currency: string; said?: boolean }) {
  return (
    <li data-you={s.you}>
      <span className="sl-who">{short(s.who)}</span>
      <span className="sl-row"><b>{s.you === "bought" ? `Bought from you: ${s.bought}` : `Bought ${s.bought}`}</b><i>{money(s.budget, currency)}</i></span>
      {said && s.why && <q>{s.why}</q>}
      {s.you === "looked" && <span className="sl-near">Looked at you, and moved on.</span>}
    </li>
  );
}

export function Reasons({ receipt: r }: { receipt: Receipt }) {
  return (
    <details className="ls-why">
      <summary>Read why each of them chose</summary>
      <ul>{r.sales.map((s, i) => <li key={i}><b>{s.bought}</b> <span>{short(s.who)}, who said: {s.trouble}</span><q>{s.why}</q>{s.looked.length > 0 && <span>Also looked at {s.looked.join(", ")}.</span>}</li>)}</ul>
    </details>
  );
}

export default function Slip({ receipt: r }: { receipt: Receipt }) {
  const t = totals(r), when = new Date(r.at);
  return (
    <article className="sl" aria-label={headline(r, r.domain)}>
      <header>
        <p className="sl-shop">{t.won > t.lost ? "Sales receipt" : "Lost sales receipt"}</p>
        <p>{r.domain}</p>
        <p>{when.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</p>
      </header>
      <p className="sl-want">{r.sales.length} AI buyers wanted<br /><b>{r.sells}</b></p>
      <ol>{r.sales.map((s, i) => <Line key={i} s={s} currency={r.currency} />)}</ol>
      <dl>
        <div><dt>Thought of you</dt><dd>{t.thought} of {r.sales.length}</dd></div>
        <div><dt>Bought from you</dt><dd>{t.won} of {r.sales.length}</dd></div>
        {t.won > 0 && <div><dt>You sold</dt><dd>{money(t.wonMoney, r.currency)}</dd></div>}
        <div className="sl-total"><dt>You lost</dt><dd>{money(t.lostMoney, r.currency)}</dd></div>
      </dl>
      <div className="sl-bars" aria-hidden="true">{bars(r.domain).map((w, i) => <i key={i} style={{ flexGrow: w }} />)}</div>
      <footer>Pretend money. Real AI answers.<br />trypopulr.in/lost-sales</footer>
    </article>
  );
}
