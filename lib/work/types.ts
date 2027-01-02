// What the agents found on a site, and what they propose to do about it.
//
// The board used to be written by a model that was never shown the site: it was given a
// one-line summary and asked for "opportunities". It told an Indian software company to build
// "a location page for West Coast tech firms" and a cake shop to post on Hacker News. Every
// job here now comes from one of two places: something measured on the site, or an idea tied
// to a line quoted from it, and the server checks that the line is really there.

export const WORK_AGENTS = ["seo", "geo", "ugc", "x", "linkedin", "outreach", "reddit", "articles", "hn", "instagram", "facebook"] as const;
export type WorkAgent = (typeof WORK_AGENTS)[number];

/** The agents on the board that write something from an idea. Two fix what was measured, and the two below are on the wall. */
export const WRITERS = ["ugc", "x", "linkedin", "outreach", "reddit", "articles", "hn"] as const satisfies readonly WorkAgent[];
export type Writer = (typeof WRITERS)[number] | "instagram" | "facebook";

export type Job = {
  id: string;
  agent: WorkAgent;
  /** What to do, in a few plain words. */
  title: string;
  /** Why this one. For a fix, what was measured. For an idea, one short reason. */
  why: string;
  /** The line on the site this came from, word for word, and the page it is on. */
  quote?: { text: string; url: string };
  /** For a fix: which check failed. The writer needs it to know what to produce. */
  check?: string;
  /** The words to look for people with: conversations for a reply, businesses for a cold email. */
  search?: string;
};

export type Skip = { agent: WorkAgent; why: string };

export type Board = {
  /** The address that was read, after any redirect. */
  url: string;
  domain: string;
  at: number;
  /** The pages that were actually opened. */
  pages: { url: string; title: string }[];
  /** 0 to 100, from the same checks as the free site check. Null when there was no page to check. */
  score: number | null;
  checks: { id: string; label: string; passed: boolean; detail: string }[];
  jobs: Job[];
  /** Channels left out on purpose, and why. */
  skipped: Skip[];
  /** Set when the ideas could not be written, so the screen can say so instead of filling in. */
  ideasMissing?: "busy" | "no_text";
};

export type Work = {
  /** What to read. For a fix, the instructions around it. */
  text: string;
  /** For a fix, the exact characters to paste, on their own so copying takes nothing else. */
  paste?: string;
  /** Things in the text the site doesn't back up. For the owner to confirm before posting. */
  confirm: string[];
  /** What was taken out because the site doesn't say it, and why. */
  cut?: { said: string; why: string }[];
  /** The check against the site couldn't be made. Different from finding nothing. */
  unchecked?: boolean;
  /** For a page title or description: how the link looks in Google now, and how it will. */
  google?: { title: string; description: string; was: { title: string; description: string } };
  /** Where to use it, when there is somewhere to go. */
  link?: { href: string; label: string };
  /** The other half of the job, when there is one: finding who to send it to. `search` is who. */
  find?: { href: string; label: string; search: string };
};

/** Stands where a website's address would, for a business that has none: its owner typed the words. */
export const FROM_OWNER = "about:your-business";
/** What the owner said just now, beside what their website says. True because they said so. */
export const JUST_SAID = "about:what-you-said";
