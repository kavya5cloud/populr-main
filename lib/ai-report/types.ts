// The paid "Does AI recommend you?" report.
//
// lib/geo is the small check on the dashboard: four questions, one AI, one business. This is
// the one a company pays for: about fifty questions, several AIs, the company beside its
// rivals, and the pages those AIs found. A person writes the brief and reads the result before
// anyone is sent it.

/** A company or product to look for in the answers. */
export type Brand = {
  name: string;
  /** Other ways it is written: "Quickbooks Online", "QBO". */
  also?: string[];
  /** Its own site, so its own pages aren't mistaken for somewhere to be listed. */
  site?: string;
  /** For names that are ordinary words. "Wave" the product, never "a wave of reminders". */
  exactCase?: boolean;
};

export type Brief = {
  you: Brand;
  /** What it does, in a buyer's words. Shown on the front page. */
  does: string;
  rivals: Brand[];
  /** Two letters, "US" or "IN". AIs that search the web are told where the buyer is. */
  country?: string;
  /** Set when the company is made up, and printed on the front page. */
  sample?: string;
  /** perGroup asks only the first few of each group, for an AI that is slow or dear. */
  ask: { engine: string; perGroup?: number }[];
  groups: { name: string; questions: string[] }[];
};

export type Page = { url: string; title: string };

export type Answer = {
  question: string;
  group: string;
  engine: string;
  /** The exact model that answered, as the company names it. */
  model: string;
  text: string;
  /** Pages that came up when it searched. Empty for an AI answering from memory. */
  pages: Page[];
  at: string;
};

/** What a page the AI found says, read by us afterwards. */
export type PageRead = {
  url: string;
  title: string;
  /** null when it couldn't be read: refused, gone, or empty without a browser. */
  names: string[] | null;
};
