import type { Metadata } from "next";
import Site, { Band, End, Faq } from "@/app/components/home/Site";
import { AI_ACTIONS, FREE_AI_ACTIONS, PRICE, TRIAL_DAYS, UGC_PLAN } from "@/lib/billing/plans";
import { ugcPlanOffered } from "@/lib/billing/ugc";
import { OKARA, OKARA_PATH, okaraRows } from "@/lib/compare";
import { LANGUAGE_CODES } from "@/lib/i18n/languages";
import { OG_DEFAULTS } from "@/lib/seo";
import "./compare.css";

// For someone who has seen Okara's price and typed "okara alternative".
//
// It says where Okara is better, in the same table and the same size. That is the honest thing,
// and also the useful one: somebody who needs ads run for them and buys this instead asks for
// their money back in a week.

const TITLE = `An Okara alternative from $${PRICE.monthly} a month`;
const DESCRIPTION = `Populr and Okara compared on price, trial, languages and what each one does for you, including what Okara does better. Checked against Okara's own pricing page.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: OKARA_PATH },
  openGraph: { ...OG_DEFAULTS, type: "website", url: OKARA_PATH, title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const checked = new Date(OKARA.checked).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const FAQ = [
  { q: "Is Populr connected with Okara?", a: "No. They are two separate products by two separate companies. Okara is its owner's name and trademark." },
  { q: "Why does Populr cost so much less?", a: `It does less. There's no ads team or influencer desk inside it, and each plan has a set number of AI actions: ${AI_ACTIONS.populr} a month for $${PRICE.monthly}.` },
  { q: "What counts as an AI action?", a: "One thing you ask for: a post, an article, an answer, or a day's ideas for your site." },
  { q: "Can I try it before I pay?", a: `Yes. ${TRIAL_DAYS} days, without a card, so nothing is charged when it ends. After that you keep a free plan with ${FREE_AI_ACTIONS} AI actions a month.` },
];

export default function CompareOkara() {
  const rows = okaraRows({
    price: PRICE.monthly, trialDays: TRIAL_DAYS, freeActions: FREE_AI_ACTIONS,
    languages: LANGUAGE_CODES.length, indian: LANGUAGE_CODES.filter((c) => c.endsWith("-IN")).length,
    videos: ugcPlanOffered() ? { count: UGC_PLAN.videos, price: UGC_PLAN.monthly } : null,
  });
  return (
    <Site>
      <main>
        <Band silk="moss" title={<>Populr or Okara?</>} lift
          sub={<>Both read your website and do your marketing. Populr is ${PRICE.monthly} a month and Okara starts at ${OKARA.lite}. Here&apos;s what each one gives you for it.</>}>
          <div className="hm-acts-row">
            <a href="/app" className="hm-btn">Try Populr free for {TRIAL_DAYS} days</a>
          </div>
        </Band>

        <div className="hm-wide">
          <div className="vs">
            <table>
              <caption>We make Populr, so check us: the Okara column is from <a href={OKARA.source} target="_blank" rel="noopener nofollow">its pricing page</a>, read on {checked}.</caption>
              <thead><tr><td /><th scope="col">Populr</th><th scope="col">Okara</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.what}>
                    <th scope="row">{r.what}</th>
                    <td data-label="Populr" data-better={r.better === "populr" || undefined}>{r.populr}</td>
                    <td data-label="Okara" data-better={r.better === "okara" || undefined}>{r.okara}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <section className="hm-part hm-wide">
          <h2>Which one is for you</h2>
          <div className="vs-pick">
            <div>
              <h3>Choose Populr</h3>
              <ul>
                <li>You run one business and ${OKARA.lite} a month is a lot to spend on finding out.</li>
                <li>You want posts, articles and SEO fixes, and you want to approve each one.</li>
                <li>Your customers read Hindi, Tamil, Marathi or another Indian language.</li>
                <li>Your site has no developer. One pasted line is enough.</li>
              </ul>
            </div>
            <div>
              <h3>Choose Okara</h3>
              <ul>
                <li>You want Google and Meta ads built and run for you.</li>
                <li>You want articles published to your site without touching them.</li>
                <li>You want influencers found, written to and tracked.</li>
                <li>You run marketing for many clients at once.</li>
              </ul>
            </div>
          </div>
        </section>

        <Faq items={FAQ} />
        <End silk="moss" title="See what it makes for your site" sub={`${TRIAL_DAYS} days free. No card.`}>
          <a href="/app" className="hm-btn">Start</a>
          <a href="/check" className="hm-btn hm-btn-line">Free SEO check</a>
        </End>
      </main>
    </Site>
  );
}
