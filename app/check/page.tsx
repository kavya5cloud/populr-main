import type { Metadata } from "next";
import { runChecks } from "@/lib/check/checks";
import Site, { Band, Faq } from "../components/home/Site";
import { CheckForm } from "./CheckClient";

// /check — the free SEO & AI-readiness check. Indexable: it's a tool people search for.
// Each result lives at /check/<domain>, made to be shared.

export const metadata: Metadata = {
  title: "Free SEO & AI visibility check",
  description: "Check your site in ten seconds: 14 things Google, ChatGPT, Claude and Perplexity look for — titles, structured data, llms.txt, AI crawler access. Free.",
  alternates: { canonical: "/check" },
};

// The list of checks comes from the checks themselves, so the page can't drift from them.
const CHECKS = runChecks({ finalUrl: "https://example.com/", html: "", robots: null, llms: null, sitemap: null });

const FAQ = [
  { q: "Is it free?", a: "Yes. No sign-up, no email. Run it on your site or a competitor's." },
  { q: "What does it look at?", a: "Your home page as it's served, plus robots.txt, /llms.txt and /sitemap.xml — the same public files search engines and AI crawlers read. Nothing behind a login." },
  { q: "How is the score worked out?", a: "Each check is worth the points shown, and the score is the total of the checks your site passes. Nothing is estimated — every line says what we found." },
  { q: "Why does AI readiness matter?", a: "More people ask ChatGPT, Claude or Perplexity which business to use. They can only recommend what they can read and understand: structured data, an llms.txt, and robots.txt rules that let their crawlers in." },
  { q: "How do I fix what it finds?", a: "Each failed check says what to change. Or let Populr do it: it drafts the fixes, you approve them, and they go live — through a one-line snippet or your coding agent." },
];

export default function CheckPage() {
  return (
    <Site>
      <main>
        <Band silk="teal" title="Can Google and ChatGPT find your business?" sub="Fourteen checks on what search engines and AI assistants read: your titles, structured data, link previews, llms.txt and whether AI crawlers are let in. You get a score to share and a fix for everything that fails.">
          <CheckForm />
          <p className="hm-band-meta">Free, about ten seconds, no sign-up</p>
        </Band>

        <section className="hm-part hm-wide">
          <h2>What it checks</h2>
          <div className="ck-what-grid">
            {(["search", "ai"] as const).map((g) => (
              <div key={g} className="ck-what-col">
                <h3>{g === "search" ? "Search basics" : "AI & sharing readiness"} <span>50 pts</span></h3>
                <ul>
                  {CHECKS.filter((c) => c.group === g).map((c) => <li key={c.id}><span>{c.label}</span><b>{c.points}</b></li>)}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <Faq items={FAQ} />

        <p className="hm-measure ck-more">Want to see how you stand? <a href="/tools/compare-websites">Compare your site with a competitor&apos;s</a>. Only need one thing? There are <a href="/tools">free tools</a> for llms.txt, robots.txt, structured data, link previews and Google titles.</p>
      </main>
    </Site>
  );
}
