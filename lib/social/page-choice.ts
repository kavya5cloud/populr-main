import type { NextRequest, NextResponse } from "next/server";
import { open, seal, type Sealed } from "./crypto";

// Between "I logged in to Facebook" and "post as this Page", the login has to be kept somewhere.
// It waits ten minutes in a cookie page scripts can't read, locked with the key the saved logins
// are locked with, and only opens for the account that started.

const NAME = "populr_fb_pages", TTL_S = 600;

export function holdLogin(res: NextResponse, userId: string, login: string, now = Date.now()): NextResponse {
  res.cookies.set(NAME, Buffer.from(JSON.stringify(seal(JSON.stringify([userId, login, now + TTL_S * 1000])))).toString("base64url"), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/social/pages", maxAge: TTL_S,
  });
  return res;
}

export function heldLogin(req: NextRequest, userId: string, now = Date.now()): string | null {
  const raw = req.cookies.get(NAME)?.value;
  if (!raw) return null;
  try {
    const [who, login, until] = JSON.parse(open(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Sealed)) as [string, string, number];
    return who === userId && until > now ? login : null;
  } catch { return null; }
}

export function dropLogin(res: NextResponse): NextResponse { res.cookies.set(NAME, "", { path: "/api/social/pages", maxAge: 0 }); return res; }
