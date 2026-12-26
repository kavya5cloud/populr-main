import { NextRequest, NextResponse } from "next/server";
import { jobEngine } from "@/lib/jobs/shared";
import { callerWorkspace, ownsJob } from "@/lib/jobs/access";

export const runtime = "nodejs";

// Job logs (append-only execution log).
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const engine = jobEngine();
  if (!ownsJob(engine.getJob(id), await callerWorkspace(req))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, logs: engine.logs(id) });
}
