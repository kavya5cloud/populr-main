import type { Metadata } from "next";
import { workspaceKey } from "@/lib/intel";
import { planFor } from "@/lib/launch/shared";
import LaunchWorkspace from "./Workspace";

// Launch: the four-week plan for this business, and the team working through it.
//
// planFor is the same function the APIs behind the page use, so what is drawn first and what
// the buttons act on are the same plan.

export const metadata: Metadata = { title: "Launch" };
export const dynamic = "force-dynamic";

export default async function LaunchPage() {
  return <LaunchWorkspace first={await planFor(await workspaceKey(null))} />;
}
