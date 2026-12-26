"use client";

import type { ReactNode } from "react";
import { Logo } from "@/app/components/home/Mark";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import { pickToday } from "@/lib/work/pick";
import type { Draft } from "@/lib/store";
import type { Board, Job } from "@/lib/work/types";
import Today, { SiteScore } from "./Today";

// What someone sees before they have an account: their plan, and nothing else.
//
// It used to be blurred behind a card asking for a password, so the one thing that could have
// persuaded them was the one thing they couldn't read. Now the plan is open, one piece of it
// gets written for them, and the account is asked for when there is something to keep.

const COUNT = ["", "One thing", "Two things", "Three things"];

type Props = {
  board: Board | null;
  name: string;
  busy: string;
  error: string;
  reading: boolean;
  /** They have had their free piece of writing. */
  tried: boolean;
  done: ReadonlySet<string>;
  written: Draft[];
  onOpen: (draft: Draft) => void;
  onWork: (job: Job) => void;
  onRefresh: () => void;
  onJoin: (mode: "login" | "signup") => void;
  onOther: () => void;
  children?: ReactNode;
};

export default function FirstLook({ board, name, busy, error, reading, tried, done, written, onOpen, onWork, onRefresh, onJoin, onOther, children }: Props) {
  const n = board ? pickToday(board.jobs, done, { visitor: true }).length : 0;
  return (
    <div className="appui dash2 look">
      <header className="look-top">
        <a href="/" aria-label="Populr home"><Logo /></a>
        <span>
          <button className="td-link" onClick={() => onJoin("login")}>Log in</button>
          <button className="td-do" onClick={() => onJoin("signup")}>Sign up</button>
        </span>
      </header>
      <main className="look-in">
        <h1 className="dv-h">{n ? `${COUNT[n]} ${name} should do today` : `What we found on ${name}`}</h1>
        {n > 0 && <p className="look-how">{tried ? "You've had your free piece of writing. A free account gets you the rest. Fixes for your site stay free." : "Pick one and Populr does it now. You don't need an account for your first piece of writing, or for any fix to your site."}</p>}
        {written.length > 0 && (
          <ul className="look-done" aria-label="Written for you">
            {written.slice(-3).map((d) => <li key={d.id}><b>{d.title}</b><button className="td-do" onClick={() => onOpen(d)}>Read it</button></li>)}
          </ul>
        )}
        <Today visitor board={board} busy={busy} done={done} refreshing={reading} error={error} onWork={onWork} onRefresh={onRefresh} />
        {board && board.score !== null && <div className="look-score"><SiteScore board={board} busy={busy} onWork={onWork} /></div>}
        <button className="td-link" onClick={onOther}>Try a different website</button>
      </main>
      <aside className="look-keep" aria-label="Keep this plan">
        <p><b>Keep this plan</b><span>Free for {TRIAL_DAYS} days, no card.<i> There&apos;s a new one each day.</i></span></p>
        <button className="td-go" onClick={() => onJoin("signup")}>Create a free account</button>
      </aside>
      {children}
    </div>
  );
}
