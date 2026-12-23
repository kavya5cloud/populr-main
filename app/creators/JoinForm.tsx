"use client";
import { useState, type FormEvent } from "react";
import { NICHES } from "@/lib/creators/types";
import { humanError } from "@/lib/ui/errors";

export default function JoinForm() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "busy") return;
    setState("busy"); setErr(null);
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "");
    try {
      const r = await fetch("/api/creator-join", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: text("name"), email: text("email"), profile: text("profile"), city: text("city"), languages: text("languages"),
          rate: text("rate"), niches: f.getAll("niches"), consent: f.get("consent") === "on", company_url: text("company_url"),
        }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || d?.error) { setErr(humanError(d, r.status)); setState("idle"); return; }
      setState("done");
    } catch { setErr("We couldn't reach Populr. Check your connection and try again."); setState("idle"); }
  }

  if (state === "done") {
    return (
      <div role="status" className="cr-done">
        <h2>Thanks, we&apos;ve got it</h2>
        <p>We&apos;ll look at your profile and list you if it fits. Businesses then message you on Instagram or YouTube.</p>
      </div>
    );
  }

  return (
    <form className="ea-form" onSubmit={submit}>
      <div className="ea-row">
        <label className="ea-field"><span>Your name</span><input name="name" required maxLength={80} autoComplete="name" /></label>
        <label className="ea-field"><span>Email <em>businesses don&apos;t see this</em></span><input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
      </div>
      <label className="ea-field"><span>Instagram or YouTube profile</span><input name="profile" required maxLength={300} placeholder="instagram.com/yourname" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
      <div className="ea-row">
        <label className="ea-field"><span>City</span><input name="city" required maxLength={80} placeholder="Bengaluru" autoComplete="address-level2" /></label>
        <label className="ea-field"><span>Languages you film in</span><input name="languages" maxLength={120} placeholder="Kannada, English" /></label>
      </div>
      <fieldset className="cr-niches">
        <legend>What you film</legend>
        {NICHES.map((n) => <label key={n}><input type="checkbox" name="niches" value={n} /><span>{n}</span></label>)}
      </fieldset>
      <label className="ea-field"><span>What you charge <em>optional</em></span><input name="rate" maxLength={60} placeholder="From ₹2,000 a video" /></label>
      <label className="cr-hide" aria-hidden="true">Company website<input name="company_url" tabIndex={-1} autoComplete="off" /></label>
      <label className="cr-consent"><input type="checkbox" name="consent" required /><span>I&apos;m 18 or over, this profile is mine, and businesses on Populr can see everything here except my email.</span></label>
      {err && <div className="ea-err" role="alert">{err}</div>}
      <button className="hm-btn" type="submit" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Join as a creator"}</button>
    </form>
  );
}
