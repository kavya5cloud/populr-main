import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { logId } from "@/lib/log-id";

describe("whose workspace it was, in a log", () => {
  it("never shows the id that opens a visitor's workspace", () => {
    const id = "20ced000-0000-4000-8000-000000000001", said = logId(`anon:${id}`)!;
    expect(said).toMatch(/^visitor#[0-9a-f]{12}$/);
    expect(said).not.toContain(id.slice(0, 8));
    expect(logId(`anon:${id}`)).toBe(said);
    expect(logId("anon:someone-else")).not.toBe(said);
  });
  it("leaves an account readable, and nothing as nothing", () => {
    expect(logId("user:u1")).toBe("user:u1");
    expect(logId(null)).toBeNull();
  });

  // Written over the source, because a log line added next month with the raw id breaks nothing
  // anybody would notice.
  it("no log line prints a workspace as it is", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((e) => { const p = `${d}/${e}`; return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(e) ? [p] : []; });
    const raw: string[] = [];
    for (const f of [...walk("app"), ...walk("lib")]) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/console\.(?:info|warn|error|log)\(/g)) {
        let i = m.index + m[0].length;
        for (let depth = 1; depth && i < s.length; i++) depth += s[i] === "(" ? 1 : s[i] === ")" ? -1 : 0;
        const call = s.slice(m.index, i);
        if (/\b(?:wsKey|wsid|tenant|workspace)\b\s*(?:,|\}|:(?!\s*(?:logId\(|session\.userId)))/.test(call.replace(/logId\([^)]*\)/g, "logId("))) raw.push(`${f}:${s.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(raw).toEqual([]);
  });
});
