"use client";
import { useState, type FormEvent } from "react";

/** One field: where to send the app when it's ready. */
export default function Waitlist() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [wrong, setWrong] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "busy") return;
    const email = String(new FormData(e.currentTarget).get("email") ?? "");
    setState("busy"); setWrong(null);
    const r = await fetch("/api/early-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, interests: ["mac_app"] }),
    }).catch(() => null);
    if (r?.ok) return setState("done");
    setState("idle");
    setWrong(r?.status === 422 ? "That email address doesn't look right." : r?.status === 429 ? "Too many tries. Wait a minute and try again." : "That didn't go through. Please try again.");
  }

  if (state === "done") return <p className="mc-done" role="status">You&apos;re on the list. We&apos;ll email you when it&apos;s ready to download.</p>;
  return (
    <>
      <form className="hm-form" onSubmit={submit}>
        <input name="email" type="email" required autoComplete="email" placeholder="you@company.com" aria-label="Your email address" />
        <button type="submit" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Tell me"}</button>
      </form>
      <p className="hm-note" role={wrong ? "alert" : undefined}>{wrong ?? "One email when you can download it."}</p>
    </>
  );
}
