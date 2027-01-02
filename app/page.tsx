import Icon from "./components/Icon";
import AgentReels from "./components/home/AgentReels";
import AgentsAtWork from "./components/home/AgentsAtWork";
import HeroWall from "./components/home/HeroWall";
import LightField from "./components/home/LightField";
import Site from "./components/home/Site";
import "./components/home/home.css";
// Counted from the real tables rather than typed in. An earlier version of this page said 31
// languages when there were 32: a number on a landing page is a claim, and a hardcoded one is
// a claim with an expiry date nobody sees pass.
import { LANGUAGE_CODES } from "@/lib/i18n/languages";
import { EMITTED_REFUSAL_REASONS } from "@/lib/refusals/types";
import { SHOW_CONTENT_ENGINE } from "@/lib/flags";
import { EXTENSION } from "@/lib/mcp/install";
import { ownKeyDiscountOffered } from "@/lib/billing/own-key";
import { AI_ACTIONS, FREE_AI_ACTIONS, money, OWN_KEY_OFF, PRICE, PRO_PLAN, TRIAL_DAYS, UGC_PLAN, VIDEO_PACK, withOwnKey, YEARLY_MONTHS_FREE } from "@/lib/billing/plans";
import { yearlyOffered } from "@/lib/billing/config";
import { packOffered, proPlanOffered, ugcPlanOffered } from "@/lib/billing/ugc";
import { COMPARE_PATH, OTHER } from "@/lib/compare";
import { isLive } from "@/lib/social/app-credentials";

const INDIAN_LANGUAGES = LANGUAGE_CODES.filter((c) => c.endsWith("-IN")).length;
const WORDS = ["no", "one", "two", "three", "four", "five", "six"];
const REASONS = WORDS[EMITTED_REFUSAL_REASONS.length] ?? String(EMITTED_REFUSAL_REASONS.length);

// Four, not five. Content strategy is not one of them yet, and listing a file that does not
// exist is the kind of small lie that costs a customer the first time they click it.
const DOCUMENTS = ["product-information.md", "competitor-analysis.md", "brand-voice.md", "marketing-strategy.md"];

// Two kinds of access, kept apart because running them together would overstate what Populr
// does. Reading is one-way. Publishing goes through an account the customer connects. Only what
// works today is listed: X joins by itself once its publishing keys are set.
const READS = ["Your website", "Google Search Console", "Google PageSpeed", "robots.txt and sitemap", "llms.txt"];
const PUBLISHES = ["LinkedIn", ...(isLive("x") ? ["X"] : [])];

const FAQ = [
  { q: "Is the site check really free?", a: "Yes. No sign-up and no email. It runs 14 checks on your home page, robots.txt, llms.txt and sitemap, and says what it found on each one." },
  { q: "Does Populr publish anything without asking me?", a: "Posts wait for your approval unless you choose to let them go out on their own. Automatic SEO fixes are off until you turn them on, and each one is listed with an undo." },
  { q: "How do the SEO fixes reach my site?", a: "Through one line you paste into your site, with steps for WordPress, Shopify, Wix, Squarespace and Webflow. If you have a developer, Populr can work from their code editor instead." },
  { q: "What does it turn down?", a: "Work that won't pay off: a channel your buyers don't use, a thread where nobody is looking to buy, a claim there is no evidence for. Every refusal keeps its reason, so you can check later whether it was right." },
  { q: "Which languages does it write in?", a: `${LANGUAGE_CODES.length}, and ${INDIAN_LANGUAGES} of them are Indian. It writes in the language directly instead of translating from English.` },
  { q: "Do I need an account to try it?", a: "No. Type your website and all eight agents do one round of work for you, free. An account saves what they wrote and lets them write every day." },
  { q: "What if I don't have a website?", a: "Describe your business in two or three sentences and the agents write from that. The one that fixes how you show up on Google waits until you have a site." },
  { q: "Do I need to know marketing?", a: "No. Type your website's address. The agents choose what to write, and show you the line on your site each piece came from." },
  { q: "What happens when the trial ends?", a: `You move to the free plan: one site and ${FREE_AI_ACTIONS} AI actions a month. You never enter a card to start, so nothing is charged unless you subscribe.` },
];
const FAQ_LD = {
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
};

const many = (n: number) => n.toLocaleString("en-US");

function Price({ name, price, per = "a month", note, has, href, go, silk, quiet }: {
  name: string; price: number; per?: string; note: string; has: string[]; href: string; go: string; silk?: "hero"; quiet?: boolean;
}) {
  return (
    <div className="hm-price" data-silk={silk}>
      <h3>{name}</h3>
      <p className="hm-amt">${price}<small> {per}</small></p>
      <p>{note}</p>
      <ul>{has.map((t) => <li key={t}><Icon name="check" size={14} />{t}</li>)}</ul>
      <a href={href} className={`hm-btn${quiet ? " hm-btn-quiet" : ""}`}>{go}</a>
    </div>
  );
}

/** A plain form, so it works before any script loads. /app/live reads ?url= and starts on arrival.
    type="text" because type="url" rejects "linear.app" for lacking a scheme. */
const START = (
  <form className="hm-form" action="/app/live" method="get">
    <input type="text" name="url" placeholder="yourcompany.com" aria-label="Your website"
      inputMode="url" autoComplete="url" autoCapitalize="off" autoCorrect="off" spellCheck={false}
      enterKeyHint="go" required />
    <button type="submit">Start<span className="hm-form-more"> the agents</span></button>
  </form>
);

export default function Landing() {
  // Whether each can be bought today. One that can't isn't shown at all: a price nobody can pay is
  // an advert for a disappointment, and payment companies refuse shops that sell what isn't ready.
  const ugcPlan = ugcPlanOffered(), yearly = yearlyOffered(), pro = proPlanOffered(), pack = packOffered();
  return (
    <Site>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_LD).replace(/</g, "\\u003c") }} />

      <main>
        <section className="hm-hero" data-tone="light" data-wall="">
          <LightField />
          <div className="hm-hero-in">
            <h1>Eight AI agents do your marketing while you watch</h1>
            <p className="hm-sub">Type your website. They read it, then write your posts, emails and articles in front of you.</p>
            {START}
            <p className="hm-note">Free to try, no sign-up. <span>No website? <a href="/app/live?describe">Describe your business</a></span></p>
          </div>
          <HeroWall />
        </section>

        <section id="team" className="hm-sec">
          <h2>Read what they wrote</h2>
          <p className="hm-lede">One website in, and this came out. The startup is made up. The work is the agents&apos; own, shortened.</p>
          <AgentsAtWork video={SHOW_CONTENT_ENGINE} />
        </section>

        <section id="how" className="hm-black" data-tone="black">
          <h2>You have the last word</h2>
          <p className="hm-lede">Nothing goes out until you say yes, unless you tell Populr it can post by itself.</p>
          <ol className="hm-acts">
            <li data-silk="teal">
              <h3>It reads first</h3>
              <p>One address. Populr reads your site, plus Search Console if you connect it, and writes four documents you can open and correct.</p>
              <div className="hm-panel">
                <ul className="pn-docs">{DOCUMENTS.map((d) => <li key={d}><Icon name="doc" size={15} />{d}</li>)}</ul>
              </div>
            </li>
            <li data-silk="rose">
              <h3>It decides, and says no</h3>
              <p>It looks at everything it could do this week and turns most of it down, for one of {REASONS} reasons, always shown.</p>
              <div className="hm-panel" data-nosnippet="">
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
          <h2>{ugcPlan || pro ? "Simple prices." : "One price."} {TRIAL_DAYS} days free.</h2>
          <div className="hm-prices" data-cards={2 + Number(ugcPlan) + Number(pro)}>
            <Price silk="hero" name="Populr" price={PRICE.monthly}
              note={yearly ? `or $${PRICE.yearly} a year, which is ${YEARLY_MONTHS_FREE} months free` : `After ${TRIAL_DAYS} free days, no card needed`}
              has={[`${many(AI_ACTIONS.populr)} AI actions a month`, "Posting to your LinkedIn", "Automatic SEO fixes", "Images and video scripts", "Cancel anytime"]}
              href="/app" go={`Try free for ${TRIAL_DAYS} days`} />
            {pro && (
              <Price name="Pro" price={PRO_PLAN.monthly} note="Everything in Populr, and the videos"
                has={[`${many(AI_ACTIONS.pro)} AI actions a month`, `${PRO_PLAN.videos} AI UGC videos a month`, "Finding creators near you", "Cancel anytime"]}
                href="/api/billing/checkout?plan=pro" go="Get Pro" quiet />
            )}
            {ugcPlan && (
              <Price name="UGC only" price={UGC_PLAN.monthly} note="Just the videos, without the rest"
                has={[`${UGC_PLAN.videos} AI UGC videos a month`, "Scripts for people to film", "Finding creators near you", "Cancel anytime"]}
                href="/api/billing/checkout?plan=ugc" go="Get the UGC plan" quiet />
            )}
            <Price name="Free" price={0} per="for as long as you like" note="Where you land when a trial ends"
              has={["One site", `${FREE_AI_ACTIONS} AI actions a month`, "Site checks and free tools"]}
              href="/tools" go="See the free tools" quiet />
          </div>
          {pack && (
            <div className="hm-pack">
              <h3>Video pack</h3>
              <p>{VIDEO_PACK.videos} AI UGC videos and {AI_ACTIONS.pack} AI actions, to use in two weeks. Pay once. It doesn&apos;t renew.</p>
              <p className="hm-amt">${VIDEO_PACK.price}<small> once</small></p>
              <a href="/api/billing/checkout?plan=pack" className="hm-btn hm-btn-quiet">Get the pack</a>
            </div>
          )}
          <p className="hm-small hm-actions-are">An AI action is one thing you ask for: a post, an article, an answer, or a day&apos;s ideas.</p>
          {ownKeyDiscountOffered() && (
            <p className="hm-small">Have your own OpenAI or Claude key? Connect it and pay {OWN_KEY_OFF}% less: ${money(withOwnKey(PRICE.monthly))} a month for Populr{pro ? ` and $${money(withOwnKey(PRO_PLAN.monthly))} for Pro` : ""}.</p>
          )}
          <p className="hm-small">Others can start at ${OTHER.lite} a month. <a href={COMPARE_PATH}>See how we compare</a></p>
        </section>

        {SHOW_CONTENT_ENGINE && (
          <section id="agents" className="hm-sec">
            <div className="hm-agents" data-tone="black">
              <div>
                <h2>Built an AI agent? Market your agent.</h2>
                <p>Record it doing one job. Populr writes the post, puts the captions on and gives you the video.</p>
                <a href="/studio/ugc?for=agent" className="hm-btn">Make a video of your agent</a>
                <p className="hm-small">Shown for an inbox agent we made up.</p>
              </div>
              <AgentReels />
            </div>
          </section>
        )}

        <section id="extension" className="hm-sec">
          <div className="hm-ext">
            <div>
              <h2>Fix your SEO inside your code editor</h2>
              <p>Populr SEO reads your whole site the way Google and AI assistants do, shows the file behind each problem, and has your editor&apos;s own AI fix it. Free, no account.</p>
              <p className="hm-count"><b>{EXTENSION.downloads.toLocaleString("en-US")}+</b> downloads</p>
              <div className="hm-gets">
                <a href={EXTENSION.vscode} target="_blank" rel="noopener" className="hm-btn">Download for VS Code</a>
                <a href={EXTENSION.cursor} target="_blank" rel="noopener" className="hm-btn hm-btn-quiet">Download for Cursor</a>
              </div>
            </div>
            <div className="hm-editor" role="img" aria-label="Example: the editor's agent replaces a page title of Home with one that says what the startup sells and who it is for.">
              <div aria-hidden="true">
                <p className="ed-tab"><span>layout.tsx</span></p>
                <pre><i>12</i>{"export const metadata = {\n"}<del><i>13</i>{'  title: "Home",\n'}</del><ins><i>13</i>{"  title: \"Invoice reminders for\n"}<i />{"    freelancers | Latewren\",\n"}</ins><ins><i>14</i>{"  description: \"Emails your client\n"}<i />{"    when an invoice is late.\",\n"}</ins><i>15</i>{"};"}</pre>
                <div className="ed-chat">
                  <p>Set up Populr SEO for this project</p>
                  <p>2 approved fixes written to <code>layout.tsx</code>. Review the change before you deploy.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="integrations" className="hm-sec">
          <h2>Works with the accounts you already have</h2>
          <div className="hm-two">
            <div>
              <h3>Reads</h3>
              <ul>{READS.map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
            <div>
              <h3>Publishes through</h3>
              <ul>{PUBLISHES.map((s) => <li key={s}>{s}</li>)}</ul>
              <p>Everywhere else, it writes the post and you put it up.</p>
            </div>
          </div>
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

        <section className="hm-end hm-start" data-silk="hero">
          <h2>See what they write for you</h2>
          {START}
          <p className="hm-note">Only want an SEO score? <a href="/check">Run the free check</a></p>
        </section>
      </main>
    </Site>
  );
}
