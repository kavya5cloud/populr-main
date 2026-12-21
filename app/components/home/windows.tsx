import Icon from "@/app/components/Icon";
import type { Stage } from "./Stages";

// The three screens inside the pinned window. Examples, and each says so: there is no honest
// way to show someone else's score or plan as if it were the reader's.

// A bakery whose site is in decent shape for Google but says little to AI assistants. All
// fourteen checks with their real points, so the score is the sum of what passes: the same
// arithmetic a real result uses.
const CHECKS: { label: string; points: number; found?: string }[] = [
  { label: "Structured data", points: 10, found: "Google has to guess what the business is" },
  { label: "Business identity", points: 5, found: "No name, address or hours stated" },
  { label: "llms.txt for AI assistants", points: 10, found: "No map of the site for AI" },
  { label: "AI crawlers allowed", points: 10, found: "robots.txt keeps out PerplexityBot" },
  { label: "Page title", points: 10 }, { label: "Meta description", points: 10 }, { label: "Main heading", points: 5 },
  { label: "Canonical address", points: 5 }, { label: "Mobile viewport", points: 5 }, { label: "HTTPS", points: 5 },
  { label: "Sitemap", points: 5 }, { label: "Open to search engines", points: 5 }, { label: "Link previews", points: 10 },
  { label: "Language declared", points: 5 },
];
const PASSED = CHECKS.filter((c) => !c.found);
const FAILED = CHECKS.filter((c) => c.found);
const SCORE = PASSED.reduce((n, c) => n + c.points, 0);

const PLAN: { verdict: "skip" | "do"; task: string; why: string }[] = [
  { verdict: "do", task: "Fix the pricing page", why: "61% leave within 9 seconds. A draft is attached." },
  { verdict: "skip", task: 'Write 4 articles for "best crm"', why: "Three incumbents own that search" },
  { verdict: "skip", task: "Daily LinkedIn posts", why: "Your buyers aren't reading LinkedIn this week" },
  { verdict: "skip", task: "Reply to 14 Reddit threads", why: "11 have no one looking to buy. 3 are queued instead." },
];

const Head = ({ title, sub }: { title: string; sub: string }) => (
  <div className="wn-head"><div><h3>{title}</h3><p>{sub}</p></div><span className="wn-tag">Example</span></div>
);
const Foot = ({ href, children }: { href: string; children: string }) => (
  <a className="wn-foot" href={href}><span>{children}</span><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6 11.5L12 5.5l6 6" /></svg></i></a>
);

export const STAGES: [Stage, Stage, Stage] = [
  {
    word: "checks", name: "Site check", around: ["title", "crawlers", "llms", "preview"],
    window: (
      <>
        <Head title="A neighbourhood bakery" sub="Home page, robots.txt, llms.txt and sitemap" />
        <div className="wn-tiles">
          <div><span>Score</span><b>{SCORE}</b><em>out of 100</em></div>
          <div><span>Passed</span><b>{PASSED.length}</b><em>of {CHECKS.length} checks</em></div>
          <div data-hot><span>To fix</span><b>{FAILED.length}</b><em>mostly for AI assistants</em></div>
        </div>
        <ul className="wn-list">
          {FAILED.map((c) => <li key={c.label}><i data-tone="no"><Icon name="close" size={10} /></i><b>{c.label}</b><span>{c.found}</span></li>)}
          <li><i data-tone="ok"><Icon name="check" size={10} /></i><b>Page title</b><span>Says what and where</span></li>
        </ul>
        <Foot href="/check">Check your own site, free</Foot>
      </>
    ),
  },
  {
    word: "plans", name: "Today's plan", around: ["skipped", "competitor", "ledger", "search"],
    window: (
      <>
        <Head title="One thing worth your morning" sub="From the site, Analytics and Search Console" />
        <ul className="wn-plan">
          {PLAN.map((r) => (
            <li key={r.task} data-do={r.verdict === "do" || undefined}>
              <span>{r.verdict === "do" ? "Do today" : "Skipped"}</span>
              <div><b>{r.task}</b><p>{r.why}</p></div>
            </li>
          ))}
        </ul>
        <Foot href="/app">See today&apos;s plan for your site</Foot>
      </>
    ),
  },
  {
    word: "writes", name: "Drafts", around: ["hindi", "linkedin", "image", "plan"],
    window: (
      <>
        <Head title="LinkedIn post" sub="In your voice, waiting for you" />
        <div className="wn-draft">
          <p>We stopped offering same-day cakes in March.</p>
          <p>It felt like turning away money. But same-day orders were a third of our complaints, and the bakers were starting the next morning&apos;s bread at midnight.</p>
          <p>Now every cake gets two days. Fewer orders on Saturdays, better cakes, and a team that goes home on time.</p>
        </div>
        <div className="wn-actions">
          <span className="wn-langs"><b>English</b><span lang="hi">हिन्दी</span><span lang="mr">मराठी</span><span lang="fr">Français</span></span>
          <span className="wn-approve"><Icon name="check" size={13} />Approve</span>
        </div>
        <Foot href="/app">Get your first draft</Foot>
      </>
    ),
  },
];
