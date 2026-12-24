"use client";

import { useEffect } from "react";
import { isOldVersion, reloadOnce } from "@/lib/stale-page";

// The last one, for when the page's own frame fails. It replaces the whole document, so none of
// the site's styles reach it and everything it needs is written here.

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    if (isOldVersion(error) && reloadOnce()) return;
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, boxSizing: "border-box", background: "#f6f5f1", color: "#1b1b18", font: "16px/1.6 system-ui, sans-serif" }}>
        <title>That didn&apos;t load | Populr</title>
        <main style={{ maxWidth: 420, textAlign: "center" }}>
          <h1 style={{ margin: "0 0 8px", fontSize: 28, lineHeight: 1.2 }}>That didn&apos;t load</h1>
          <p style={{ margin: "0 0 24px" }}>Something went wrong on our side. Trying again is safe.</p>
          <button onClick={() => retry()} style={{ border: 0, borderRadius: 999, padding: "12px 22px", background: "#1b1b18", color: "#fff", font: "inherit", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
