import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { arrivalFor } from "@/app/app/_lib/arrival";
import { aiLimit, rateLimit, requestKey } from "@/lib/throttle";

// Typing a site on the home page opens the dashboard, without costing anyone their work.

describe("arriving with a site", () => {
  it("starts when there's nothing here yet", () => {
    expect(arrivalFor("linear.app", null)).toEqual({ kind: "start", url: "https://linear.app" });
  });
  it("opens the workspace when it's the same site, however it's typed", () => {
    for (const typed of ["ashasbakery.in", "www.ashasbakery.in", "https://ashasbakery.in/", "HTTP://AshasBakery.in/menu"]) {
      expect(arrivalFor(typed, "https://www.ashasbakery.in/")).toEqual({ kind: "open" });
    }
  });
  it("asks before replacing one business with another", () => {
    expect(arrivalFor("example.com", "https://ashasbakery.in")).toEqual({ kind: "ask", url: "https://example.com" });
  });
  it("the dashboard waits for the saved workspace before deciding", () => {
    const src = readFileSync("app/app/page.tsx", "utf8");
    expect(src).toMatch(/if \(!settled \|\| autoStarted\.current\) return;/);
    expect(src).toMatch(/\.finally\(\(\) => setSettled\(true\)\)/);
  });
  it("the home page sends the site there without needing a script", () => {
    expect(readFileSync("app/page.tsx", "utf8")).toMatch(/<form className="hm-form" action="\/app\/live" method="get">[\s\S]{0,200}name="url"/);
    for (const f of ["app/[locale]/page.tsx"]) expect(readFileSync(f, "utf8")).toMatch(/<form className="hm-form" action="\/app" method="get">[\s\S]{0,200}name="url"/);
  });
  it("people who type /login or /signup get there", async () => {
    const { default: config } = await import("@/next.config");
    const to = Object.fromEntries((await config.redirects!() as { source: string; destination: string }[]).map((r) => [r.source, r.destination]));
    for (const p of ["/login", "/signin", "/sign-in"]) expect(to[p], p).toBe("/app?signin=1");
    for (const p of ["/signup", "/sign-up", "/register"]) expect(to[p], p).toBe("/app?signup=1");
  });
});

describe("the limit on AI requests", () => {
  const from = (ip: string) => new Headers({ "x-forwarded-for": ip });
  it("isn't used up by the page's other requests", () => {
    for (let i = 0; i < 40; i++) rateLimit(requestKey(from("198.51.100.4")), 60);
    expect(rateLimit(requestKey(from("198.51.100.4")), 12).allowed).toBe(true);
    for (let i = 0; i < 40; i++) rateLimit(requestKey(from("198.51.100.1")), 60);
    expect(aiLimit(from("198.51.100.1")).allowed).toBe(true);
  });
  it("has room for a few people behind one address, and an end", () => {
    const n = Array.from({ length: 30 }, () => aiLimit(from("198.51.100.2")).allowed).filter(Boolean).length;
    expect(n).toBe(16);
  });
  it("counts an account as itself, wherever it is", () => {
    for (let i = 0; i < 30; i++) aiLimit(from("198.51.100.3"));
    expect(aiLimit(from("198.51.100.3"), "u9").allowed).toBe(true);
  });
});
