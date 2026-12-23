"use client";
import { useEffect, useState } from "react";
import type { CreatorRow, CreatorStatus } from "@/lib/creators/types";

// People who asked to be listed. Nobody is shown to a business until they're approved here.

export default function AdminCreators() {
  const [rows, setRows] = useState<CreatorRow[]>([]);
  const [state, setState] = useState<"loading" | "forbidden" | "error" | "ok">("loading");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/creators", { cache: "no-store" }).then(async (r) => {
      if (!r.ok) return setState(r.status === 403 ? "forbidden" : "error");
      setRows((await r.json()).creators); setState("ok");
    }).catch(() => setState("error"));
  }, []);

  const decide = async (id: string, status: CreatorStatus) => {
    setBusy(id);
    const r = await fetch("/api/admin/creators", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status }) }).catch(() => null);
    if (r?.ok) setRows((await r.json()).creators); else setState("error");
    setBusy(null);
  };

  const waiting = rows.filter((r) => r.status === "new").length;
  return (
    <div className="appui">
      <main className="mu">
        <header className="mu-head">
          <div>
            <p className="mu-eyebrow">Admin</p>
            <h1>Creators</h1>
            <p className="mu-sub">Before you approve someone, message the profile and check it&apos;s theirs. Anyone can type someone else&apos;s link.</p>
          </div>
        </header>
        {state === "loading" && <div className="mu-skel" />}
        {state === "forbidden" && <p className="mu-note">Sign in with an admin account to see this.</p>}
        {state === "error" && <p className="mu-note">That didn&apos;t load. Refresh to try again.</p>}
        {state === "ok" && (
          <section className="mu-card">
            <h2>{waiting} waiting, {rows.filter((r) => r.status === "approved").length} listed</h2>
            {rows.length === 0 ? <p className="mu-empty">Nobody has joined yet.</p> : (
              <div className="gr-scroll"><table className="mu-table">
                <thead><tr><th>Name</th><th>Profile</th><th>City</th><th>Films</th><th>Charges</th><th>Email</th><th>Status</th><th></th></tr></thead>
                <tbody>{rows.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td><td><a href={c.url} target="_blank" rel="noopener noreferrer">{c.handle}</a></td><td>{c.city}</td><td>{c.niches.join(", ")}</td><td>{c.rate ?? ""}</td><td>{c.email}</td><td>{c.status}</td>
                    <td className="cr-acts">
                      {c.status !== "approved" && <button className="lwa-btn" disabled={busy === c.id} onClick={() => decide(c.id, "approved")}>Approve</button>}
                      {c.status !== "rejected" && <button className="lwa-btn" disabled={busy === c.id} onClick={() => decide(c.id, "rejected")}>{c.status === "approved" ? "Take down" : "Reject"}</button>}
                    </td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
