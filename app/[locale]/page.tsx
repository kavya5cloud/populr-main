import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Icon from "../components/Icon";
import HomeNav from "../components/home/HomeNav";
import LightField from "../components/home/LightField";
import Mark from "../components/home/Mark";
import { Foot } from "../components/home/Site";
import "../components/home/home.css";
import { LANDING, LANDING_LOCALES, homeAlternates, type LandingLocale } from "@/lib/i18n/landing";
import { SITE_NAME, url, OG_DEFAULTS } from "@/lib/seo";

// The landing page in another language: /hi, /mr, /fr, /de, /es, /pt, /it, /nl, /pl.
//
// Server-rendered and static, so a crawler gets the full text in one response. Every
// version names every other one (hreflang), with English as the default — Google ignores
// hreflang that isn't reciprocal, so the English home lists these too.
//
// Only these nine paths exist: dynamicParams is off, so /anything-else is still a 404 and
// this segment can't swallow routes that don't exist yet.

export const dynamicParams = false;
export function generateStaticParams() {
  return LANDING_LOCALES.map((locale) => ({ locale }));
}

/** The colour of light behind each of the three steps. */
const SILKS = ["teal", "rose", "ochre"] as const;

const isLocale = (l: string): l is LandingLocale => (LANDING_LOCALES as readonly string[]).includes(l);

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const c = LANDING[locale];
  return {
    // Absolute: the copy already carries the brand, and the template would add it twice.
    title: { absolute: c.title },
    description: c.description,
    alternates: { canonical: `/${locale}`, languages: homeAlternates() },
    openGraph: { ...OG_DEFAULTS,
      type: "website", siteName: SITE_NAME, url: url(`/${locale}`),
      title: c.title, description: c.description, locale: c.hreflang.replace("-", "_"),
    },
    twitter: { card: "summary_large_image", title: c.title, description: c.description },
  };
}

export default async function LocalizedLanding({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const c = LANDING[locale];

  // FAQ markup mirrors the questions printed below, word for word.
  const faqLd = {
    "@context": "https://schema.org", "@type": "FAQPage", inLanguage: c.hreflang,
    mainEntity: c.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };

  return (
    <div className="hm" lang={c.hreflang}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd).replace(/</g, "\\u003c") }} />
      <HomeNav home={`/${locale}`} start={c.nav.start} links={[{ href: "#how", label: c.nav.how }, { href: "#pricing", label: c.nav.pricing }]} />

      <main>
        <section className="hm-hero" data-tone="light">
          <LightField />
          <div className="hm-hero-in">
            <p className="hm-brand"><Mark />Populr</p>
            <h1>{c.h1} <span>{c.h1Tail}</span></h1>
            <p className="hm-sub">{c.sub}</p>
            {/* A plain form, not the English page's live check: that report is only in English. */}
            <form className="hm-form" action="/app" method="get">
              <input type="text" name="url" placeholder={c.placeholder} aria-label={c.placeholder}
                inputMode="url" autoComplete="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" required />
              <input type="hidden" name="lang" value={locale} />
              {/* Both labels, swapped by width. Slicing the long label at the short one's
                  length assumed the short label is its start — true in French, not in Hindi,
                  Marathi, German or Polish, where it produced garbled text. */}
              <button type="submit"><span className="hm-form-full">{c.cta}</span><span className="hm-form-short">{c.ctaShort}</span></button>
            </form>
            <p className="hm-note">{c.under}</p>
          </div>
        </section>

        <section id="how" className="hm-black hm-black-first" data-tone="black">
          <h2>{c.howTitle}</h2>
          <p className="hm-lede">{c.languagesLine}</p>
          <ol className="hm-acts hm-acts-plain">
            {c.steps.map((s, i) => (
              <li key={s.t} data-silk={SILKS[i]}><h3>{s.t}</h3><p>{s.d}</p></li>
            ))}
          </ol>
        </section>

        <section id="pricing" className="hm-sec hm-narrow">
          <h2>{c.pricingTitle}</h2>
          <div className="hm-price hm-price-line" data-silk="hero">
            <p>{c.pricing}</p>
            <a href="/app" className="hm-btn">{c.nav.start}</a>
          </div>
        </section>

        <section id="faq" className="hm-sec hm-narrow">
          <h2>{c.faqTitle}</h2>
          <div className="hm-faq">
            {c.faq.map((f) => (
              <details key={f.q}>
                <summary>{f.q}<Icon name="plus" size={16} /></summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <Foot>
        <nav aria-label={c.otherLanguages}>
          <a href="/" hrefLang="en" lang="en">English</a>
          {LANDING_LOCALES.filter((l) => l !== locale).map((l) => (
            <a key={l} href={`/${l}`} hrefLang={LANDING[l].hreflang} lang={LANDING[l].hreflang}>{LANDING[l].name}</a>
          ))}
        </nav>
      </Foot>
    </div>
  );
}
