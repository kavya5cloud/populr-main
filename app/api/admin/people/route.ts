import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { people } from "@/lib/growth/people";
import { growthStore, type GrowthRow } from "@/lib/growth/store";

export const runtime = "nodejs";

// GET /api/admin/people — today in numbers, and a line for each account. ADMIN_EMAILS only.

const NO_STORE = { "Cache-Control": "no-store" };
const sum = (rows: GrowthRow[]) => {
  const n = { visit: 0, check: 0, draft: 0, signup: 0 }, by = new Map<string, number>();
  for (const r of rows) { n[r.event] += r.count; if (r.event === "visit") by.set(r.source, (by.get(r.source) ?? 0) + r.count); }
  return { ...n, from: [...by].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([source, count]) => ({ source, count })) };
};

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  const now = Date.now(), day = (back: number) => new Date(now - back * 86_400_000).toISOString().slice(0, 10), today = day(0), yesterday = day(1);
  const [everyone, rows] = await Promise.all([people(now), growthStore().rows(day(6))]);
  return NextResponse.json({
    ok: true, at: now, people: everyone,
    today: sum(rows.filter((r) => r.day === today)), yesterday: sum(rows.filter((r) => r.day === yesterday)), week: sum(rows),
  }, { headers: NO_STORE });
}
