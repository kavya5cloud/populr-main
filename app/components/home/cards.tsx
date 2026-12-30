import type { ReactNode } from "react";
import Icon from "@/app/components/Icon";
import "./cards.css";

// Small pictures of what Populr makes, each on its own colour of light.
//
// Every card is something the product does today. The businesses and figures in them are made
// up, which the wall's heading says; no card shows a result ("+240% traffic"), because there
// is no such number that would be true for the person reading.

export type Silk = "hero" | "moss" | "teal" | "indigo" | "clay" | "rose" | "ochre" | "plum" | "sky";

export function Card({ title, silk, children }: { title: string; silk: Silk; children: ReactNode }) {
  return (
    <div className="hm-card" data-silk={silk}>
      <span className="hm-card-t">{title}</span>
      <div className="hm-card-b" aria-hidden="true" data-nosnippet="">{children}</div>
    </div>
  );
}

const Rows = ({ rows }: { rows: [string, string, ("ok" | "no" | "wait")?][] }) => (
  <ul className="mk-rows">
    {rows.map(([a, b, tone]) => <li key={a}><span>{a}</span><em data-tone={tone}>{b}</em></li>)}
  </ul>
);
const Code = ({ lines }: { lines: string[] }) => <pre className="mk-code">{lines.join("\n")}</pre>;
const Bars = ({ v, hot }: { v: number[]; hot: number }) => (
  <div className="mk-bars">{v.map((h, i) => <i key={i} data-hot={i === hot || undefined} style={{ height: `${h}%` }} />)}</div>
);

export const CARDS = {
  title: (
    <Card title="Page titles" silk="teal">
      <p className="mk-was">Home</p>
      <p className="mk-now">Invoice reminders for freelancers</p>
      <Rows rows={[["Length", "Fits in Google", "ok"]]} />
    </Card>
  ),
  linkedin: (
    <Card title="LinkedIn post" silk="indigo">
      <p className="mk-text">One client paid us 97 days late. We had reminded them once. So we built this.</p>
      <div className="mk-btns"><b>Approve</b><span>Edit</span></div>
    </Card>
  ),
  llms: (
    <Card title="llms.txt" silk="plum">
      <Code lines={["# Latewren", "> Chases late invoices", "- /pricing: $12 a month", "- /docs: API and webhooks"]} />
    </Card>
  ),
  crawlers: (
    <Card title="AI crawler access" silk="sky">
      <Rows rows={[["OAI-SearchBot", "Let in", "ok"], ["Claude-SearchBot", "Let in", "ok"], ["PerplexityBot", "Kept out", "no"]]} />
    </Card>
  ),
  skipped: (
    <Card title="Turned down today" silk="rose">
      <p className="mk-now">Reply to 14 Reddit threads</p>
      <p className="mk-dim">11 of them have no one looking to buy.</p>
    </Card>
  ),
  competitor: (
    <Card title="Competitor watch" silk="clay">
      <p className="mk-dim">Posts a week</p>
      <Bars v={[30, 42, 38, 55, 48, 70, 92]} hot={6} />
    </Card>
  ),
  schema: (
    <Card title="Structured data" silk="moss">
      <Code lines={["\"@type\":", "  \"SoftwareApplication\",", "\"name\": \"Latewren\",", "\"price\": \"12.00\""]} />
    </Card>
  ),
  hindi: (
    <Card title="Caption in Hindi" silk="ochre">
      <p className="mk-text" lang="hi">क्लाइंट ने पैसे नहीं भेजे? पहला रिमाइंडर तीन दिन बाद तैयार है।</p>
      <div className="mk-btns"><b>Approve</b><span>Shorter</span></div>
    </Card>
  ),
  score: (
    <Card title="Site check" silk="teal">
      <p className="mk-big">65<small>/100</small></p>
      <div className="mk-meter"><i style={{ width: "65%" }} /></div>
      <p className="mk-dim">10 of 14 checks passed</p>
    </Card>
  ),
  versus: (
    <Card title="Two sites compared" silk="plum">
      <Rows rows={[["latewren.example", "65"], ["other.example", "80"]]} />
      <p className="mk-dim">Behind on two: llms.txt, link previews</p>
    </Card>
  ),
  badge: (
    <Card title="Score badge" silk="ochre">
      <p className="mk-dim">SEO &amp; AI ready</p>
      <p className="mk-big">80<small>/100</small></p>
      <p className="mk-dim">Checked again every week</p>
    </Card>
  ),
  plan: (
    <Card title="Content plan" silk="sky">
      <Rows rows={[["Mon", "Pricing page"], ["Wed", "LinkedIn post"], ["Fri", "Guide: late payers"]]} />
    </Card>
  ),
  preview: (
    <Card title="Link preview" silk="clay">
      <div className="mk-og" />
      <p className="mk-now">Get paid without chasing</p>
      <p className="mk-dim">latewren.example</p>
    </Card>
  ),
  search: (
    <Card title="Search Console" silk="indigo">
      <Rows rows={[["late invoice email", "4th"], ["invoice reminder", "11th"], ["overdue payment", "7th"]]} />
    </Card>
  ),
  robots: (
    <Card title="robots.txt" silk="moss">
      <Code lines={["User-agent: PerplexityBot", "Allow: /", "", "Sitemap: /sitemap.xml"]} />
    </Card>
  ),
  image: (
    <Card title="Post image" silk="rose">
      <div className="mk-img"><Icon name="palette" size={16} /></div>
      <div className="mk-btns"><b>Use this</b><span>Again</span></div>
    </Card>
  ),
  ledger: (
    <Card title="Was saying no right?" silk="plum">
      <Rows rows={[["Skip daily X posts", "Held up", "ok"], ["Skip podcast ads", "Not known yet", "wait"]]} />
    </Card>
  ),
  answers: (
    <Card title="Named by AI assistants" silk="ochre">
      <p className="mk-big">2<small> of 6 answers</small></p>
      <div className="mk-pips">{[1, 1, 0, 0, 0, 0].map((on, i) => <i key={i} data-on={on || undefined} />)}</div>
    </Card>
  ),
  launch: (
    <Card title="Launch plan" silk="teal">
      <div className="mk-gantt"><i style={{ width: "46%" }} /><i style={{ width: "38%", marginLeft: "30%" }} /><i style={{ width: "30%", marginLeft: "62%" }} /></div>
      <p className="mk-dim">Three weeks, eleven pieces</p>
    </Card>
  ),
  editor: (
    <Card title="From your code editor" silk="sky">
      <Code lines={["> fix this page's SEO", "✓ title", "✓ description", "✓ JSON-LD"]} />
    </Card>
  ),
} as const;

export type CardName = keyof typeof CARDS;
