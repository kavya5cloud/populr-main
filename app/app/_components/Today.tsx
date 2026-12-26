"use client";

import { useEffect, useRef } from "react";
import { AGENTS } from "../_lib/catalog";
import { pickToday } from "@/lib/work/pick";
import type { Board, Job } from "@/lib/work/types";

// What's worth doing today, and where each suggestion came from.
//
// The board used to be eight closed boxes with two generic lines in each. Nothing on it said
// why, so nothing on it could be believed. Every line here shows the words on the business's
// own site it came from, or what was measured.

const agentOf = (id: string) => AGENTS.find((a) => a.id === id);
const pathOf = (u: string) => { try { const p = new URL(u); return p.pathname === "/" ? p.hostname.replace(/^www\./, "") : p.pathname; } catch { return u; } };
const buttonFor = (j: Job) => (j.agent === "ugc" ? "Make the video" : j.agent === "seo" || j.agent === "geo" ? "Show me the fix" : "Write it");

export function ago(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  if (m < 2) return "just now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} ${h === 1 ? "hour" : "hours"} ago` : h < 48 ? "yesterday" : `${Math.round(h / 24)} days ago`;
}

function Who({ id }: { id: string }) {
  const a = agentOf(id);
  return (
    <span className="td-who">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">{a?.icon}</svg>
      {a?.name.replace(/ Agent$/, "") ?? id}
    </span>
  );
}

function Source({ job }: { job: Job }) {
  if (!job.quote) return null;
  return (
    <blockquote className="td-quote">
      “{job.quote.text}”
      <a href={job.quote.url} target="_blank" rel="noopener noreferrer">{pathOf(job.quote.url)}</a>
    </blockquote>
  );
}

type Props = {
  board: Board | null;
  /** The id of the job being written. */
  busy: string;
  done: ReadonlySet<string>;
  refreshing: boolean;
  error: string;
  onWork: (job: Job) => void;
  onRefresh: () => void;
  /** No account yet: writing comes before filming, because it can be done for them on the spot. */
  visitor?: boolean;
};

/** Long enough for a full minute's limit to free up, and spread out so a crowd doesn't return as one. */
const RETRY_MS = () => 25_000 + Math.random() * 20_000;

export default function Today({ board, busy, done, refreshing, error, onWork, onRefresh, visitor }: Props) {
  // The writers were full. Ask again once, without making anyone sit and press a button.
  const retry = useRef(onRefresh), tried = useRef(false);
  useEffect(() => { retry.current = onRefresh; });
  const waiting = board?.ideasMissing === "busy" && !refreshing;
  useEffect(() => {
    if (!waiting || tried.current) return;
    const id = setTimeout(() => { tried.current = true; retry.current(); }, RETRY_MS());
    return () => clearTimeout(id);
  }, [waiting]);

  if (!board) {
    return (
      <div className="td-empty" role="status">
        {refreshing ? <><span className="btn-spin" aria-hidden="true" /> Reading your site and checking it.</> : (
          <>
            <p>{error || "Nobody has read your site yet today."}</p>
            <button className="td-go" onClick={onRefresh}>Read my site</button>
          </>
        )}
      </div>
    );
  }

  const top = pickToday(board.jobs, done);
  if (visitor) top.sort((a, b) => Number(a.agent === "ugc") - Number(b.agent === "ugc"));
  const rest = board.jobs.filter((j) => !top.includes(j) && !done.has(j.id));
  const act = (j: Job, big = false) => (
    <button className={big ? "td-go" : "td-do"} disabled={Boolean(busy)} onClick={() => onWork(j)} aria-label={`${buttonFor(j)}: ${j.title}`}>
      {busy === j.id ? <><span className="btn-spin" aria-hidden="true" /> {j.agent === "seo" || j.agent === "geo" ? "Working it out" : "Writing and checking"}</> : buttonFor(j)}
    </button>
  );

  return (
    <div className="td">
      <div className="td-read">
        {board.pages.length > 0 ? (
          <details>
            <summary>Read {board.pages.length} {board.pages.length === 1 ? "page" : "pages"} of {board.domain} and ran {board.checks.length} checks, {ago(board.at)}</summary>
            <ul>{board.pages.map((p) => <li key={p.url}><a href={p.url} target="_blank" rel="noopener noreferrer">{p.title || pathOf(p.url)}</a></li>)}</ul>
          </details>
        ) : <span>Your site didn&apos;t open, so this comes from what you told us.</span>}
        {!visitor && <button className="td-link" onClick={onRefresh} disabled={refreshing}>{refreshing ? "Reading it again" : "Read it again"}</button>}
      </div>

      {top.length > 0 && (
        <ol className="td-top">
          {top.map((j) => (
            <li key={j.id}>
              <Who id={j.agent} />
              <h3>{j.title}</h3>
              <Source job={j} />
              {j.why && <p>{j.why}</p>}
              {act(j, true)}
            </li>
          ))}
        </ol>
      )}

      {board.ideasMissing && (
        <div className="td-note" role="status">
          <p>{board.ideasMissing === "no_text"
            ? "There were almost no words on your pages to work from, so there are no writing ideas. If your site is built in the browser, search engines may be seeing the same empty page."
            : "The writing agents are busy right now, so today only shows what was measured. We'd rather leave a gap than fill it with something generic."}</p>
          {board.ideasMissing === "busy" && <button className="td-link" onClick={onRefresh} disabled={refreshing}>{refreshing ? "Trying again" : "Try again"}</button>}
        </div>
      )}

      {rest.length > 0 && (
        <section className="td-rest" aria-labelledby="td-more">
          <h2 id="td-more">Also worth doing</h2>
          <ul>
            {rest.map((j) => (
              <li key={j.id}>
                <Who id={j.agent} />
                <div><b>{j.title}</b><span>{j.quote ? `“${j.quote.text}”` : j.why}</span></div>
                {act(j)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {board.skipped.length > 0 && (
        <section className="td-skip" aria-labelledby="td-skip">
          <h2 id="td-skip">Left out on purpose</h2>
          <ul>{board.skipped.map((s) => <li key={s.agent}><b>{agentOf(s.agent)?.name.replace(/ Agent$/, "") ?? s.agent}</b> {s.why}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

/** The checks behind the score, worst first. Measured, unlike the traffic estimate this replaced. */
export function SiteScore({ board, busy, onWork }: { board: Board; busy: string; onWork: (job: Job) => void }) {
  if (board.score === null) return null;
  const failed = board.checks.filter((c) => !c.passed), passed = board.checks.filter((c) => c.passed);
  return (
    <section className="ss" aria-labelledby="ss-h">
      <div className="ss-top">
        <strong>{board.score}</strong>
        <div><h2 id="ss-h">out of 100 on {board.domain}</h2><p>{failed.length ? `${passed.length} of ${board.checks.length} checks passed.` : `All ${board.checks.length} checks passed.`} Measured {ago(board.at)}.</p></div>
      </div>
      {failed.length > 0 && (
        <ul className="ss-fail">
          {failed.map((c) => {
            const job = board.jobs.find((j) => j.check === c.id) ?? (c.id === "business" ? board.jobs.find((j) => j.check === "jsonld") : undefined);
            return (
              <li key={c.id}>
                <div><b>{c.label}</b><span>{c.detail}</span></div>
                {job && <button className="td-do" disabled={Boolean(busy)} onClick={() => onWork(job)}>{busy === job.id ? <><span className="btn-spin" aria-hidden="true" /> Working it out</> : "Show me the fix"}</button>}
              </li>
            );
          })}
        </ul>
      )}
      {passed.length > 0 && <details><summary>What passed</summary><ul className="ss-pass">{passed.map((c) => <li key={c.id}>{c.label}</li>)}</ul></details>}
    </section>
  );
}
