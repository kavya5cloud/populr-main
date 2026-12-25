import { NextResponse } from "next/server";
import { workspaceKey } from "@/lib/intel";

// What a route does when it can't tell whose workspace a request is for.
//
// workspaceKey answers null when nobody is signed in and the browser sent no usable id. That
// null used to be swapped for the name "default" in some thirty routes, so everyone it
// happened to shared one workspace: a draft one visitor saved was there for the next to read.
//
// So there are two answers, and neither is a workspace anyone can put something in:
//   reading  →  workspaceToRead: their own workspace, or an empty one
//   writing  →  workspaceKey, and noWorkspace() when it's null
//
// tests/workspace-isolation.test.ts fails if a route goes back to a name of its own.

/**
 * Stands in for a workspace when there isn't one. Real keys start "user:" or "anon:", so this
 * matches nobody's rows. It stays empty because only GET handlers may use it.
 */
export const NOBODY = "nobody";

/** The workspace to read from. For a visitor we can't place that is an empty one, never a shared one. */
export async function workspaceToRead(wsid: string | null | undefined): Promise<string> {
  return (await workspaceKey(wsid)) ?? NOBODY;
}

/** The refusal for a write that has no workspace to go to. */
export function noWorkspace(): NextResponse {
  return NextResponse.json(
    { error: "no_key", hint: "We couldn't tell whose workspace this is, so nothing was saved. Reload the page or sign in, then try again." },
    { status: 400 },
  );
}
