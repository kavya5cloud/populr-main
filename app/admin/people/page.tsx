"use client";

import { useCallback, useState } from "react";
import { usePoll } from "@/app/components/usePoll";
import type { Person } from "@/lib/growth/people";

// /admin/people — the page to keep open: who is here now, what today looks like, and everyone who
// has an account. It brings itself up to date, and it is made to be read on a phone.

type Counts = { visit: number; check: number; draft: number; signup: number; from: { source: string; count: number }[] };
type Data = { at: number; people: Person[] | null; today: Counts; yesterday: Counts; week: Counts };

const HERE = 10 * 60_000, DAY = 86_400_000;
const FROM: Record<string, string> = { fb: "Facebook", facebook: "Facebook", ig: "Instagram", instagram: "Instagram", x: "X", twitter: "X", linkedin: "LinkedIn", google: "Google", direct: "typing the address", unknown: "somewhere we can't see", whatsapp: "WhatsApp", email: "Email" };
const from = (s: string) => FROM[s] ?? s;
const APP: Record<string, string> = { linkedin: "LinkedIn", x: "X", instagram_business: "Instagram", facebook_pages: "Facebook", threads: "Threads", pinterest: "Pinterest" };
function ago(t: number, now: number): string {
  const m = Math.round((now - t) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60); if (h < 24) return h === 1 ? "an hour ago" : `${h} hours ago`;
  const d = Math.round(h / 24); if (d < 31) return d === 1 ? "yesterday" : `${d} days ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
const some = (n: number, one: string, many = `${one}s`) => (n ? [`${n} ${n === 1 ? one : many}`] : []);

function Row({ p, now }: { p: Person; now: number }) {
  const made = [...some(p.posts, "post sent", "posts sent"), ...some(p.drafts, "draft"), ...some(p.asked, "AI action")], here = p.seen !== null && now - p.seen < HERE;
  return (
    <li data-here={here || undefined}>
      <p className="pp-who"><b>{p.business || p.site || p.email.split("@")[0]}</b>{p.paying && <i>Paying</i>}{here && <i data-on>Here now</i>}</p>
      <p><a href={`mailto:${p.email}`}>{p.email}</a>{p.site && <> · <a href={`https://${p.site}`} target="_blank" rel="noopener noreferrer nofollow">{p.site}</a></>}</p>
      <p>Joined {ago(p.joined, now)}{p.source && p.source !== "unknown" ? ` from ${from(p.source)}` : ""}. {p.seen === null ? "Hasn't used it since." : here ? "" : `Last here ${ago(p.seen, now)}.`}{p.days > 1 ? ` Came back on ${p.days - 1} other ${p.days === 2 ? "day" : "days"}.` : ""}</p>
      <p>{made.length ? made.join(", ") : "Hasn't made anything yet"}{p.accounts.length ? `. Connected ${p.accounts.map((a) => APP[a] ?? a).join(", ")}` : ""}.</p>
    </li>
  );
}

export default function People() {
  const [data, setData] = useState<Data | null>(null), [state, setState] = useState<"loading" | "forbidden" | "error" | "ok">("loading"), [tests, setTests] = useState(false), [find, setFind] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/people", { cache: "no-store" });
      if (r.status === 403) return setState("forbidden");
      if (!r.ok) throw new Error();
      setData(await r.json()); setState("ok");
    } catch { setState((s) => (s === "ok" ? s : "error")); }
  }, []);
  usePoll(load, 30_000);

  const now = data?.at ?? 0, all = data?.people ?? [], real = all.filter((p) => !p.test), here = real.filter((p) => p.seen !== null && now - p.seen < HERE);
  const q = find.trim().toLowerCase(), shown = (tests ? all : real).filter((p) => !q || `${p.email} ${p.site} ${p.business}`.toLowerCase().includes(q)), joined = (n: number) => real.filter((p) => now - p.joined < n * DAY).length;
  const t = data?.today, y = data?.yesterday, STEPS: [keyof Omit<Counts, "from">, string][] = [["visit", "came to the site"], ["check", "typed their website"], ["draft", "had something written"], ["signup", "made an account"]];
  return (
    <div className="appui">
      <main className="mu">
        <header className="mu-head">
          <div>
            <p className="mu-eyebrow">Admin</p>
            <h1>People</h1>
            <p className="mu-sub">Who is using Populr. This page updates by itself. <a href="/admin/growth">See which posts and channels bring them</a></p>
          </div>
        </header>

        {state === "forbidden" && <p className="mu-note">Only the owner can open this. <a href="/app?signin=1&next=%2Fadmin%2Fpeople">Log in</a> with an address listed in ADMIN_EMAILS.</p>}
        {state === "error" && <p className="mu-note">This didn&apos;t load. It will try again in half a minute.</p>}
        {state === "loading" && <div className="mu-skel" aria-busy="true" />}

        {state === "ok" && data && t && y && <>
          <section className="mu-card">
            <h2>Today</h2>
            <dl className="pp-today">{STEPS.map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{t[k]}</dd><dd>{y[k]} yesterday, {data.week[k]} this week</dd></div>)}</dl>
            <p className="mu-foot">{t.from.length ? `Today they came from ${t.from.map((f) => `${from(f.source)} (${f.count})`).join(", ")}. ` : ""}A day here starts at half past five in the morning, India time.</p>
          </section>

          <section className="mu-card">
            <h2>{here.length ? `${here.length} ${here.length === 1 ? "person is" : "people are"} here now` : "Nobody with an account is here right now"}</h2>
            {here.length > 0 && <ul className="pp-list">{here.map((p) => <Row key={p.id} p={p} now={now} />)}</ul>}
          </section>

          <section className="mu-card">
            <div className="pp-head"><h2>{real.length} accounts</h2><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an email or website" aria-label="Find an email or website" /></div>
            <p className="mu-foot">{joined(7)} joined in the last 7 days, {joined(30)} in the last 30. {real.filter((p) => p.paying).length} paying.</p>
            {shown.length ? <ul className="pp-list">{shown.map((p) => <Row key={p.id} p={p} now={now} />)}</ul> : <p className="mu-empty">{q ? "Nobody matches that." : "No accounts yet."}</p>}
            {all.length > real.length && <button type="button" className="pp-more" onClick={() => setTests(!tests)}>{tests ? "Hide" : "Show"} {all.length - real.length === 1 ? "one test account" : `${all.length - real.length} test accounts`}</button>}
          </section>
        </>}
      </main>
    </div>
  );
}
