"use client";

import { useEffect, useMemo, useState } from "react";
import { FREE_TOOLS, toolPath } from "@/lib/tools/catalog";

// /admin/growth — accounts against the 1,000 goal, and which channels bring them.
// Read top to bottom: where we are, the pace, then what's working. Every post gets its own
// tagged link from the builder at the bottom, so its signups show up under its name.

type Row = { visits: number; checks: number; drafts: number; signups: number };
type Data = {
  days: number; goal: number; real: number;
  accounts: { total: number; testLike: number; last7: number; last14: number; daily: { day: string; n: number }[] } | null;
  pace: { perDay: number; daysToGoal: number | null };
  steps: Row;
  bySource: (Row & { source: string })[];
  byCampaign: (Row & { source: string; campaign: string })[];
  byLanding: (Row & { landing: string })[];
};

const SITE = "https://www.trypopulr.in";
const PAGES: [string, string][] = [
  ["/check", "Free SEO & AI check"],
  ["/", "Home"],
  ["/research/ai-crawlers-india", "Research: AI crawlers on India's top sites"],
  ["/tools", "All free tools"],
  ...FREE_TOOLS.map((t) => [toolPath(t.slug), t.name] as [string, string]),
  ["/developers", "For developers (editor extension)"],
];
const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const STEPS: [keyof Row, string][] = [["visits", "Visited"], ["checks", "Gave their site"], ["drafts", "Had something written"], ["signups", "Signed up"]];
const Heads = () => <>{STEPS.map(([k, l]) => <th key={k}>{l}</th>)}</>;
const Cells = ({ r }: { r: Row }) => <>{STEPS.map(([k]) => <td key={k}>{r[k]}</td>)}</>;

export default function Growth() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [state, setState] = useState<"loading" | "forbidden" | "error" | "ok">("loading");
  const [channel, setChannel] = useState("linkedin");
  const [page, setPage] = useState("/check");
  const [post, setPost] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setState("loading");
    fetch(`/api/admin/growth?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 403) return setState("forbidden");
        if (!r.ok) return setState("error");
        setData(await r.json());
        setState("ok");
      })
      .catch(() => setState("error"));
  }, [days]);

  const link = useMemo(() => {
    const u = new URL(page, SITE);
    u.searchParams.set("utm_source", channel);
    if (slug(post)) u.searchParams.set("utm_campaign", slug(post));
    return u.toString();
  }, [channel, page, post]);

  const pct = data ? Math.min(100, (data.real / data.goal) * 100) : 0;
  const peak = data?.accounts?.daily.reduce((m, d) => Math.max(m, d.n), 0) || 1;

  return (
    <div className="appui">
      <main className="mu">
        <header className="mu-head">
          <div>
            <p className="mu-eyebrow">Admin</p>
            <h1>Growth</h1>
            <p className="mu-sub">Accounts toward the goal, and the channels that bring them. Channel counts only — nothing about anyone.</p>
          </div>
          <div className="mu-range" role="group" aria-label="Window">
            {[7, 30, 90].map((d) => (
              <button key={d} className={d === days ? "on" : ""} onClick={() => setDays(d)}>{d} days</button>
            ))}
          </div>
        </header>

        {state === "forbidden" && <p className="mu-note">Admins only. Sign in with an account listed in ADMIN_EMAILS.</p>}
        {state === "error" && <p className="mu-note">Couldn&apos;t load growth numbers. Try again in a moment.</p>}
        {state === "loading" && <div className="mu-skel" aria-busy="true" />}

        {state === "ok" && data && (
          <>
            <section className="mu-card gr-goal">
              <div className="gr-goal-head">
                <span className="gr-big">{data.real.toLocaleString("en-IN")}</span>
                <span className="gr-of">of {data.goal.toLocaleString("en-IN")} accounts</span>
              </div>
              <div className="gr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={data.goal} aria-valuenow={data.real}><i style={{ width: `${pct}%` }} /></div>
              <p className="mu-foot">
                {data.accounts ? `${data.accounts.last7} new in the last 7 days. ` : ""}
                {data.pace.daysToGoal ? `At the last 14 days' pace (${data.pace.perDay} a day), the goal is ${data.pace.daysToGoal} days away.` : "No signups in the last 14 days, so there's no pace to project yet."}
                {data.accounts?.testLike ? ` ${data.accounts.testLike} test-looking accounts aren't counted.` : ""}
              </p>
            </section>

            <section className="mu-card">
              <h2>New accounts by day</h2>
              {!data.accounts?.daily.length ? <p className="mu-empty">No new accounts in this window.</p> : (
                <ol className="gr-days">
                  {data.accounts.daily.map((d) => (
                    <li key={d.day} title={`${d.day}: ${d.n}`}><i style={{ height: `${Math.max(6, (d.n / peak) * 100)}%` }} /><span>{d.day.slice(5)}</span></li>
                  ))}
                </ol>
              )}
            </section>

            <section className="mu-card">
              <h2>Where people stop</h2>
              <div className="gr-scroll"><table className="mu-table">
                <thead><tr><Heads /></tr></thead>
                <tbody><tr><Cells r={data.steps} /></tr></tbody>
              </table></div>
              <p className="mu-foot">Visits, and things written before signing up, are counted from 26 December 2026.</p>
            </section>

            <div className="mu-two">
              <section className="mu-card">
                <h2>Channels</h2>
                {data.bySource.length === 0 ? <p className="mu-empty">Nothing counted yet. Signups, and people who tried their site, show here from now on.</p> : (
                  <div className="gr-scroll"><table className="mu-table">
                    <thead><tr><th>Channel</th><Heads /></tr></thead>
                    <tbody>{data.bySource.map((r) => <tr key={r.source}><td><code>{r.source}</code></td><Cells r={r} /></tr>)}</tbody>
                  </table></div>
                )}
              </section>
              <section className="mu-card">
                <h2>Landing pages</h2>
                {data.byLanding.length === 0 ? <p className="mu-empty">Nothing counted yet.</p> : (
                  <div className="gr-scroll"><table className="mu-table">
                    <thead><tr><th>First page</th><Heads /></tr></thead>
                    <tbody>{data.byLanding.map((r) => <tr key={r.landing}><td><code>{r.landing}</code></td><Cells r={r} /></tr>)}</tbody>
                  </table></div>
                )}
              </section>
            </div>

            <section className="mu-card">
              <h2>Posts</h2>
              {data.byCampaign.length === 0 ? <p className="mu-empty">No tagged links used yet. Make one below for each post.</p> : (
                <div className="gr-scroll"><table className="mu-table">
                  <thead><tr><th>Post</th><th>Channel</th><Heads /></tr></thead>
                  <tbody>{data.byCampaign.map((r) => <tr key={`${r.source}/${r.campaign}`}><td><code>{r.campaign}</code></td><td>{r.source}</td><Cells r={r} /></tr>)}</tbody>
                </table></div>
              )}
            </section>
          </>
        )}

        <section className="mu-card gr-builder">
          <h2>Link for a post</h2>
          <p className="mu-foot">Use a fresh link in every post, so its signups show up under its name above.</p>
          <div className="gr-fields">
            <label>Channel
              <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                <option value="linkedin">LinkedIn</option><option value="x">X</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option>
              </select>
            </label>
            <label>Page
              <select value={page} onChange={(e) => setPage(e.target.value)}>{PAGES.map(([p, l]) => <option key={p} value={p}>{l}</option>)}</select>
            </label>
            <label className="wide">Post name
              <input value={post} onChange={(e) => setPost(e.target.value)} placeholder="ai-crawlers-amazon" />
            </label>
          </div>
          <div className="gr-link">
            <code>{link}</code>
            <button onClick={() => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </section>
      </main>
    </div>
  );
}
