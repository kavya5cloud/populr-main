import HeroCheck from "./components/HeroCheck";
import HeroDemo from "./components/HeroDemo";
import Icon from "./components/Icon";
import LightField from "./components/home/LightField";
import Mark from "./components/home/Mark";
import Site, { Story } from "./components/home/Site";
import Stages from "./components/home/Stages";
import Wall from "./components/home/Wall";
import { STAGES } from "./components/home/windows";
import "./components/home/home.css";
// Counted from the real tables rather than typed in. An earlier version of this page said 31
// languages when there were 32: a number on a landing page is a claim, and a hardcoded one is
// a claim with an expiry date nobody sees pass.
import { LANGUAGE_CODES } from "@/lib/i18n/languages";
import { EMITTED_REFUSAL_REASONS } from "@/lib/refusals/types";
import { FREE_AI_ACTIONS, PRICE, TRIAL_DAYS, YEARLY_MONTHS_FREE } from "@/lib/billing/plans";
import { STUDY_PATH, studyStats } from "@/lib/research/ai-crawlers-india";

const INDIAN_LANGUAGES = LANGUAGE_CODES.filter((c) => c.endsWith("-IN")).length;
const WORDS = ["no", "one", "two", "three", "four", "five", "six"];
const REASONS = WORDS[EMITTED_REFUSAL_REASONS.length] ?? String(EMITTED_REFUSAL_REASONS.length);
const STUDIED = studyStats().total;

// Four, not five. Content strategy is not one of them yet, and listing a file that does not
// exist is the kind of small lie that costs a customer the first time they click it.
const DOCUMENTS = ["product-information.md", "competitor-analysis.md", "brand-voice.md", "marketing-strategy.md"];

// Two kinds of access, kept apart because running them together would overstate what Populr
// does. Reading is one-way. Publishing goes through an account the customer connects.
const READS = ["Your website", "Google Analytics 4", "Search Console", "Instagram", "LinkedIn", "X", "YouTube", "Google Business Profile"];
const PUBLISHES = ["LinkedIn", "Instagram", "Facebook Pages", "X", "Threads", "Pinterest"];

const FAQ = [
  { q: "Is the site check really free?", a: "Yes. No sign-up and no email. It runs 14 checks on your home page, robots.txt, llms.txt and sitemap, and says what it found on each one." },
  { q: "Does Populr publish anything without asking me?", a: "Posts wait for your approval unless you choose to let them go out on their own. Automatic SEO fixes are off until you turn them on, and each one is listed with an undo." },
  { q: "How do the SEO fixes reach my site?", a: "Through one line you paste into your site, with steps for WordPress, Shopify, Wix, Squarespace and Webflow. If you have a developer, Populr can work from their code editor instead." },
  { q: "What does it turn down?", a: "Work that won't pay off: a channel your buyers don't use, a thread where nobody is looking to buy, a claim there is no evidence for. Every refusal keeps its reason, so you can check later whether it was right." },
  { q: "Which languages does it write in?", a: `${LANGUAGE_CODES.length}, and ${INDIAN_LANGUAGES} of them are Indian. It writes in the language directly instead of translating from English.` },
  { q: "Do I need to know marketing?", a: "No. Paste your website's address. Populr tells you what to do, and why." },
  { q: "What happens when the trial ends?", a: `You move to the free plan: one site and ${FREE_AI_ACTIONS} AI actions a month. You never enter a card to start, so nothing is charged unless you subscribe.` },
];
const FAQ_LD = {
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
};

export default function Landing() {
  return (
    <Site>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_LD).replace(/</g, "\\u003c") }} />

      <main>
        <section className="hm-hero" data-tone="light">
          <LightField />
          <div className="hm-hero-in">
            <p className="hm-brand"><Mark />Populr</p>
            <h1>Your AI CMO fixes your SEO <br />and writes your posts</h1>
            <p className="hm-sub">And it tells you what it refused to do. <br />Paste your website to see what Google and ChatGPT can&apos;t read.</p>
            <HeroCheck note={`The check is free, no sign-up. Populr is free for ${TRIAL_DAYS} days, no card.`} />
          </div>
          <a href="#plan" className="hm-down" aria-label="Skip to how it works">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 7l6 5 6-5M6 13l6 5 6-5" /></svg>
          </a>
        </section>

        <Stages stages={STAGES} before="It" joins={[" your site,", " your day and"]} after=" your posts" />

        <section className="hm-sec hm-wallsec">
          <h2>All the small jobs that marketing is made of</h2>
          <p className="hm-lede">What Populr makes, shown for a bakery we made up.</p>
          <Wall />
        </section>

        {/* The product, working: a replay of a real run of the research and strategy agents. */}
        <section className="hm-sec">
          <h2>Ask about your market. Watch it check before it answers.</h2>
          <div className="hm-replay"><HeroDemo /></div>
        </section>

        <section id="integrations" className="hm-sec hm-connect">
          <h2>Works with the accounts you already have</h2>
          <p className="hm-lede">Nothing to migrate. Populr reads what exists and writes back through it.</p>
          <div className="hm-hub" aria-hidden="true">
            <div className="hm-bloom" />
            <div className="hm-disc"><Mark /></div>
          </div>
          <div className="hm-two">
            <div>
              <h3>Reads</h3>
              <p>Enough to know what your business is and where its customers come from.</p>
              <ul>{READS.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
            <div>
              <h3>Publishes through</h3>
              <p>Your own connected accounts. Populr never posts from a page of its own.</p>
              <ul>{PUBLISHES.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          </div>
        </section>

        <section id="how" className="hm-black" data-tone="black">
          <h2>You have the last word</h2>
          <p className="hm-lede">Most tools start by generating. Populr won&apos;t write a line until it can say who your buyers are.</p>
          <ol className="hm-acts">
            <li data-silk="teal">
              <h3>It reads first</h3>
              <p>One address. Populr reads your site, plus Analytics and Search Console if you connect them, and writes four documents you can open and correct.</p>
              <div className="hm-panel">
                <ul className="pn-docs">{DOCUMENTS.map((d) => <li key={d}><Icon name="doc" size={15} />{d}</li>)}</ul>
              </div>
            </li>
            <li data-silk="rose">
              <h3>It decides, and says no</h3>
              <p>It looks at everything it could do this week and turns most of it down, for one of {REASONS} reasons, always shown.</p>
              <div className="hm-panel">
                <p className="pn-big">34 <small>jobs considered</small><span className="wn-tag">Example</span></p>
                {/* The shape of a week, counted in decisions rather than results: there is no
                    performance number here that would be true for someone who hasn't used it. */}
                <div className="pn-dots" role="img" aria-label="Thirty-four jobs considered: three done, thirty-one turned down.">
                  {Array.from({ length: 34 }, (_, i) => <i key={i} data-on={i < 3 || undefined} />)}
                </div>
                <p className="pn-key"><span><i data-on />3 done</span><span><i />31 turned down</span></p>
              </div>
            </li>
            <li data-silk="ochre">
              <h3>You approve, it publishes</h3>
              <p>Drafts arrive in your voice, sized for where they are going. Disconnect an account and Populr stops reaching it at once.</p>
              <div className="hm-panel">
                <ul className="pn-queue">
                  <li><b>LinkedIn post</b><em data-tone="ok">Approved</em></li>
                  <li><b>Instagram caption</b><em>Waiting for you</em></li>
                  <li><b>Pricing page title</b><em>Waiting for you</em></li>
                  <li><b>Thread for X</b><em data-tone="no">Rejected</em></li>
                </ul>
              </div>
            </li>
          </ol>
        </section>

        <section id="pricing" className="hm-sec hm-pricing">
          <h2>One price. {TRIAL_DAYS} days free.</h2>
          <div className="hm-prices">
            <div className="hm-price" data-silk="hero">
              <h3>Populr</h3>
              <p className="hm-amt">${PRICE.monthly}<small> a month</small></p>
              <p>or ${PRICE.yearly} a year, which is {YEARLY_MONTHS_FREE} months free</p>
              <ul>{["Publishing to your accounts", "Automatic SEO fixes", "Images and video", "Cancel anytime"].map((t) => <li key={t}><Icon name="check" size={14} />{t}</li>)}</ul>
              <a href="/app" className="hm-btn">Try free for {TRIAL_DAYS} days</a>
            </div>
            <div className="hm-price">
              <h3>Free</h3>
              <p className="hm-amt">$0<small> for as long as you like</small></p>
              <p>Where you land when a trial ends</p>
              <ul>{["One site", `${FREE_AI_ACTIONS} AI actions a month`, "Site checks and free tools"].map((t) => <li key={t}><Icon name="check" size={14} />{t}</li>)}</ul>
              <a href="/tools" className="hm-btn hm-btn-quiet">See the free tools</a>
            </div>
          </div>
        </section>

        <section className="hm-sec hm-narrow">
          <h2>From our research</h2>
          <Story href={STUDY_PATH} silk="sky" meta="26 Oct 2026" title="Do India's top websites let AI assistants in?" sub={`We read the robots.txt of ${STUDIED} of them.`} />
        </section>

        <section id="faq" className="hm-sec hm-narrow">
          <h2>FAQs</h2>
          <div className="hm-faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>{f.q}<Icon name="plus" size={16} /></summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
    </Site>
  );
}
