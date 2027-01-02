import type { Metadata } from "next";
import Wall from "./Wall";
import "./live.css";

// Every agent at work at once, each in a window of its own. The home page sends people here with
// their website, and it starts by itself.

export const metadata: Metadata = { title: "Watch your marketing team work", robots: { index: false, follow: false, nocache: true } };

export default function Page() {
  return <Wall />;
}
