import type { Metadata } from "next";
import { CompareForm } from "@/app/check/CheckClient";
import { OG_DEFAULTS } from "@/lib/seo";
import { findFreeTool } from "@/lib/tools/catalog";
import ToolPage, { type Faq } from "../_components/ToolPage";

const tool = findFreeTool("compare-websites")!;

export const metadata: Metadata = {
  title: tool.title,
  description: tool.description,
  alternates: { canonical: "/tools/compare-websites" },
  openGraph: { ...OG_DEFAULTS, title: tool.title, description: tool.description, url: "/tools/compare-websites", type: "website" },
};

const FAQ: Faq[] = [
  { q: "Is it free?", a: "Yes. No sign-up and no email. You can run about five comparisons every ten minutes." },
  { q: "Does the higher score rank higher on Google?", a: "Not necessarily. The score counts what a home page gives search engines and AI assistants to read. Rankings also depend on things this doesn't measure, like how useful the pages are, who links to them and how old the site is." },
  { q: "Will the other site know I checked it?", a: "We open its home page and three public files, the way a search engine does. Its owner may see one visit from PopulrCheck in the server's logs. We don't tell them anything, and nothing says who asked." },
  { q: "Can I share the result?", a: "Yes. Each comparison has its own link, and the link shows both scores when you post it. We ask search engines not to list these pages." },
  { q: "Why does a big company score badly?", a: "Often because it doesn't need to try. People already search for it by name. A small business doesn't have that, so clear titles, descriptions and structured data matter more to you than to them." },
  { q: "What if a site can't be compared?", a: "Some sites turn away anything that isn't a person with a browser. When that happens we say so and don't guess a score." },
];

export default function Page() {
  return (
    <ToolPage
      slug="compare-websites"
      eyebrow="Free, no sign-up"
      h1="Your website next to a competitor's"
      sub="Enter two addresses. You get both scores, what each site does that the other doesn't, and what to change to catch up."
      tool={<div className="tl-tool"><CompareForm /></div>}
      faq={FAQ}
    >
      <h2>What gets compared</h2>
      <p>The same fourteen checks run on both home pages. Half the points are search basics: the page title, the description, one main heading, a sitemap, and whether Google is allowed in. The other half is what AI assistants and link previews use: structured data, an <code>llms.txt</code>, a picture for shared links, and whether crawlers from ChatGPT, Claude and Perplexity are let in. The <a href="/check">full list, with points</a>, is on the check page.</p>

      <h2>How to use the result</h2>
      <ul>
        <li><b>Start with what they have and you don&apos;t.</b> That list is sorted by points, so the first line is worth the most. Each one says what to change.</li>
        <li><b>Then look at what neither of you has.</b> If a whole market is missing structured data or an <code>llms.txt</code>, being first costs you an afternoon.</li>
        <li><b>Leave alone what you both pass.</b> It&apos;s done.</li>
      </ul>

      <h2>Pick the right site to compare with</h2>
      <p>The best one isn&apos;t the biggest name in your field. Search Google for what you sell, the way a customer would, and take the first business your size in the results. Then ask ChatGPT the same question and see who it names. If both name the same business, that&apos;s the one.</p>

      <h2>What a comparison can&apos;t tell you</h2>
      <p>It reads the home page, so a strong blog or a hundred good product pages won&apos;t show up here. It doesn&apos;t count links from other sites or guess at traffic. We&apos;d rather leave those out than show you a number we made up. For a closer look at one site, open its own result from the comparison.</p>

      <h2>After you catch up</h2>
      <p>Most of the fixes are a line or two in the page&apos;s <code>&lt;head&gt;</code>. The <a href="/tools/schema-markup-generator">structured data generator</a> and the <a href="/tools/llms-txt-generator">llms.txt generator</a> write two of the bigger ones for you. When you&apos;re happy with your score, put it in your footer with a <a href="/tools/website-badge">score badge</a>.</p>
    </ToolPage>
  );
}
