import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, url } from "@/lib/seo";
import { FREE_AI_ACTIONS, PRICE, PRO_PLAN, TRIAL_DAYS, UGC_PLAN, VIDEO_PACK } from "@/lib/billing/plans";
import { yearlyOffered } from "@/lib/billing/config";
import { packOffered, proPlanOffered, ugcPlanOffered } from "@/lib/billing/ugc";

// Structured data for the public site.
//
// Every value here is checked against what the page actually says. Nothing is asserted that
// a visitor could not verify — in particular there is no aggregateRating and no review
// markup, because Populr has no published reviews to describe. Inventing them is the kind
// of structured data that gets a site a manual action, not a rich result.

const organization = {
  "@type": "Organization",
  "@id": url("/#organization"),
  name: SITE_NAME,
  url: SITE_URL,
  // Raster and square. Google's logo guidance asks for at least 112×112 in a format Google
  // Images indexes, and an SVG is the format most often rejected in practice. app/apple-icon
  // is already 180×180 and already served at this path by Next's file convention.
  logo: { "@type": "ImageObject", url: url("/apple-icon.png"), width: 180, height: 180 },
  description: SITE_DESCRIPTION,
  email: "team@trypopulr.in",
  // "Populr" is also another company's name (populr.me), and Search Console shows Google
  // ranking us third for our own name. Linking our own profiles here is how Google tells
  // the two apart: these accounts, this site and this name are one company. The handle
  // they all use is "trypopulr".
  alternateName: "trypopulr",
  sameAs: [
    "https://www.linkedin.com/company/trypopulr",
    "https://x.com/trypopulr",
  ],
};

const website = {
  "@type": "WebSite",
  "@id": url("/#website"),
  url: SITE_URL,
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  publisher: { "@id": url("/#organization") },
  inLanguage: "en",
};

/**
 * The product itself. Prices mirror the pricing section exactly, from the same constants: a
 * mismatch between markup and the visible page is a structured-data violation, not a rounding
 * error.
 */
const software = {
  "@type": "SoftwareApplication",
  "@id": url("/#software"),
  name: SITE_NAME,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: SITE_URL,
  description: SITE_DESCRIPTION,
  publisher: { "@id": url("/#organization") },
  offers: [
    {
      "@type": "Offer",
      name: "Monthly",
      price: String(PRICE.monthly),
      priceCurrency: PRICE.currency,
      url: url("/"),
      availability: "https://schema.org/InStock",
      description: `${TRIAL_DAYS} days free, then $${PRICE.monthly}/month. Cancel anytime.`,
    },
    ...(proPlanOffered() ? [{
      "@type": "Offer",
      name: "Pro",
      price: String(PRO_PLAN.monthly),
      priceCurrency: PRO_PLAN.currency,
      url: url("/"),
      availability: "https://schema.org/InStock",
      description: `Everything in Populr and ${PRO_PLAN.videos} AI UGC videos a month. Cancel anytime.`,
    }] : []),
    ...(yearlyOffered() ? [{
      "@type": "Offer",
      name: "Yearly",
      price: String(PRICE.yearly),
      priceCurrency: PRICE.currency,
      url: url("/"),
      availability: "https://schema.org/InStock",
      description: `${TRIAL_DAYS} days free, then $${PRICE.yearly}/year. Cancel anytime.`,
    }] : []),
    // Only while the pricing section shows it.
    ...(packOffered() ? [{
      "@type": "Offer",
      name: "Video pack",
      price: String(VIDEO_PACK.price),
      priceCurrency: VIDEO_PACK.currency,
      url: url("/"),
      availability: "https://schema.org/InStock",
      description: `${VIDEO_PACK.videos} AI UGC videos to use in ${VIDEO_PACK.days} days. Paid once, and it doesn't renew.`,
    }] : []),
    ...(ugcPlanOffered() ? [{
      "@type": "Offer",
      name: "UGC only",
      price: String(UGC_PLAN.monthly),
      priceCurrency: UGC_PLAN.currency,
      url: url("/"),
      availability: "https://schema.org/InStock",
      description: `${UGC_PLAN.videos} AI videos a month, scripts and creators. $${UGC_PLAN.monthly}/month. Cancel anytime.`,
    }] : []),
    {
      "@type": "Offer",
      name: "Free",
      price: "0",
      priceCurrency: PRICE.currency,
      url: url("/"),
      availability: "https://schema.org/InStock",
      description: `One site and ${FREE_AI_ACTIONS} AI actions a month, after the trial.`,
    },
  ],
};

const graph = { "@context": "https://schema.org", "@graph": [organization, website, software] };

export default function JsonLd() {
  return (
    <script
      type="application/ld+json"
      // Static, author-controlled object — no user input reaches this string.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  );
}
