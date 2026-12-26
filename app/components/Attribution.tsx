"use client";

import { useEffect } from "react";
import { classify, serializeTouch, SOURCE_COOKIE, SOURCE_MAX_AGE } from "@/lib/growth/attribution";

// Notes, once, the channel that brought a visitor — a utm_source or the referring site, and
// the kind of page they landed on. First touch only: a cookie already set is left alone.
// The visit is then counted, as one more for that channel.
// No identifier goes in it (see lib/growth/attribution.ts).

export default function Attribution() {
  useEffect(() => {
    try {
      if (document.cookie.split("; ").some((c) => c.startsWith(`${SOURCE_COOKIE}=`))) return;
      const u = new URL(window.location.href);
      const touch = classify({
        utmSource: u.searchParams.get("utm_source") ?? u.searchParams.get("ref"),
        utmCampaign: u.searchParams.get("utm_campaign"),
        referrer: document.referrer,
        landing: u.pathname,
        ownHost: u.hostname,
      });
      if (!touch) return;
      document.cookie = `${SOURCE_COOKIE}=${serializeTouch(touch)}; Path=/; Max-Age=${SOURCE_MAX_AGE}; SameSite=Lax${u.protocol === "https:" ? "; Secure" : ""}`;
      fetch("/api/growth/visit", { method: "POST", keepalive: true }).catch(() => {});
    } catch { /* cookies blocked: the signup still counts, as "unknown" */ }
  }, []);
  return null;
}
