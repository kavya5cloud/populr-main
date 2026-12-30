"use client";
import { useState, type FormEvent } from "react";

/** Asks for a free first look. A person reads it and answers by email. */
export default function Ask() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [wrong, setWrong] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "busy") return;
    const f = new FormData(e.currentTarget), said = (name: string) => String(f.get(name) ?? "").trim();
    setState("busy"); setWrong(null);
    const r = await fetch("/api/early-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: said("email"), website: said("website"), interests: ["ai_report"],
        project: said("rivals") ? `AI report. Rivals: ${said("rivals")}` : "AI report",
      }),
    }).catch(() => null);
    if (r?.ok) return setState("done");
    setState("idle");
    setWrong(r?.status === 422 ? "That email address doesn't look right." : r?.status === 429 ? "Too many tries. Wait a minute and try again." : "That didn't go through. Please try again.");
  }

  if (state === "done") {
    return (
      <div id="ask" className="ar-ask" role="status">
        <h2>We have it</h2>
        <p>We&apos;ll ask the questions and email you what the AI said.</p>
      </div>
    );
  }
  return (
    <form id="ask" className="ar-ask" onSubmit={submit}>
      <h2>Get a free first look</h2>
      <p>We&apos;ll ask an AI ten questions your buyers might ask, and email you who it named.</p>
      <label>Your website<input name="website" required autoComplete="url" inputMode="url" placeholder="yourcompany.com" maxLength={300} /></label>
      <label>Work email<input name="email" type="email" required autoComplete="email" placeholder="you@yourcompany.com" maxLength={200} /></label>
      <label>Two or three rivals<input name="rivals" placeholder="Who do buyers compare you with?" maxLength={300} /></label>
      <button type="submit" className="hm-btn" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Ask for my first look"}</button>
      <p className="ar-small" role={wrong ? "alert" : undefined}>{wrong ?? "Free. We only use your email to answer you."}</p>
    </form>
  );
}
