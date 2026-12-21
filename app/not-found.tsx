import type { Metadata } from "next";
import { Door } from "./components/home/Site";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <Door>
      <h1>There&apos;s no page here</h1>
      <p>The link may be old, or the address may have a typo in it.</p>
      <div className="door-links">
        <a href="/">Home</a>
        <a href="/check">Free SEO check</a>
        <a href="/tools">Free tools</a>
        <a href="/guides">Guides</a>
      </div>
      <a className="hm-btn" href="/app">Open Populr</a>
    </Door>
  );
}
