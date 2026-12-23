import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { creatorRepo } from "@/lib/creators/store";

export const runtime = "nodejs";

export async function GET() {
  if (!await isAdmin()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json({ ok: true, creators: await creatorRepo().all() });
}

export async function POST(req: NextRequest) {
  if (!await isAdmin()) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { id?: unknown; status?: unknown } | null;
  const status = body?.status;
  if (status !== "approved" && status !== "rejected" && status !== "new") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (!await creatorRepo().decide(String(body?.id ?? ""), status)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, creators: await creatorRepo().all() });
}
