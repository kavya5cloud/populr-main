import { db } from "@/lib/db";
import { loadCanonicalProfile } from "@/lib/services/cmo-context";
import { createLaunch } from "./engine";
import { NeonLaunchRepo } from "./store";
import { InMemoryWorkspaceStateRepo, NeonWorkspaceStateRepo, type WorkspaceStateRepo } from "./workspace-store";
import type { LaunchInput, LaunchPlan } from "./types";

// Shared Launch Workspace wiring. One process-wide state repo (Neon when a database is
// configured, in-memory otherwise) and one agreed default plan, so the server-rendered
// workspace and the APIs that act on it never disagree about what "the current launch" is.

export const DEFAULT_LAUNCH: LaunchInput = {
  launchType: "ai_tool_launch",
  mission: "Launch Populr, the AI CMO",
  business: { name: "Populr", audience: "seed-stage founders", oneLiner: "an AI CMO that reasons" },
  timelineDays: 28,
};

/**
 * A launch input for a real business, or null when we do not know one.
 *
 * Null rather than a filled-in guess: the page falls back to DEFAULT_LAUNCH and labels
 * itself a worked example, which is honest. A plan for a business named "" presented as
 * the visitor's own is not.
 *
 * Extracted from the page so it can be tested. It decides what every visitor sees on the
 * flagship screen, which is too much judgement to leave inside a component.
 */
export function launchInputFor(
  profile: { name?: string; oneLiner?: string; audience?: string; url?: string } | null,
): LaunchInput | null {
  const name = profile?.name?.trim();
  if (!name) return null;
  const clean = (v: string | undefined) => v?.trim() || undefined;
  return {
    ...DEFAULT_LAUNCH,
    mission: `Grow ${name}`,
    business: {
      name,
      oneLiner: clean(profile?.oneLiner),
      audience: clean(profile?.audience),
      url: clean(profile?.url),
    },
    audience: clean(profile?.audience),
  };
}

let stateRepo: WorkspaceStateRepo | null = null;

export function workspaceStateRepo(): WorkspaceStateRepo {
  if (!stateRepo) {
    const sql = db();
    stateRepo = sql ? new NeonWorkspaceStateRepo(sql) : new InMemoryWorkspaceStateRepo();
  }
  return stateRepo;
}

/**
 * The plan for whoever is asking: their business when we know it, our worked example when we don't.
 *
 * The page did this and the APIs behind it did not. They fell back to DEFAULT_LAUNCH, and since
 * nothing saves a plan until someone creates a launch by hand, that was every customer: the page
 * drew their plan, then its first response renamed it "Launch Populr, the AI CMO" and every
 * button acted on our campaigns. One function now, for both.
 */
export async function planFor(workspaceKey: string | null): Promise<{ plan: LaunchPlan; isExample: boolean }> {
  const sql = db();
  const profile = sql && workspaceKey ? await loadCanonicalProfile(sql, workspaceKey).catch(() => null) : null;
  const input = launchInputFor(profile);
  return { plan: createLaunch(input ?? DEFAULT_LAUNCH), isExample: !input };
}

/** The plan the workspace is acting on. A saved launch wins; otherwise it is worked out again, the same every time. */
export async function resolvePlan(workspaceKey: string, launchId?: string | null): Promise<LaunchPlan> {
  const sql = db();
  if (sql && launchId) {
    try {
      const rec = await new NeonLaunchRepo(sql).get(workspaceKey, launchId);
      if (rec) return rec.plan;
    } catch (e) {
      // A database hiccup must not take the workspace down.
      console.warn(JSON.stringify({ event: "launch_plan_fallback", launchId, error: String(e).slice(0, 200) }));
    }
  }
  return (await planFor(workspaceKey)).plan;
}
