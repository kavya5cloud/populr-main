"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

// The hero's address field. It runs the real free check (/api/check, the same one as /check),
// says what it is doing while the visitor waits, and opens the full report at /check/<domain>.
//
// Without JavaScript it is still a plain GET form: /app reads ?url= and starts on arrival.
// type="text" because type="url" rejects "linear.app" for lacking a scheme, and nobody types
// https://.

type State =
  | { kind: "idle" }
  | { kind: "checking"; site: string }
  | { kind: "error"; site: string; message: string };

export default function HeroCheck({ note }: { note: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "idle" });

  const run = useCallback(async (site: string) => {
    setState({ kind: "checking", site });
    try {
      const r = await fetch("/api/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: site }) });
      const d = await r.json().catch(() => ({}));
      // Stays on "checking" while the report loads, so it never flashes back to the form's note.
      if (r.ok && d.result?.domain) router.push(`/check/${d.result.domain}`);
      else setState({ kind: "error", site, message: d.message ?? "The check didn't finish." });
    } catch {
      setState({ kind: "error", site, message: "The check didn't finish." });
    }
  }, [router]);

  const checking = state.kind === "checking";
  return (
    <>
      <form
        className="hm-form"
        action="/app"
        method="get"
        aria-busy={checking}
        onSubmit={(e) => {
          const field = e.currentTarget.elements.namedItem("url") as HTMLInputElement | null;
          if (!field) return;
          field.value = field.value.trim();
          if (!field.value) return;
          e.preventDefault();
          if (!checking) void run(field.value);
        }}
      >
        <input type="text" name="url" placeholder="yourcompany.com" aria-label="Your website"
          inputMode="url" autoComplete="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          enterKeyHint="go" required />
        <button type="submit">{checking ? "Checking" : <>Check<span className="hm-form-more"> my site</span></>}</button>
      </form>
      <p className="hm-note" role="status">
        {state.kind === "idle" && note}
        {state.kind === "checking" && <>Reading {state.site} the way Google and AI assistants do. About ten seconds.</>}
        {state.kind === "error" && (
          <>{state.message} <a href={`/app?url=${encodeURIComponent(state.site)}`}>Start with Populr anyway</a></>
        )}
      </p>
    </>
  );
}
