import { AGENTS } from "@/app/app/_lib/catalog";
import type { App } from "@/lib/live/types";
import { FROM_OWNER } from "@/lib/work/types";

// How each window looks: its name, its colour, and where the owner takes the piece when Populr
// can't post it for them.

export type Look = { name: string; does: string; agent: string; colour: string; mark: React.ReactNode; address: string; open?: { href: string; label: string }; limit: number };

const icon = (children: React.ReactNode) => <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
/** The same drawing the dashboard uses for that agent. */
const ours = (id: string) => icon(AGENTS.find((a) => a.id === id)?.icon);

export const LOOKS: Record<App, Look> = {
  linkedin: { name: "LinkedIn", does: "Writes one post a day from something real on your website.", agent: "LinkedIn agent", colour: "#0a66c2", mark: ours("linkedin"), address: "New LinkedIn post", open: { href: "https://www.linkedin.com/feed/", label: "Open LinkedIn" }, limit: 3_000 },
  x: { name: "X", does: "Writes one short post, under 280 characters.", agent: "X agent", colour: "#17181c", mark: ours("x"), address: "New post on X", open: { href: "https://x.com/compose/post", label: "Open X" }, limit: 280 },
  instagram: { name: "Instagram", does: "Writes the caption and makes a square picture.", agent: "Instagram agent", colour: "#b8306e", mark: icon(<><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="16.8" cy="7.2" r="1" fill="currentColor" stroke="none" /></>), address: "New Instagram post", open: { href: "https://www.instagram.com/", label: "Open Instagram" }, limit: 2_200 },
  facebook: { name: "Facebook", does: "Writes to the people who already follow your page.", agent: "Facebook agent", colour: "#1b62d6", mark: icon(<><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><path d="M15.5 8h-1.4c-1.2 0-1.9.8-1.9 2v10M9.6 13h5" /></>), address: "New post on your page", open: { href: "https://www.facebook.com/", label: "Open Facebook" }, limit: 5_000 },
  threads: { name: "Threads", does: "Writes one short post in your own words.", agent: "Threads agent", colour: "#17181c", mark: icon(<><circle cx="12" cy="12" r="3.6" /><path d="M15.6 8.6v4.6c0 3.4 4.4 2.9 4.4-1.4A8 8 0 1 0 16 18.9" /></>), address: "New post on Threads", open: { href: "https://www.threads.com/", label: "Open Threads" }, limit: 500 },
  reddit: { name: "Reddit", does: "Finds a question people ask and answers it honestly.", agent: "Reddit agent", colour: "#c33f0b", mark: ours("reddit"), address: "A reply on Reddit", open: { href: "https://www.reddit.com/", label: "Open Reddit" }, limit: 10_000 },
  google: { name: "Google", does: "Fixes the first thing that hides you on Google.", agent: "Google agent", colour: "#1a7340", mark: ours("seo"), address: "How Google sees you", limit: 20_000 },
  email: { name: "Email", does: "Writes a first email to a business that could buy.", agent: "Email agent", colour: "#8a5a12", mark: ours("outreach"), address: "New email", limit: 10_000 },
  blog: { name: "Blog", does: "Plans a page that answers what buyers ask.", agent: "Blog agent", colour: "#5c4aa8", mark: ours("articles"), address: "A page for your website", limit: 20_000 },
};

/** No website: the agents work from what the owner wrote. */
export const told = (u: string) => u === FROM_OWNER;
export const nice = (u: string) => told(u) ? "What you told us" : u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
/** "Offer on all orders | T&Cs apply" is a banner. Only its first part is worth reading out. */
export const spoken = (q: string) => q.split(" | ")[0];
