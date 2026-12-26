"use client";

import Link from "next/link";
import { useState } from "react";
import type { Mission, Team } from "./Workspace";

type Props = {
  mission: Mission; team: Team | null; busy: string; isExample: boolean;
  setAgent: (agent: string, on: boolean) => Promise<void>;
  save: (m: Mission) => Promise<boolean>;
};

export default function GoalsTab({ mission, team, busy, isExample, setAgent, save }: Props) {
  const [draft, setDraft] = useState(mission);
  const [kept, setKept] = useState(false);
  const edit = (d: Partial<Mission>) => { setKept(false); setDraft({ ...draft, ...d }); };
  const swap = <T,>(list: T[], i: number, d: Partial<T>) => list.map((x, n) => (n === i ? { ...x, ...d } : x));
  const changed = JSON.stringify(draft) !== JSON.stringify(mission);

  return (
    <>
      <form className="ln-part ln-form" onSubmit={async (e) => { e.preventDefault(); setKept(await save(draft)); }}>
        <h2>What you&apos;re aiming for</h2>
        <p>These are examples to start from, not predictions. Change them to your own.</p>
        <fieldset disabled={isExample || busy === "mission"}>
          <label><span>Goal</span><input value={draft.mission} maxLength={120} onChange={(e) => edit({ mission: e.target.value })} /></label>
          {draft.objectives.map((o, i) => <label key={o.id}><span>{i ? "And" : "By doing"}</span><input value={o.statement} onChange={(e) => edit({ objectives: swap(draft.objectives, i, { statement: e.target.value }) })} /></label>)}
          {draft.kpis.map((k, i) => (
            <div className="ln-target" key={i}>
              <label><span>What to count</span><input value={k.metric} onChange={(e) => edit({ kpis: swap(draft.kpis, i, { metric: e.target.value }) })} /></label>
              <label><span>Target</span><input value={k.target} onChange={(e) => edit({ kpis: swap(draft.kpis, i, { target: e.target.value }) })} /></label>
              <label><span>By</span><input value={k.timeframe} onChange={(e) => edit({ kpis: swap(draft.kpis, i, { timeframe: e.target.value }) })} /></label>
            </div>
          ))}
          <div className="ln-form-acts"><button type="submit" className="ln-go" disabled={!changed || !draft.mission.trim()}>{busy === "mission" ? "Saving" : "Save"}</button><span role="status">{kept && !changed ? "Saved." : ""}</span></div>
        </fieldset>
      </form>

      {team && (
        <section className="ln-part">
          <h2>Who&apos;s on the team</h2>
          <p>They look at your business once a day. Switch someone off and they skip their turn. <Link href="/app/team">See what they did</Link></p>
          <ul className="ln-team">
            {/* Publishing only ever works from its own page, so there is nothing here to switch. */}
            {team.roster.filter((r) => r.id !== "publishing").map((r) => {
              const on = !team.agents.find((a) => a.agent === r.id)?.paused;
              return (
                <li key={r.id}>
                  <div><b>{r.name}</b><span>{r.role}</span></div>
                  <button type="button" className="ln-switch" role="switch" aria-checked={on} aria-label={r.name} disabled={isExample || Boolean(busy)} onClick={() => setAgent(r.id, !on)}><i /></button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
