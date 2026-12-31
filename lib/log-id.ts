import { createHash } from "node:crypto";

/**
 * A workspace as it may appear in a log.
 *
 * A signed-in account is "user:<id>", and knowing it gets you nowhere: the server works it out
 * from the session. A visitor's is "anon:<id>", and that id is the only thing that opens their
 * workspace, so a log line carrying it is a key left in the door. It goes in scrambled instead:
 * the same visitor still reads the same from line to line, and nobody can walk it back.
 */
export function logId(workspace: string | null | undefined): string | null {
  if (!workspace) return null;
  if (workspace.startsWith("user:") || workspace === "nobody") return workspace;
  return `visitor#${createHash("sha256").update(`${process.env.AUTH_SECRET ?? ""}:log:${workspace}`).digest("hex").slice(0, 12)}`;
}
