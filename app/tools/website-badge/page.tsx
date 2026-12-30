import type { Metadata } from "next";
import { OG_DEFAULTS } from "@/lib/seo";
import { findFreeTool } from "@/lib/tools/catalog";
import ToolPage, { type Faq } from "../_components/ToolPage";
import BadgeMaker from "./BadgeMaker";

const tool = findFreeTool("website-badge")!;

export const metadata: Metadata = {
  title: tool.title,
  description: tool.description,
  alternates: { canonical: "/tools/website-badge" },
  openGraph: { ...OG_DEFAULTS, title: tool.title, description: tool.description, url: "/tools/website-badge", type: "website" },
};

const FAQ: Faq[] = [
  { q: "What does the badge show?", a: "Your score out of 100 from our website check: fourteen things search engines and AI assistants read on a home page. Pressing it opens the full result, so anyone can see what the number is made of." },
  { q: "Does the score update by itself?", a: "Yes. Once a score is a week old, the next time someone sees the badge we check your site again. The new score shows within a few hours. If your site is down at that moment, the badge keeps the score it had." },
  { q: "Will it slow my site down?", a: "It's one small picture, under 2 KB, and it only loads when someone scrolls near it. There's no script and no cookie on your site." },
  { q: "Does it help my Google ranking?", a: "No. A badge is for the people reading your page. The fixes behind the score are what help." },
  { q: "Why does the link say nofollow?", a: "Google asks for that on badges and widgets handed out to other sites, so they aren't used to collect links. It protects your site as well as ours." },
  { q: "How do I take it off?", a: "Delete the line you pasted. Nothing else was added." },
];

export default function Page() {
  return (
    <ToolPage
      slug="website-badge"
      eyebrow="Free, no sign-up"
      h1="Your website's score, in your footer"
      sub="Enter your address. We check your home page, then give you a badge with your score and one line to paste."
      tool={<BadgeMaker />}
      faq={FAQ}
    >
      <h2>Where to paste it</h2>
      <ul>
        <li><b>WordPress:</b> Appearance, then Editor, then your footer. Add a Custom HTML block and paste the line. On an older theme, use Appearance, Widgets, Footer.</li>
        <li><b>Shopify:</b> Online Store, Themes, Customize. In the footer, add a Custom Liquid section and paste it there.</li>
        <li><b>Wix and Squarespace:</b> edit the footer and add an Embed or Code block.</li>
        <li><b>Your own code:</b> anywhere in the footer. It&apos;s a link around an image.</li>
      </ul>

      <h2>Who it&apos;s for</h2>
      <p>If you build websites for clients, it shows the work was done properly. If you run a small shop or a new startup, it&apos;s a small sign that somebody looks after the site. If neither of those is you, you probably don&apos;t need one.</p>

      <h2>It can go down as well as up</h2>
      <p>The number isn&apos;t a certificate you earn once. If a redesign drops your page description or blocks a crawler, the badge will say so the week after. Most people find out about these things months later, from their traffic.</p>

      <h2>Get the score up first</h2>
      <p>From 75 the badge says &quot;SEO &amp; AI ready&quot;. Below that it only says &quot;SEO &amp; AI check&quot;. The <a href="/check">full check</a> tells you what&apos;s missing, and you can <a href="/tools/compare-websites">compare your site with a competitor&apos;s</a> to see what they have that you don&apos;t.</p>
    </ToolPage>
  );
}
