// How Populr compares with Okara, for the page that says so and the line under our prices.
//
// Everything in the Okara column was read off okara.ai/pricing on the date below, and nothing
// is there that wasn't. When it changes, read the page again and change the date with it: a
// comparison that is out of date is a false claim about somebody else's product.

export const OKARA_PATH = "/compare/okara";

export const OKARA = {
  checked: "2026-12-24",
  source: "https://okara.ai/pricing",
  /** Dollars a month, paid monthly. */
  lite: 129,
  pro: 249,
} as const;

export type CompareRow = { what: string; populr: string; okara: string; /** Who a buyer would pick for this row alone. */ better: "populr" | "okara" | "even" };

const usd = (n: number) => `$${n}`;

/** `videos` is whether our own video plan can be bought today. `languages` is counted by the caller. */
export function okaraRows(ours: { price: number; trialDays: number; freeActions: number; languages: number; indian: number; videos: { count: number; price: number } | null }): CompareRow[] {
  return [
    { what: "Cheapest plan", populr: `${usd(ours.price)} a month`, okara: `${usd(OKARA.lite)} a month`, better: "populr" },
    { what: "Trying it", populr: `${ours.trialDays} days free, no card`, okara: "7 days for $1, then the plan's price unless you cancel", better: "populr" },
    { what: "If you never pay", populr: `A free plan: one site, ${ours.freeActions} AI actions a month`, okara: "No free plan on its pricing page", better: "populr" },
    { what: "LinkedIn posts", populr: "On every plan", okara: `From Pro, ${usd(OKARA.pro)} a month`, better: "populr" },
    { what: "Ideas for Reddit", populr: "On every plan. You post them yourself", okara: `From Pro, ${usd(OKARA.pro)} a month`, better: "populr" },
    ...(ours.videos ? [{ what: "AI UGC videos", populr: `${ours.videos.count} a month for ${usd(ours.videos.price)}`, okara: `At least 30 a month from Pro, ${usd(OKARA.pro)}`, better: "even" as const }] : []),
    { what: "Fixing your SEO", populr: "One line you paste into your site, or your code editor", okara: "Pull requests on GitHub", better: "even" },
    { what: "Languages it writes in", populr: `${ours.languages}, and ${ours.indian} of them Indian`, okara: "Not listed on its pricing page", better: "populr" },
    { what: "Publishing articles for you", populr: "It writes them. You publish them", okara: "To WordPress, Webflow, Framer, Wix, HubSpot and others, from Pro", better: "okara" },
    { what: "Google and Meta ads", populr: "No", okara: "Built and launched for you", better: "okara" },
    { what: "Influencer campaigns", populr: "Finds creators. You write to them", okara: "Finds them, writes to them and tracks it", better: "okara" },
    { what: "Agencies and big teams", populr: "One site per account", okara: "Client workspaces, single sign-on and audit logs", better: "okara" },
  ];
}
