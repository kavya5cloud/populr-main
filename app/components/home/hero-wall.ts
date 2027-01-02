import type { App } from "@/lib/live/types";

// What the eight agents made for Latewren, a startup we made up, in the order the wall shows them.
//
// The startup is invented and the work isn't: these are the agents' own words from lib/live/wall,
// run on its five-page site on 2 January 2027, and shortened. That includes the line the check
// crossed out. Don't improve them by hand. Run the agents again and paste what they say.

export type Made = {
  app: App;
  /** The line on the site it started from, word for word. */
  from: string;
  title?: string;
  text: string;
  /** Written first, then crossed out because the site doesn't say it. */
  cut?: string;
  code?: boolean;
};

export const MADE: Made[] = [
  { app: "linkedin", from: "emails the client when one is late", text: "The first email goes out three days after the due date. You approve that one, and Latewren sends the rest. If the client replies, it stops and hands the conversation back to you." },
  { app: "facebook", from: "One client paid us 97 days late", text: "One client paid us 97 days late, and we found out we had only reminded them once. We built Latewren to watch your invoices and email the client in your words when one is late." },
  { app: "google", from: "User-agent: PerplexityBot Disallow: /", title: "Let AI assistants read your site", text: "User-agent: PerplexityBot\nAllow: /", code: true },
  { app: "instagram", from: "$12 a month for up to 50 invoices.", text: "Latewren is $12 a month for up to 50 invoices. We never take a cut of what you collect. Try it on your three latest invoices first. That part is free." },
  { app: "email", from: "The first email goes out three days after the due date.", title: "Unpaid invoices hurting your cash flow", text: "Do you find yourself chasing clients after an invoice passes its due date? Latewren watches the invoices in your accounting software and emails the client when one is late." },
  { app: "x", from: "No client ever gets two emails in one day.", cut: "We never send more than one reminder per day.", text: "No client ever gets two emails in one day, so you stay polite while still nudging payments." },
  { app: "reddit", from: "Latewren watches the invoices in your accounting software", title: "How can I stop chasing late invoices?", text: "I work at Latewren, so take this with that in mind. Ask if the tool lets you approve the first email and then automates the rest." },
  { app: "blog", from: "No client ever gets two emails in one day.", title: "How does Latewren handle duplicate reminders", text: "The first email goes out three days after the due date, you approve that one, and Latewren sends the rest." },
];

const count = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** When each part of one window happens, in ms. They start one after the other, as the real ones do. */
export function beats(m: Made, i: number) {
  const start = 250 + i * 190, write = start + 1_500 + (i % 3) * 260, words = count(m.title ?? "") + count(m.cut ?? "") + count(m.text), pace = Math.min(120, 3_400 / words);
  return { start, write, pace, done: Math.round(write + words * pace + (m.cut ? 900 : 350)) };
}
