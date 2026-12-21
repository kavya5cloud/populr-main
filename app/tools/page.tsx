import type { Metadata } from "next";
import { url, OG_DEFAULTS } from "@/lib/seo";
import { FREE_TOOLS, toolPath } from "@/lib/tools/catalog";
import Site, { Band, End } from "@/app/components/home/Site";
import { ToolTiles } from "./_components/ToolPage";

export const metadata: Metadata = {
  title: "Free SEO & AI Search Tools",
  description: "Free tools to get found on Google and in ChatGPT, Claude and Perplexity: an SEO check, AI crawler checker, llms.txt and schema generators. No sign-up.",
  alternates: { canonical: "/tools" },
  openGraph: { ...OG_DEFAULTS, title: "Free SEO & AI Search Tools", url: "/tools", type: "website" },
};

const ALL = [
  { href: "/check", name: "SEO & AI visibility check", blurb: "Fourteen checks on your home page — titles, structured data, llms.txt, AI crawler access, link previews — and a score you can share." },
  ...FREE_TOOLS.map((t) => ({ href: toolPath(t.slug), name: t.name, blurb: t.blurb })),
];

const ld = {
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  "@id": `${url("/tools")}#page`,
  name: "Free SEO & AI search tools",
  url: url("/tools"),
  isPartOf: { "@id": url("/#website") },
  mainEntity: {
    "@type": "ItemList",
    itemListElement: ALL.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, url: url(t.href) })),
  },
};

export default function ToolsHub() {
  return (
    <Site>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <main>
        <Band silk="hero" title="Free tools to get found on Google and in AI answers" sub="People ask Google, and they ask ChatGPT, Claude and Perplexity. These check and fix the things all of them read. Each one is free, and useful on its own.">
          <p className="hm-band-meta">No sign-up, no email</p>
        </Band>
        <section aria-label="Tools" className="hm-wide tl-hub"><ToolTiles /></section>
        <section className="hm-measure tl-article">
          <h2>Where to start</h2>
          <p>Run the <a href="/check">SEO &amp; AI visibility check</a> on your home page first — it covers the basics in ten seconds and tells you which of the other tools you need. If it says AI crawlers are blocked, the <a href="/tools/ai-crawler-checker">AI crawler checker</a> shows which ones and the rule doing it. If you have no structured data or llms.txt, the generators build both from facts you already have.</p>
          <p>We used the AI crawler checker on India&apos;s 500 biggest <code>.in</code> websites — <a href="/research/ai-crawlers-india">read what we found</a>.</p>
          <p>Want the background first? The <a href="/guides">guides</a> explain <a href="/guides/what-is-geo-generative-engine-optimization">how AI search picks businesses</a> and <a href="/guides/what-is-llms-txt">what llms.txt is for</a>.</p>
        </section>
        <End title="Rather not do it by hand?" sub="Populr runs these checks on your whole site, fixes what they find, and keeps it fixed. Or a developer can switch it on from VS Code or Cursor in one click.">
          <a className="hm-btn" href="/app">Start free</a>
          <a className="hm-btn hm-btn-line" href="/developers">For developers</a>
        </End>
      </main>
    </Site>
  );
}
