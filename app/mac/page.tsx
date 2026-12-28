import type { Metadata } from "next";
import Image from "next/image";
import { MAC_APP } from "@/lib/mac-app";
import { OG_DEFAULTS } from "@/lib/seo";
import Site, { Band, End, Faq } from "../components/home/Site";
import Waitlist from "./Waitlist";
import "./mac.css";

// /mac — Populr SEO for Mac. Before Apple has checked the app it takes email addresses; after
// that it's the download. Which one it is depends only on MAC_APP.file.

const out = MAC_APP.file !== null;
const description = "A free Mac app that reads your whole website the way Google, shared links and AI assistants do, then shows what to fix and how. No account needed.";

export const metadata: Metadata = {
  title: "Free SEO checker for Mac",
  description,
  alternates: { canonical: "/mac" },
  openGraph: { ...OG_DEFAULTS, type: "website", url: "/mac", title: out ? "Populr SEO is now on Mac" : "Populr SEO is coming to Mac", description },
  twitter: { card: "summary_large_image", title: out ? "Populr SEO is now on Mac" : "Populr SEO is coming to Mac", description },
};

const FAQ = [
  { q: "Is it free?", a: "Yes. The whole app is free, and it doesn't ask for an account." },
  { q: "What does it send to Populr?", a: "Nothing. Your Mac reads the pages itself, and the results stay on it." },
  { q: "Does it change my website?", a: "No. It only reads pages. For each problem it gives you instructions you can paste into Claude Code, Cursor or any other coding assistant, and you decide what changes." },
  { q: "How big a website can it read?", a: "Up to 60 pages. It starts at your home page and your sitemap, and follows your own links from there." },
  { q: "Can it check a site that isn't live yet?", a: "Yes. If the site is running on your Mac, the app finds it and offers to check it. It can't read a folder of files that isn't running." },
  { q: "I use VS Code or Cursor. Which one should I get?", a: "The checks are the same. The extension also shows the file behind each problem and can have your editor's AI fix it. The Mac app is for when you'd rather not open an editor, or you look after several sites." },
];

const PARTS = [
  { src: "/mac/issues.webp", w: 1920, h: 1340, title: "What's wrong, and what to do about it", text: "Every problem comes with why it matters, how to fix it and the pages it's on. Copy the fix and paste it into the coding AI you already use.", alt: "The Issues screen. A page with no title is selected, with why it matters, how to fix it, a Copy fix for AI button and the page it's on." },
  { src: "/mac/readers.webp", w: 1920, h: 703, title: "One page, three readers", text: "Google shows a title and a line of text. A shared link shows a picture. An AI assistant gets words and nothing else. See all three, side by side.", alt: "Three cards for the same home page: its Google result, its preview when the link is shared, and the plain text an AI assistant reads." },
];

export default function Mac() {
  const get = <a className="hm-btn" href={MAC_APP.file ?? undefined} download>Download for Mac</a>;
  return (
    <Site>
      <main className="mc">
        <Band
          silk="hero" lift
          title={out ? "Populr SEO is now on Mac" : "Populr SEO is coming to Mac"}
          sub="A free app that reads your whole website the way Google, shared links and AI assistants do, then shows you what to fix."
        >
          {out ? <><div className="hm-acts-row">{get}</div><p className="hm-band-meta">Free, no account. Needs {MAC_APP.needs}.</p></> : <Waitlist />}
        </Band>
        <div className="hm-wide mc-first">
          <Image src="/mac/overview.webp" width={1920} height={1340} sizes="(min-width:1140px) 1100px, 100vw" priority alt="The app's Overview of a sample website: 13 things to fix, a bar for each of its 14 pages, and a list of where to start." />
          <p className="mc-note">One bar for each page. Taller means more to fix. When something is broken, the light turns coral. The pictures show Latewren, a startup we made up.</p>
        </div>
        {PARTS.map((p) => (
          <section key={p.src} className="hm-part hm-wide mc-part">
            <h2>{p.title}</h2>
            <p>{p.text}</p>
            <Image src={p.src} width={p.w} height={p.h} sizes="(min-width:1140px) 1100px, 100vw" alt={p.alt} />
          </section>
        ))}
        <Faq items={FAQ} title="Questions" />
        {out
          ? <End title="Check your own site" sub={`Free, no account. Needs ${MAC_APP.needs}.`}>{get}<a className="hm-btn hm-btn-line" href="/developers#install">Get the editor extension</a></End>
          : <End title="Rather not wait?" sub="Check your home page in the browser now, or get the free extension for VS Code and Cursor."><a className="hm-btn" href="/check">Check my site</a><a className="hm-btn hm-btn-line" href="/developers">Get the extension</a></End>}
      </main>
    </Site>
  );
}
