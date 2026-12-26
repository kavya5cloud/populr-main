"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { askServer, type AiError } from "@/app/app/_lib/ai";
import { SHOW_CONTENT_ENGINE } from "@/lib/flags";
import type { LaunchPlan, TimelineItem } from "@/lib/launch/types";
import type { ItemAction, ItemStatus } from "@/lib/launch/workspace";
import { workspaceId } from "@/lib/store";
import type { Work } from "@/lib/work/types";
import { askFor, makeOf, nameOf, rowsOf, weekTitle, type Row } from "./words";

export type Site = { url: string; brand?: string; language?: string };
type Draft = { text: string; work: Work; said?: string; kept?: boolean };
type Trouble = { key: string; said: string; go?: { href: string; label: string } };

const Tick = () => <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.2 8.4l3.1 3.1 6.5-7" /></svg>;

/** A refusal the reader can do something about comes with the place to do it. */
const wayOut = (code?: string): Trouble["go"] =>
  code === "sign_in_required" ? { href: "/app?signin=1&next=%2Fstudio%2Flaunch", label: "Log in" }
    : code && /plan|trial|free/.test(code) ? { href: "/account", label: "See plans" } : undefined;

type Props = {
  plan: LaunchPlan; items: Record<string, ItemStatus>; ready: boolean; busy: string; site: Site | null; isExample: boolean;
  setItem: (row: Row, action: ItemAction) => Promise<boolean>;
};

export default function PlanTab({ plan, items, ready, busy, site, isExample, setItem }: Props) {
  const [writing, setWriting] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const weeks = useMemo(() => plan.weeks.map((_, n) => rowsOf(plan, n)), [plan]);
  const settled = (r: Row) => items[r.key] === "done" || items[r.key] === "paused";
  // The week to be in is the first with something left to do.
  const now = Math.max(0, weeks.findIndex((rows) => rows.some((r) => !settled(r))));

  const change = (key: string, d: Partial<Draft>) => setDrafts((all) => ({ ...all, [key]: { ...all[key], ...d } }));

  async function write(item: TimelineItem, agent: string) {
    if (!site || writing) return;
    setWriting(item.assetKey); setTrouble(null);
    try {
      const { work } = await askServer<{ work: Work }>("/api/agents/work", { url: site.url, brand: site.brand, language: site.language, job: { id: item.assetKey.slice(-60), agent, title: askFor(item, plan) } });
      setDrafts((all) => ({ ...all, [item.assetKey]: { text: work.text, work } }));
    } catch (e) {
      setTrouble({ key: item.assetKey, said: (e as Error).message, go: wayOut((e as AiError).code) });
    } finally { setWriting(""); }
  }

  async function copy(key: string) {
    const ok = await navigator.clipboard.writeText(drafts[key].text).then(() => true, () => false);
    change(key, { said: ok ? "Copied." : "Your browser blocked copying. Select the text and copy it." });
  }

  async function keep(row: Row) {
    const { item } = row;
    const text = drafts[item.assetKey].text.trim();
    const d = await fetch("/api/social/drafts", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wsid: workspaceId(), title: text.split("\n")[0].slice(0, 60), platforms: [item.channel], content: { text, assetIds: [] } }),
    }).then((r) => r.json()).catch(() => null);
    if (!d?.ok) { change(item.assetKey, { said: "That didn't save. Your text is still here, so try again." }); return; }
    change(item.assetKey, { said: "", kept: true });
    if (!items[item.assetKey]) void setItem(row, "start");
  }

  const button = (item: TimelineItem) => {
    const make = makeOf(item.kind), name = nameOf(item);
    if (!make || isExample) return null;
    if (make.how === "write") {
      if (!site) return <Link className="ln-do" href="/app">Add your website</Link>;
      const on = writing === item.assetKey;
      return <button type="button" className="ln-do" disabled={Boolean(writing)} aria-label={`Write it: ${name}`} onClick={() => write(item, make.agent)}>{on ? <><span className="ln-spin" aria-hidden="true" />Writing</> : drafts[item.assetKey] ? "Write another" : "Write it"}</button>;
    }
    if (!SHOW_CONTENT_ENGINE) return null;
    return make.how === "video"
      ? <Link className="ln-do" href="/studio/ugc" aria-label={`Make the video: ${name}`}>Make the video</Link>
      : <Link className="ln-do" href={`/studio?format=${make.format}`} aria-label={`Write it: ${name}`}>Write it</Link>;
  };

  return (
    <div className="ln-weeks">
      {plan.weeks.map((w, n) => {
        const left = weeks[n].filter((r) => !settled(r)).length;
        return (
          <details key={w.week} className="ln-week" open={n === now}>
            <summary><span>Week {w.week}</span><b>{weekTitle(plan, n)}</b><small>{!weeks[n].length ? "Nothing planned" : left ? `${left} to do` : "All done"}</small></summary>
            <ul>
              {weeks[n].map((row) => {
                const { item, key, use } = row, is = items[key], name = nameOf(item), draft = drafts[key];
                const held = !ready || isExample || busy === `item:${key}`;
                return (
                  <li key={key} data-is={is}>
                    <button type="button" className="ln-tick" role="checkbox" aria-checked={is === "done"} aria-label={`Done: ${name}`} disabled={held} onClick={() => setItem(row, is === "done" ? "reset" : "complete")}><Tick /></button>
                    <div className="ln-what"><b>{name}</b><span>{is === "paused" ? "Skipped" : is === "in_progress" ? "Draft saved" : use}</span></div>
                    <div className="ln-acts">
                      {is === "paused"
                        ? <button type="button" className="ln-quiet show" disabled={held} onClick={() => setItem(row, "reset")}>Bring back</button>
                        : is !== "done" && <>{!isExample && <button type="button" className="ln-quiet" disabled={held} aria-label={`Skip: ${name}`} onClick={() => setItem(row, "pause")}>Skip</button>}{button(item)}</>}
                    </div>
                    {trouble?.key === key && <p className="ln-trouble" role="alert">{trouble.said} {trouble.go && <Link href={trouble.go.href}>{trouble.go.label}</Link>}</p>}
                    {draft && is !== "done" && is !== "paused" && (
                      <div className="ln-draft">
                        <textarea aria-label={`Draft: ${name}`} value={draft.text} rows={Math.min(18, Math.ceil(draft.text.length / 78) + draft.text.split("\n").length)} onChange={(e) => change(key, { text: e.target.value, kept: false, said: "" })} />
                        {draft.work.confirm.length > 0 && <div className="ln-check"><b>Check these before you post. Your site doesn&apos;t say them:</b><ul>{draft.work.confirm.map((c) => <li key={c}>{c}</li>)}</ul></div>}
                        {draft.work.unchecked && <p className="ln-check">We couldn&apos;t check this one against your site, so read it closely.</p>}
                        <div className="ln-draft-acts">
                          <button type="button" className="ln-go" onClick={() => copy(key)}>Copy</button>
                          {(item.channel === "linkedin" || item.channel === "x") && !draft.kept && <button type="button" className="ln-do" disabled={!draft.text.trim()} onClick={() => keep(row)}>Save to drafts</button>}
                          <span role="status">{draft.said}{draft.kept && <>Saved. <Link href="/studio/social">Open Publishing</Link></>}</span>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
