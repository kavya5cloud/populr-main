// How Populr compares with others, for the page that says so and the line under our prices.
//
// The other column is one product, read off okara.ai/pricing on the date below, and nothing is
// there that wasn't. The site doesn't name it (the owner's choice, 24 Dec 2026), so the page has
// to say it is one tool and not all of them. When its prices change, read them again and change
// the date too: an old comparison is a false claim about somebody else's product.

export const COMPARE_PATH = "/compare";

export const OTHER = {
  checked: "2026-12-24",
  /** Dollars a month, paid monthly. */
  lite: 129,
  pro: 249,
} as const;

export type CompareRow = { what: string; populr: string; other: string; /** Who a buyer would pick for this row alone. */ better: "populr" | "other" | "even" };

const usd = (n: number) => `$${n}`;

/** `videos` is whether our own video plan can be bought today. `languages` is counted by the caller. */
export function compareRows(ours: { price: number; trialDays: number; freeActions: number; languages: number; indian: number; videos: { count: number; price: number } | null }): CompareRow[] {
  return [
    { what: "Cheapest plan", populr: `${usd(ours.price)} a month`, other: `${usd(OTHER.lite)} a month`, better: "populr" },
    { what: "Trying it", populr: `${ours.trialDays} days free, no card`, other: "7 days for $1, then the plan's price unless you cancel", better: "populr" },
    { what: "If you never pay", populr: `A free plan: one site, ${ours.freeActions} AI actions a month`, other: "No free plan on its pricing page", better: "populr" },
    { what: "LinkedIn posts", populr: "On every plan", other: `From Pro, ${usd(OTHER.pro)} a month`, better: "populr" },
    { what: "Ideas for Reddit", populr: "On every plan. You post them yourself", other: `From Pro, ${usd(OTHER.pro)} a month`, better: "populr" },
    ...(ours.videos ? [{ what: "AI UGC videos", populr: `${ours.videos.count} a month for ${usd(ours.videos.price)}`, other: `At least 30 a month from Pro, ${usd(OTHER.pro)}`, better: "even" as const }] : []),
    { what: "Fixing your SEO", populr: "One line you paste into your site, or your code editor", other: "Pull requests on GitHub", better: "even" },
    { what: "Languages it writes in", populr: `${ours.languages}, and ${ours.indian} of them Indian`, other: "Not listed on its pricing page", better: "populr" },
    { what: "Publishing articles for you", populr: "To WordPress, as drafts. You press Publish", other: "To WordPress, Webflow, Framer, Wix, HubSpot and others, from Pro", better: "other" },
    { what: "Google and Meta ads", populr: "No", other: "Built and launched for you", better: "other" },
    { what: "Influencer campaigns", populr: "Finds creators. You write to them", other: "Finds them, writes to them and tracks it", better: "other" },
    { what: "Agencies and big teams", populr: "One site per account", other: "Client workspaces, single sign-on and audit logs", better: "other" },
  ];
}
