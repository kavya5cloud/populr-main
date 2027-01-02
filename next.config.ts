import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Content Security Policy. The app previously shipped no CSP at all, so nothing
// constrained script/style/connect sources.
//
// script-src: Next.js inlines its bootstrap/hydration scripts, so 'unsafe-inline' is
// required unless we move to per-request nonces (which needs middleware). 'unsafe-eval'
// is DEV ONLY — the dev server's HMR evaluates modules with eval, while the production
// bundle contains none (verified against .next/static), so production stays strict.
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // The Supa Launch badge is served from their R2 bucket. A badge host has to be named
  // here or the image is blocked with no visible cause — the page just renders a gap.
  "img-src 'self' data: blob: https://r2.direasy-multi-tenant.focusapps.app",
  "font-src 'self' https://fonts.gstatic.com data:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "connect-src 'self' https://vitals.vercel-insights.com",
  // The CMO's voice replies arrive as data: WAV. Without media-src, default-src 'self'
  // blocked every one of them and calls were silent in production.
  "media-src 'self' data: blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

// The link preview checker shows a site's own share image — from that site, wherever it's
// hosted — so that one page allows images from any https origin. Nothing else changes: no
// script, frame or connection is loosened, and every other page keeps the policy above.
const previewCsp = csp.replace(/img-src [^;]+/, "img-src 'self' data: blob: https:");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      // NO host or protocol redirects here. They belong to the platform, and duplicating
      // them in the app caused an outage.
      //
      // A previous version redirected www → non-www from here, reasoning that it was
      // harmless insurance on top of Vercel's own domain redirect. That was wrong. Vercel's
      // primary domain was www, so it redirected non-www → www while this redirected
      // www → non-www, and every URL on the site bounced between the two until the browser
      // gave up. "Belt and braces" only holds when both point the same way; two redirects
      // pointing at each other is not redundancy, it is a loop.
      //
      // The canonical host is declared once, in lib/seo.ts, and enforced in exactly one
      // place: Vercel's domain settings. To switch to non-www, change it there — nothing
      // here needs to know.
      // People type it. Prices are on the home page, so this isn't permanent: it may be a page one day.
      { source: "/pricing", destination: "/#pricing", permanent: false },
      // People type these too, and every one of them was a page that isn't there.
      ...["/login", "/signin", "/sign-in"].map((source) => ({ source, destination: "/app?signin=1", permanent: false })),
      ...["/signup", "/sign-up", "/register"].map((source) => ({ source, destination: "/app?signup=1", permanent: false })),
      { source: "/compare/okara", destination: "/compare", permanent: true },
      { source: "/privacy-policy", destination: "/privacy", permanent: true },
      { source: "/terms-of-service", destination: "/terms", permanent: true },
      { source: "/terms-and-conditions", destination: "/terms", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // microphone=(self): voice calls with the CMO need it on our own pages. It was
          // microphone=(), which refused the microphone everywhere — including here — so the
          // call feature would have failed on its first step in production. Still denied to
          // any embedded third party.
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
      // Later rules win for the same header, so this replaces the policy on one page only.
      { source: "/tools/link-preview-checker", headers: [{ key: "Content-Security-Policy", value: previewCsp }] },
    ];
  },
};

export default nextConfig;
