import { NextRequest } from "next/server";
import { storage } from "@/lib/creative/storage";
import { readPictureToken } from "@/lib/social/public-picture";

export const runtime = "nodejs";

// GET /api/social/picture/<token> — one picture, for Instagram or Threads to come and get while a
// post is going out. No session: they don't have one. The address is the permission, it is for one
// picture, and it stops working after an hour (lib/social/public-picture).

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const gone = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const key = readPictureToken((await ctx.params).token);
  if (!key) return gone();
  const body = await storage().open(key).catch(() => null);
  return body ? new Response(body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex" } }) : gone();
}
