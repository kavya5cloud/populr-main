"use client";

import { useEffect, useState } from "react";

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** On the dashboard: cold emails that need the owner today. Nothing when none do. */
export function EmailsDue() {
  const [at, setAt] = useState({ due: 0, ready: 0 });
  useEffect(() => {
    void fetch("/api/outreach?count=1", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (d?.ok) setAt({ due: d.due, ready: d.ready }); }).catch(() => {});
  }, []);
  if (!at.due && !at.ready) return null;
  return (
    <div className="td-note" style={{ marginBottom: 18 }}>
      <p>{[at.due && `${n(at.due, "business hasn't", "businesses haven't")} answered in four days`, at.ready && `${n(at.ready, "cold email is", "cold emails are")} ready to send`].filter(Boolean).join(", and ")}.</p>
      <a className="td-link" href="/studio/outreach">Open cold email</a>
    </div>
  );
}
