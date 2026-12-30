import type { ReactNode } from "react";
import { url } from "@/lib/seo";
import { findFreeTool, FREE_TOOLS, toolPath } from "@/lib/tools/catalog";
import { CARDS, type CardName, type Silk } from "@/app/components/home/cards";
import Site, { Band, End, Faq as Questions } from "@/app/components/home/Site";

// The frame every free tool sits in: the tool itself, a written explanation of what it checks and why, questions, the other tools, and a way into Populr.
//
// The explanation is the part search engines rank and the part people link to. A tool page
// that is only a form is a thin page; one that explains the subject properly is the best
// answer to the search that found it.

export type Faq = { q: string; a: string };

const ld = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** Each tool's colour, and its picture from the home page's wall. */
const ART: Record<string, { silk: Silk; card: CardName }> = {
  "ai-crawler-checker": { silk: "sky", card: "crawlers" },
  "llms-txt-generator": { silk: "plum", card: "llms" },
  "schema-markup-generator": { silk: "moss", card: "schema" },
  "link-preview-checker": { silk: "clay", card: "preview" },
  "robots-txt-generator": { silk: "indigo", card: "robots" },
  "serp-preview": { silk: "teal", card: "title" },
  "compare-websites": { silk: "plum", card: "versus" },
  "website-badge": { silk: "ochre", card: "badge" },
};

const CHECK = { href: "/check", name: "SEO & AI visibility check", blurb: "Fourteen checks on your home page, with a score you can share.", card: "score" as CardName };

/** Every free tool but the one being looked at. */
export function ToolTiles({ except }: { except?: string }) {
  const tools = FREE_TOOLS.filter((t) => t.slug !== except).map((t) => ({ href: toolPath(t.slug), name: t.name, blurb: t.blurb, card: ART[t.slug]?.card ?? "score" }));
  return (
    <ul className="tl-tiles">
      {[CHECK, ...tools].map((t) => (
        <li key={t.href}><a href={t.href}>{CARDS[t.card]}<b>{t.name}</b><span>{t.blurb}</span></a></li>
      ))}
    </ul>
  );
}

export default function ToolPage({ slug, eyebrow, h1, sub, tool, children, faq }: {
  slug: string;
  eyebrow: string;
  h1: string;
  sub: string;
  tool: ReactNode;
  children: ReactNode;
  faq: Faq[];
}) {
  const info = findFreeTool(slug)!;
  const canonical = url(toolPath(slug));
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${canonical}#app`,
        name: info.name,
        url: canonical,
        description: info.description,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        browserRequirements: "Requires JavaScript",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@id": url("/#organization") },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Populr", item: url("/") },
          { "@type": "ListItem", position: 2, name: "Free tools", item: url("/tools") },
          { "@type": "ListItem", position: 3, name: info.name, item: canonical },
        ],
      },
      ...(faq.length ? [{
        "@type": "FAQPage",
        "@id": `${canonical}#faq`,
        mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      }] : []),
    ],
  };

  return (
    <Site>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld(graph) }} />
      <main>
        <Band silk={ART[slug]?.silk ?? "hero"} title={h1} sub={sub} crumbs={[{ href: "/tools", label: "Free tools" }, { label: info.name }]} lift>
          <p className="hm-band-meta">{eyebrow}</p>
        </Band>
        <div className="hm-wide">
          <div className="hm-sheet">{tool}</div>
          <article className="tl-article">{children}</article>
        </div>
        {faq.length > 0 && <Questions items={faq} />}
        <section className="hm-part hm-wide">
          <h2>More free tools</h2>
          <ToolTiles except={slug} />
        </section>
        <End silk={ART[slug]?.silk} title="Rather have it fixed for you?" sub="Populr reads your site, fixes titles, descriptions, structured data and llms.txt, and keeps them fixed as the site changes. Developers can switch it on from VS Code or Cursor.">
          <a className="hm-btn" href="/check">Check my whole site</a>
          <a className="hm-btn hm-btn-line" href="/app">Start free</a>
        </End>
      </main>
    </Site>
  );
}
