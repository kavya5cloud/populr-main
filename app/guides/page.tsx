import type { Metadata } from "next";
import Site, { Band, End, Story } from "@/app/components/home/Site";
import { allGuides } from "@/lib/guides";
import { SITE_NAME, url, OG_DEFAULTS } from "@/lib/seo";
import { guideSilk, onDate } from "./look";

// The guides index.
//
// Also the internal-linking hub: every guide links here and here links to every guide, so a
// crawler reaching any one of them reaches all of them. Three orphan pages with no path
// between them get discovered slowly and ranked worse than the same three connected.

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Guides",
  description:
    "Practical guides on marketing without a marketing team — what agencies cost, how to be cited by AI assistants, and why AI writing tools invent statistics.",
  alternates: { canonical: url("/guides"), types: { "application/rss+xml": "/guides/feed.xml" } },
  openGraph: { ...OG_DEFAULTS,
    type: "website",
    title: `Guides — ${SITE_NAME}`,
    description: "Practical guides on marketing without a marketing team.",
    url: url("/guides"),
    siteName: SITE_NAME,
  },
};

export default function GuidesIndex() {
  const guides = allGuides();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${url("/guides")}#collection`,
    name: `Guides — ${SITE_NAME}`,
    url: url("/guides"),
    publisher: { "@id": url("/#organization") },
    hasPart: guides.map((g) => ({
      "@type": "Article",
      headline: g.title,
      description: g.description,
      url: url(`/guides/${g.slug}`),
      datePublished: g.published,
    })),
  };

  return (
    <Site>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main>
        <Band
          silk="plum"
          title="Guides"
          sub="Written by us, about things we actually did. No generated filler: a company arguing that AI content should be grounded in something real should not publish the opposite."
        />
        <div className="hm-measure g-list">
          {guides.map((g) => (
            <Story
              key={g.slug} href={`/guides/${g.slug}`} silk={guideSilk(g.slug)} title={g.title} sub={g.description}
              meta={<><time dateTime={g.published}>{onDate(g.published)}</time>, {g.readingMinutes} min read</>}
            />
          ))}
        </div>
        <End silk="plum" title="Rather have the marketing done?" sub="Populr is an AI CMO for founders without a marketing hire. Paste your website and it builds the plan.">
          <a className="hm-btn" href="/app">Try it free for 14 days</a>
        </End>
      </main>
    </Site>
  );
}
