"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AgentProfile, AgentSummary } from "@/lib/agents/types";
import type { LaunchPlan } from "@/lib/launch/types";
import type { ItemAction, ItemStatus, MissionEdit } from "@/lib/launch/workspace";
import { loadState, workspaceId } from "@/lib/store";
import { humanError, humanThrow } from "@/lib/ui/errors";
import GoalsTab from "./GoalsTab";
import PlanTab, { type Site } from "./PlanTab";
import { rowsOf, tabFor, type Row, type Tab } from "./words";
import "./launch.css";

// Launch: a four-week plan, and writing the pieces in it.
//
// It was thirteen sections on one scroll, and most of them were the engine describing itself: a
// dependency graph, the publishing pipeline's stages, seven automation switches nothing read.
//
// "Run campaign" went too. It ticked off fourteen steps, one of them called Copy generation, and
// wrote nothing; approving it scheduled the campaign's name as the post. What works is shorter:
// write a piece here, save it, send it from Publishing.

export type Mission = Required<MissionEdit>;
type Saved = { items: Record<string, ItemStatus>; mission: Mission; degraded?: boolean };
type Social = { accounts: { status: string }[]; metrics: { failed: number; deadLetter: number } };
export type Team = { roster: AgentProfile[]; agents: AgentSummary[] };

const TABS: { id: Tab; label: string }[] = [{ id: "plan", label: "Plan" }, { id: "goals", label: "Goals and team" }];

export default function LaunchWorkspace({ first }: { first: { plan: LaunchPlan; isExample: boolean } }) {
  const [{ plan, isExample }, setPlan] = useState(first);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [social, setSocial] = useState<Social | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [site, setSite] = useState<Site | null>(null);
  const [tab, setTab] = useState<Tab>("plan");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const tabs = useRef<HTMLDivElement>(null);

  // Every call says whose browser this is. Without it the server filed everyone who hadn't
  // signed in under one shared name, and they saw each other's goals and ticks.
  const get = useCallback(async (path: string) => {
    const q = new URLSearchParams({ wsid: workspaceId(), launchId: plan.launchId });
    const d = await fetch(`${path}?${q}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    return d?.ok ? d : null;
  }, [plan.launchId]);

  const send = useCallback(async (path: string, body: Record<string, unknown>, tag: string) => {
    setBusy(tag); setNote("");
    try {
      const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, wsid: workspaceId(), launchId: plan.launchId }) });
      const d = await r.json();
      if (r.ok && !d.error) return d;
      setNote(humanError(d, r.status));
    } catch (e) { setNote(humanThrow(e)); } finally { setBusy(""); }
    return null;
  }, [plan.launchId]);

  useEffect(() => {
    let here = true;
    void get("/api/launch/workspace").then((d) => {
      if (!here) return;
      if (!d) { setNote("We couldn't load your progress just now, so ticks are switched off. Reload the page in a minute."); return; }
      setSaved({ items: d.items, mission: d.mission, degraded: d.degraded });
      if (d.plan.launchId !== plan.launchId) setPlan({ plan: d.plan, isExample: d.isExample });
    });
    return () => { here = false; };
  }, [get, plan.launchId]);

  useEffect(() => {
    void loadState().then(({ saved: s }) => { if (s?.url) setSite({ url: s.url, brand: s.profile?.name, language: (s.profile as { language?: string } | null)?.language }); });
  }, []);

  useEffect(() => {
    const read = () => setTab(tabFor(window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const loadTeam = useCallback(async () => { const t = await get("/api/agents/state"); if (t) setTeam(t); }, [get]);
  useEffect(() => { void get("/api/social/dashboard").then((d) => { if (d) setSocial(d); }); }, [get]);
  useEffect(() => { if (tab === "goals") void loadTeam(); }, [tab, loadTeam]);

  const open = (t: Tab) => { setTab(t); setNote(""); window.history.replaceState(null, "", `#${t}`); };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length;
    open(TABS[next].id);
    tabs.current?.querySelectorAll("button")[next]?.focus();
  };

  const setItem = useCallback(async (row: Row, action: ItemAction) => {
    const d = await send("/api/launch/workspace", { op: "bulkItems", assetKeys: row.keys, action }, `item:${row.key}`);
    if (d) setSaved((s) => s && { ...s, items: d.items });
    return Boolean(d);
  }, [send]);

  const setAgent = useCallback(async (agent: string, on: boolean) => {
    if (await send("/api/agents/control", { op: on ? "resume" : "pause", agent }, agent)) await loadTeam();
  }, [send, loadTeam]);

  const saveMission = useCallback(async (mission: Mission) => {
    const d = await send("/api/launch/workspace", { op: "mission", mission }, "mission");
    if (d) setSaved((s) => s && { ...s, mission: d.mission });
    return Boolean(d);
  }, [send]);

  const rows = useMemo(() => plan.weeks.flatMap((_, n) => rowsOf(plan, n)), [plan]);
  const mission = saved?.mission ?? { mission: plan.mission, objectives: plan.objectives, kpis: plan.kpis, successMetrics: [] };
  const done = rows.filter((r) => saved?.items[r.key] === "done").length;
  const failed = social ? social.metrics.failed + social.metrics.deadLetter : 0;

  return (
    <section className="st-section ln">
      <header>
        <h1>{mission.mission}</h1>
        <p className="ln-sub">{rows.length} things to make over {plan.weeks.length} weeks. {done ? `${done} done.` : "Start at the top."}</p>
        <div className="ln-bar" role="progressbar" aria-label="Plan done" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={done}><span style={{ width: `${(done / Math.max(1, rows.length)) * 100}%` }} /></div>
      </header>

      {isExample ? (
        <div className="ln-say"><p><b>This is an example, made for our own company.</b> Add your website and this becomes a plan for your business.</p><Link className="ln-go" href="/app">Add your website</Link></div>
      ) : social && !social.accounts.some((a) => a.status === "connected") ? (
        <div className="ln-say"><p><b>No accounts connected.</b> You can write everything here, but Populr can&apos;t post it for you yet.</p><Link className="ln-do" href="/studio/integrations">Connect accounts</Link></div>
      ) : null}
      {failed > 0 && <div className="ln-say warn"><p><b>{failed === 1 ? "One post didn't go out." : `${failed} posts didn't go out.`}</b></p><Link className="ln-do" href="/studio/social">See why</Link></div>}
      {saved?.degraded && <div className="ln-say warn"><p>We can&apos;t reach your saved progress right now, so ticks won&apos;t be kept. Try again in a few minutes.</p></div>}

      <div className="ln-tabs" role="tablist" aria-label="Launch" ref={tabs} onKeyDown={onKey}>
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`ln-t-${t.id}`} aria-controls={`ln-p-${t.id}`} aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => open(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <p className="ln-note" role="status">{note}</p>

      {/* The plan stays on the page when another tab is open: it may be holding a draft nobody has saved. */}
      <div id="ln-p-plan" role="tabpanel" aria-labelledby="ln-t-plan" hidden={tab !== "plan"}>
        <PlanTab key={plan.launchId} plan={plan} items={saved?.items ?? {}} ready={Boolean(saved)} busy={busy} site={isExample ? null : site} isExample={isExample} setItem={setItem} />
      </div>
      <div id="ln-p-goals" role="tabpanel" aria-labelledby="ln-t-goals" hidden={tab !== "goals"}>
        {tab === "goals" && <GoalsTab key={saved ? "saved" : "first"} mission={mission} team={team} busy={busy} isExample={isExample} setAgent={setAgent} save={saveMission} />}
      </div>
    </section>
  );
}
