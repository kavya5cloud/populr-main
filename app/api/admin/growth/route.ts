import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/admin";
import { growthStore, summarizeGrowth } from "@/lib/growth/store";

export const runtime = "nodejs";

// GET /api/admin/growth?days=30 — accounts against the goal, and which channels bring them.
// ADMIN_EMAILS only. Counts only: no email leaves the database.

const GOAL = 1000;

// Accounts made while building and testing Populr, kept out of the count toward the goal.
// A guess from the address alone, so the page shows how many it set aside.
const TEST_LIKE = String.raw`(^|[._+-])(test|e2e|demo|probe)([0-9._+-]|@)|@(example\.(com|org|net)|test\.com|mailinator\.com)$`;

export async function GET(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const days = Math.min(Math.max(Number(req.nextUrl.searchParams.get("days")) || 30, 1), 365);
  const sinceDay = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

  let accounts: { total: number; testLike: number; last7: number; last14: number; daily: { day: string; n: number }[] } | null = null;
  const sql = db();
  if (sql) {
    const [t] = (await sql`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE email ~* ${TEST_LIKE})::int AS test_like,
             count(*) FILTER (WHERE created_at >= now() - interval '7 days' AND email !~* ${TEST_LIKE})::int AS last7,
             count(*) FILTER (WHERE created_at >= now() - interval '14 days' AND email !~* ${TEST_LIKE})::int AS last14
      FROM users`) as { total: number; test_like: number; last7: number; last14: number }[];
    const daily = (await sql`
      SELECT to_char(created_at, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM users
      WHERE created_at >= ${sinceDay}::date AND email !~* ${TEST_LIKE}
      GROUP BY 1 ORDER BY 1`) as { day: string; n: number }[];
    accounts = { total: t.total, testLike: t.test_like, last7: t.last7, last14: t.last14, daily };
  }

  const real = accounts ? accounts.total - accounts.testLike : 0;
  const perDay = accounts ? accounts.last14 / 14 : 0;
  const pace = { perDay: Math.round(perDay * 10) / 10, daysToGoal: perDay > 0 ? Math.ceil((GOAL - real) / perDay) : null };
  const channels = summarizeGrowth(await growthStore().rows(sinceDay));
  return NextResponse.json({ ok: true, days, goal: GOAL, real, accounts, pace, ...channels }, { headers: { "Cache-Control": "no-store" } });
}
