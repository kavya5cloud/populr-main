"use client";

import { useEffect } from "react";
import { Door } from "./components/home/Site";
import { isOldVersion, reloadOnce } from "@/lib/stale-page";

// What someone sees when a page breaks. Without it they got white space and the words
// "Application error: a client-side exception has occurred".

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // A tab left open through a release asks for files that no longer exist. A reload is the
    // whole cure, so do that rather than explain it.
    if (isOldVersion(error) && reloadOnce()) return;
    console.error(error);
  }, [error]);

  return (
    <Door>
      <h1>That didn&apos;t load</h1>
      <p>Something went wrong on our side. Your work is saved, so trying again is safe.</p>
      <button className="hm-btn" onClick={() => retry()}>Try again</button>
      <div className="door-links">
        <a href="/">Home</a>
        <a href="/app">Dashboard</a>
        <a href="mailto:team@trypopulr.in">Tell us about it</a>
      </div>
    </Door>
  );
}
