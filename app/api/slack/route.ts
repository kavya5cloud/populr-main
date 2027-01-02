import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { workspaceKey } from "@/lib/intel";
import { slackApp } from "@/lib/slack/app";
import { slackRepo } from "@/lib/slack/store";

export const runtime = "nodejs";

// GET /api/slack: whether it can be added here, and where this account has it.
// DELETE /api/slack: forget this account in Slack. What is scheduled stays scheduled.

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  const session = await getSession(), on = !!slackApp(), ws = session ? await workspaceKey(null) : null;
  const l = on && ws ? await slackRepo().linkOf(ws).catch(() => null) : null;
  return NextResponse.json({ ok: true, on, team: l?.teamName ?? null }, NO_STORE);
}

export async function DELETE() {
  const session = await getSession(), ws = session ? await workspaceKey(null) : null;
  if (!ws) return NextResponse.json({ error: "sign_in_required", hint: "Sign in first." }, { status: 401, ...NO_STORE });
  await slackRepo().drop(ws);
  return NextResponse.json({ ok: true, team: null }, NO_STORE);
}
