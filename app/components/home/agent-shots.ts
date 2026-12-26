import type { Silk } from "./cards";
import type { WorkAgent } from "@/lib/work/types";

// What each agent did for Latewren, a startup with a five-page site we made up to try them on.
//
// The startup is invented; the work isn't. These are the agents' own words from lib/work and the
// video studio, run on that site on 25 December 2026 and shortened, including the lines the check
// took out or marked. The cold email's line about its reader is from 26 December: that reader is a
// design studio with one page, made up too. Don't improve them by hand: run the agents again and paste what they say.
// tests/agents-at-work.test.ts holds this to one shot per agent, each from a line on its page.

/** cut: taken out, the site doesn't say it. check: kept, and marked for the owner. open: who is speaking. */
export type Bit = { t: string; mark?: "cut" | "check" | "open" };

export type SitePage = {
  /** What the address bar shows after the domain. */
  at: string;
  /** Shown as a file, not as a page. */
  file?: boolean;
  heading?: string;
  lines: string[];
  /** The line the agent worked from: part of one of `lines`, word for word. */
  from: string;
};

export type Shot = {
  id: WorkAgent;
  tab: string;
  /** Finishes "The … agent". */
  does: string;
  silk: Silk;
  page: SitePage;
  /** The last one is the check, or the reason there was nothing to write. */
  steps: string[];
  title?: string;
  bits: Bit[];
  /** What the check says, beside the line it's about. */
  note?: string;
  buttons: string[];
};

const HOW = ["The first email goes out three days after the due date. You approve that one, and Latewren sends the rest.", "If the client replies, it stops and hands the conversation back to you.", "Every email comes from your own address, so nobody knows you use a tool."];

export const SHOTS: Shot[] = [
  {
    id: "seo", tab: "SEO", does: "rewrites what people see in Google.", silk: "teal",
    page: {
      at: "", file: true, from: "Welcome to Latewren, the simple software that helps agencies and freelancers get every invoice paid",
      lines: ["<html lang=\"en\">", "<title>Welcome to Latewren, the simple software that helps agencies and freelancers get every invoice paid</title>", "<meta name=\"description\" content=\"Latewren emails your clients when an invoice is late, in your words, and stops the moment they pay. For small agencies and freelancers.\">", "<meta property=\"og:title\" content=\"Latewren\">"],
    },
    steps: ["Read 5 pages", "Measured the title: 99 characters", "Wrote a shorter one", "Counted again: 52, so it fits"],
    bits: [{ t: "Invoice reminder software for freelancers | Latewren" }],
    buttons: ["Copy the fix"],
  },
  {
    id: "geo", tab: "AI search", does: "makes sure assistants can open your site.", silk: "sky",
    page: { at: "/robots.txt", file: true, from: "User-agent: PerplexityBot\nDisallow: /", lines: ["User-agent: *\nAllow: /", "", "User-agent: PerplexityBot\nDisallow: /"] },
    steps: ["Opened robots.txt", "Found Perplexity shut out", "Wrote the lines that let it in", "Ready for you to paste"],
    bits: [{ t: "User-agent: PerplexityBot" }, { t: "Allow: /" }],
    buttons: ["Copy the fix"],
  },
  {
    id: "ugc", tab: "Video", does: "writes what to film, shot by shot.", silk: "ochre",
    page: { at: "/how-it-works", heading: "From late to paid", from: "If the client replies, it stops and hands the conversation back to you.", lines: HOW },
    steps: ["Read 5 pages", "Picked a line from How it works", "Wrote the script", "Checked its numbers against your site"],
    bits: [{ t: "What happens if my client replies?" }, { t: "Latewren emails your client three days after the due date" }, { t: "When they reply, the automated thread stops instantly" }, { t: "The conversation is handed back to you" }],
    buttons: ["Approve", "Edit"],
  },
  {
    id: "x", tab: "X", does: "writes short posts, and takes out what it can't back up.", silk: "plum",
    page: { at: "/how-it-works", heading: "From late to paid", from: "The first email goes out three days after the due date.", lines: HOW },
    steps: ["Read 5 pages", "Picked a line from How it works", "Wrote the post", "Took out a line your site doesn't say"],
    bits: [
      { t: "First reminder goes out three days after the due date." },
      { t: "That gives clients a buffer before they feel chased.", mark: "cut" },
      { t: "And because Latewren stops once they pay, no one ever gets two emails in one day." },
    ],
    note: "Taken out. Your site doesn't say this.",
    buttons: ["Approve", "Edit"],
  },
  {
    id: "linkedin", tab: "LinkedIn", does: "writes as the founder, without making up a story.", silk: "indigo",
    page: { at: "/about", heading: "Why we built it", from: "We answer every support email ourselves.", lines: ["One client paid us 97 days late, and we found out we had only reminded them once.", "We're two people. We answer every support email ourselves."] },
    steps: ["Read 5 pages", "Picked a line from your about page", "Wrote the post", "Took out a reason you never gave"],
    bits: [
      { t: "We answer every support email ourselves." },
      { t: "We do this because we are two people and we want to keep control of the conversation.", mark: "cut" },
      { t: "We built Latewren after one client paid us 97 days late and we found out we had only reminded them once." },
    ],
    note: "Taken out. You never said that was why.",
    buttons: ["Approve", "Edit"],
  },
  {
    id: "outreach", tab: "Cold email", does: "writes to one business at a time, with a line from its own site.", silk: "teal",
    page: { at: "/pricing", heading: "One price", from: "We never take a cut of what you collect.", lines: ["$12 a month for up to 50 invoices. We never take a cut of what you collect.", "Try it on your three latest invoices first. That part is free."] },
    steps: ["Read 5 pages", "Picked a line from your pricing page", "Wrote the email", "Read the studio's own site"],
    title: "Losing cash on late invoices?",
    bits: [
      { t: "Your site says you have designed menus for forty cafes and two hotels since 2019." },
      { t: "Do you ever lose money because clients pay late? Latewren charges just $12 a month for up to 50 invoices and never takes a cut of what you collect." },
      { t: "If this isn't for you, tell me and I won't write again." },
    ],
    buttons: ["Open in Gmail", "Edit"],
  },
  {
    id: "reddit", tab: "Reddit", does: "answers a buyer's question, and says who is answering.", silk: "clay",
    page: { at: "/how-it-works", heading: "From late to paid", from: "Every email comes from your own address, so nobody knows you use a tool.", lines: [HOW[1], HOW[2]] },
    steps: ["Read 5 pages", "Picked a question buyers ask", "Wrote an answer", "Said who is answering"],
    title: "Can I use my own email address for invoice reminders?",
    bits: [
      { t: "I work at Latewren, so take this with that in mind.", mark: "open" },
      { t: "When you pick a tool to remind clients about late invoices, look for one that writes in your own words and stops the moment they pay." },
    ],
    note: "Every answer says who it's from.",
    buttons: ["Copy", "Find people asking this"],
  },
  {
    id: "articles", tab: "Articles", does: "answers what people ask before they buy.", silk: "moss",
    page: { at: "/pricing", heading: "One price", from: "$12 a month for up to 50 invoices.", lines: ["$12 a month for up to 50 invoices. We never take a cut of what you collect.", "Try it on your three latest invoices first. That part is free."] },
    steps: ["Read 5 pages", "Picked a question from your pricing page", "Wrote the page", "Left a gap where your site is silent"],
    title: "How much does Latewren cost for small agencies?",
    bits: [{ t: "Latewren costs $12 a month for up to 50 invoices. The company never takes a cut of what you collect." }, { t: "[add the overage rule or the next tier here]", mark: "check" }],
    note: "Your site doesn't say what happens after 50.",
    buttons: ["Approve", "Edit"],
  },
  {
    id: "hn", tab: "Hacker News", does: "leads with a real technical choice.", silk: "rose",
    page: { at: "/docs", heading: "API and webhooks", from: "We check your accounting software every ten minutes instead of waiting for its webhooks", lines: ["We check your accounting software every ten minutes instead of waiting for its webhooks, because those can arrive late or twice. It costs us more API calls, and nobody gets chased after they have paid."] },
    steps: ["Read 5 pages", "Picked a trade-off from your docs", "Wrote the post", "Took out a limit your site never mentions"],
    title: "Show HN: Latewren, simple software that helps agencies and freelancers get every invoice paid",
    bits: [
      { t: "We check your accounting software every ten minutes instead of waiting for its webhooks, because those can arrive late or twice." },
      { t: "We also do not yet handle custom email templates beyond your own words.", mark: "cut" },
    ],
    note: "Taken out. Your site doesn't say this.",
    buttons: ["Copy", "Open Hacker News"],
  },
];

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** When each part of a shot happens, in ms. Long pieces are written faster, so no agent drags. */
export function timing(s: Shot) {
  const n = s.bits.reduce((sum, b) => sum + words(b.t), 0) + words(s.title ?? "");
  const write = 2_000, pace = Math.min(110, 2_700 / n), check = Math.round(write + n * pace + 450), done = check + 1_300;
  return { read: 850, write, pace, check, done, total: done + 2_700 };
}
