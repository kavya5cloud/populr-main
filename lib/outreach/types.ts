import { NO_THANKS, SAYS_NO, SECOND, THEIRS } from "@/lib/work/email";

// Cold email, from "who should I write to" to "they answered".
//
// Populr finds the businesses, reads their sites, writes each email and keeps track. They go out
// from the owner's own mailbox, and only when the owner says so: either each one opens there
// and they press send, or they connect the mailbox (lib/outreach/mailbox.ts), press once, and
// watch them go one at a time. A Gmail login is never used: Google's rules don't let an app
// send unsolicited business mail with it.
//
// Everything here is plain functions, used by the page and by the server.

/**
 * found     read their site and have an address; no email written yet
 * ready     written, waiting for the owner to send it
 * sent      the first email went; a second is due four days later
 * followed  the second one went. That's the last.
 * replied   they answered
 * no        they said no. Never written to or suggested again.
 * skipped   the owner passed, or they turned out to be something else
 * unfit     tried and can't be written to. Kept so it isn't tried every day.
 */
export const STAGES = ["found", "ready", "sent", "followed", "replied", "no", "skipped", "unfit"] as const;
export type Stage = (typeof STAGES)[number];

/** Where each stage may go. Nothing leaves "no". */
export const NEXT: Record<Stage, readonly Stage[]> = {
  found: ["skipped"],
  ready: ["sent", "skipped"],
  sent: ["ready", "followed", "replied", "no", "skipped"],
  followed: ["sent", "replied", "no"],
  replied: ["no"],
  no: [],
  skipped: ["ready"],
  unfit: [],
};

export const INBOXES = ["gmail", "outlook", "app"] as const;
export type Inbox = (typeof INBOXES)[number];
export const INBOX_LABEL: Record<Inbox, string> = { gmail: "Gmail", outlook: "Outlook", app: "your mail app" };

export const A_DAY = [3, 5, 10] as const;
/** However many buttons are pressed. More than this from one mailbox to strangers looks like spam, and is. */
export const MOST_A_DAY = 20;
/** First and second emails together, in a day, when Populr is the one sending. */
export const MOST_SENT_A_DAY = 30;
/** Between two emails from one mailbox. The page waits longer; this holds whoever is asking. */
export const GAP_MS = 15_000;
export const FOLLOW_UP_DAYS = 4;
const DAY = 86_400_000;

export type Plan = {
  /** "design studios" */
  kind: string;
  /** "Bengaluru India". Empty when it doesn't matter where they are. */
  place: string;
  /** What the email is about, as the board would title it. */
  about: string;
  site: string;
  brand: string;
  sender: string;
  /** Some countries want a postal address in every email like this. */
  address: string;
  inbox: Inbox;
  aDay: number;
  language: string;
  /** The email and the one after it, with the gaps still in: see lib/work/email.ts. */
  text: string;
  /** Lines the owner should check, because the site doesn't clearly say them. */
  confirm: string[];
  /** Which page of web results comes next. */
  page: number;
  /** The day the list was last filled, so opening the page twice doesn't fill it twice. */
  filledOn: string;
};

export type Person = {
  id: string;
  /** Their web address without www, or the email address when that's all there is. */
  host: string;
  stage: Stage;
  name: string;
  url: string;
  email: string;
  /** The one line that is only about them, and the words on their site it comes from. */
  line: string;
  quote: string;
  quoteUrl: string;
  /** The whole letter in the owner's own version, or as it was when it went. Empty means the plan's wording. */
  own: string;
  /** Why it was skipped or can't be written to. */
  why: string;
  /** The owner gave us this one, so whether it fits is their call. */
  pasted: boolean;
  /** The first email's own id, when Populr sent it, so the second lands under it. */
  mid: string;
  addedAt: number;
  writtenAt: number | null;
  sentAt: number | null;
  followedAt: number | null;
};

export type Letter = { subject: string; first: string; second: string };

const tidy = (s: string) => s.replace(/[^\S\n]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** The wording with this business's name and line in it, and ours at the bottom. */
export function fill(plan: Pick<Plan, "text" | "sender" | "address">, person: Pick<Person, "name" | "line">): string {
  const english = /\[first name\]/i.test(plan.text);
  const put = (part: string) => {
    let t = person.name
      ? part.replace(/\[first name\]/gi, () => `${person.name} team`)
      : part.replace(/^(?:hi|hello|hey|dear)\s+\[first name\]\s*,?/gim, "Hello,").replace(/\s*\[first name\]/gi, "");
    // Replaced through a function: a "$" in somebody's prices is not an instruction.
    t = t.split(THEIRS).join(person.line).replace(/\[your name\]/gi, () => plan.sender || "[Your name]");
    if (english && t.trim() && !SAYS_NO.test(t)) t = beforeSignature(t, NO_THANKS, plan.sender);
    return tidy(plan.address && t.trim() ? `${tidy(t)}\n${plan.address}` : t);
  };
  const [one, two = ""] = plan.text.split(SECOND);
  return two.trim() ? `${put(one)}\n\n${SECOND}\n\n${put(two)}` : put(one);
}

/** Every email has a way to say no in it, the second one included. */
function beforeSignature(text: string, line: string, sender: string): string {
  const parts = tidy(text).split("\n\n"), last = parts[parts.length - 1] ?? "";
  const signed = !!sender && last.startsWith(sender) || /^\[your name\]/i.test(last);
  return (signed ? [...parts.slice(0, -1), line, last] : [...parts, line]).join("\n\n");
}

/** The whole letter for one business: theirs if it was changed or already went, the plan's if not. */
export const letterText = (plan: Pick<Plan, "text" | "sender" | "address">, person: Pick<Person, "name" | "line" | "own">) => person.own || fill(plan, person);

export function letterOf(text: string): Letter {
  const [one, two = ""] = text.split(SECOND);
  return {
    subject: (one.match(/^\s*Subject:\s*(.+)$/im)?.[1] ?? "").trim(),
    first: tidy(one.replace(/^\s*Subject:.*$/im, "")),
    second: tidy(two),
  };
}

/** Gaps nobody has filled. An email with one in it isn't ready to go. */
export const gapsIn = (text: string) => [...new Set(text.match(/\[[^\]\n]{2,}\]/g) ?? [])];

/** Opens the email, written and addressed, wherever they send from. Pressing send is theirs. */
export function openIn(inbox: Inbox, to: string, subject: string, body: string): string {
  const e = encodeURIComponent, lines = body.replace(/\r?\n/g, "\r\n");
  if (inbox === "gmail") return `https://mail.google.com/mail/?view=cm&fs=1&to=${e(to)}&su=${e(subject)}&body=${e(lines)}`;
  if (inbox === "outlook") return `https://outlook.office.com/mail/deeplink/compose?to=${e(to)}&subject=${e(subject)}&body=${e(lines)}`;
  return `mailto:${e(to).replace(/%40/g, "@")}?subject=${e(subject)}&body=${e(lines)}`;
}

/** How a second email is headed when it follows the first in the same conversation. */
export const again = (subject: string) => (/^re:/i.test(subject) ? subject : `Re: ${subject}`);

export const dueAt = (p: Pick<Person, "sentAt">) => (p.sentAt ?? 0) + FOLLOW_UP_DAYS * DAY;
/** Time for the second email. Only ever one. */
export const isDue = (p: Pick<Person, "stage" | "sentAt">, now: number) => p.stage === "sent" && dueAt(p) <= now;

export const EMAIL = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/i;
const HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/i;

/** Mailboxes anyone can open, so the part after the @ says nothing about the business. */
export const FREE_MAIL = /^(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail|gmx|zoho|rediffmail|mail)\.(?:com|net|me|in|co\.in|co\.uk|de|fr)$/i;

export const hostOf = (raw: string): string => {
  try { return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; }
};

/** A pasted list: websites, email addresses, or both on a line, however they're separated. */
export function readList(raw: string, most = 20): { host: string; email: string }[] {
  const out = new Map<string, { host: string; email: string }>();
  for (const line of raw.slice(0, 20_000).split(/\n+/)) {
    let host = "", email = "";
    for (const word of line.split(/[\s,;<>|"'()]+/).map((w) => w.replace(/^mailto:/i, "").replace(/[.:]+$/, "")).filter(Boolean)) {
      if (EMAIL.test(word)) {
        if (email) keep(out, host, email);
        email = word.toLowerCase();
      } else {
        const h = hostOf(word);
        if (!HOST.test(h)) continue;
        if (host) { keep(out, host, email); email = ""; }
        host = h;
      }
    }
    keep(out, host, email);
  }
  return [...out.values()].slice(0, most);
}
function keep(out: Map<string, { host: string; email: string }>, site: string, email: string) {
  const domain = email.split("@")[1] ?? "";
  const host = site || (domain && !FREE_MAIL.test(domain) ? domain : email);
  if (host && !out.has(host)) out.set(host, { host, email });
}
