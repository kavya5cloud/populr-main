import { canonicalSource } from "./sources";
import { hostOf } from "./ai";

// What to do with a site typed on the home page, given the workspace already here.

export type Arrival =
  /** Nothing saved: read the site and build the dashboard. */
  | { kind: "start"; url: string }
  /** It's the site they already have: just open it. Reading it again would clear their chat. */
  | { kind: "open" }
  /** A different site. Theirs to decide, because saying yes clears what's here. */
  | { kind: "ask"; url: string };

const siteOf = (u: string) => hostOf(u).toLowerCase();

export function arrivalFor(incoming: string, savedUrl: string | null): Arrival {
  const { url } = canonicalSource("website", incoming);
  if (!savedUrl) return { kind: "start", url };
  return siteOf(url) === siteOf(savedUrl) ? { kind: "open" } : { kind: "ask", url };
}
