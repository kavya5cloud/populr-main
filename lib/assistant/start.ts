import { createAutomations, materialize } from "@/lib/automation/engine";
import type { AutomationRepo } from "@/lib/automation/store";
import type { Automation, QueueItem } from "@/lib/automation/types";
import type { SocialPlatform } from "@/lib/social/types";
import { planFor } from "./plan";
import type { AssistantStore } from "./store";
import { ADVANCED_DEFAULTS, type AssistantSetup } from "./types";

// Setting the marketing going, and stopping it. One place, because the four questions and the
// one button on the wall have to mean the same thing.

type Stores = { store: AssistantStore; repo: AutomationRepo };
export type Started = { queue: QueueItem[]; refused: { platform: string; reason: string }[] };

const day = (t: number) => Math.floor(t / 86_400_000);
/** A day's post that is out, on its way out, or already given up for one that is. */
const TAKEN = new Set<QueueItem["state"]>(["published", "publishing", "skipped"]);

/** Null when nothing in it could be turned into a schedule. */
export async function startPlan({ store, repo }: Stores, tenant: string, setup: AssistantSetup, o: {
  now: number;
  /** What the daily posts are written from. Kept from before when it isn't given. */
  website?: string; brand?: string;
  /** Where today's post has gone out already. */
  postedToday?: readonly SocialPlatform[];
}): Promise<Started | { queue: null; refused: Started["refused"] }> {
  const { now } = o, had = await store.get(tenant), refused: Started["refused"] = [], built: Automation[] = [];
  for (const p of planFor(setup)) {
    const r = createAutomations(tenant, p.statement, { release: p.release, now });
    built.push(...r.automations);
    for (const x of r.rejected) refused.push({ platform: p.platform, reason: x.reason });
  }
  if (!built.length) return { queue: null, refused };

  await store.save({
    tenant, cadence: setup.cadence, platforms: setup.platforms, control: setup.control, goal: setup.goal,
    website: o.website ?? had?.website, brand: o.website ? o.brand : had?.brand,
    paused: false, createdAt: had?.createdAt ?? now, updatedAt: now, advanced: had?.advanced ?? ADVANCED_DEFAULTS,
  });

  // A changed answer replaces the plan. Left running beside the new one, the old rules would
  // quietly post more, not less.
  for (const old of await repo.listAutomations(tenant).catch(() => [])) await repo.saveAutomation({ ...old, active: false, replaced: true });
  for (const a of built) await repo.saveAutomation(a);

  // Real dated slots now, so the screen has something true to show before the next pass. Nobody
  // gets two posts on the day they press the button.
  const before = await repo.listQueue(tenant).catch(() => []), known = new Map(before.map((q) => [q.id, q]));
  const went = (p: SocialPlatform) => o.postedToday?.includes(p) || before.some((q) => q.platform === p && day(q.at) === day(now) && TAKEN.has(q.state));
  const queue = materialize(built, before, { from: now }).map((q): QueueItem => (q.state === "upcoming" && day(q.at) === day(now) && went(q.platform) ? { ...q, state: "skipped", note: "Today's post had already gone out." } : q));
  await repo.saveQueue(queue.filter((q) => known.get(q.id) !== q));
  return { queue, refused };
}

/** They sent one themselves. Today's daily post for the same app stands aside, so nobody hears from them twice. */
export async function standAside(repo: AutomationRepo, tenant: string, platform: SocialPlatform, now: number): Promise<number> {
  const today = (await repo.listQueue(tenant, 500, now)).filter((q) => q.platform === platform && q.state === "upcoming" && q.at > now && day(q.at) === day(now));
  if (today.length) await repo.saveQueue(today.map((q) => ({ ...q, state: "skipped" as const, note: "Today's post had already gone out." })));
  return today.length;
}

/** The off switch and back. It has to reach the rules themselves, or "paused" is only a word on a screen. */
export async function pausePlan({ store, repo }: Stores, tenant: string, paused: boolean, now: number): Promise<boolean> {
  const saved = await store.get(tenant);
  if (!saved) return false;
  await store.save({ ...saved, paused, updatedAt: now });
  for (const a of await repo.listAutomations(tenant).catch(() => [])) if (!a.replaced) await repo.saveAutomation({ ...a, active: !paused });
  return true;
}
