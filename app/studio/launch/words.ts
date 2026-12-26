import type { AssetKind } from "@/lib/creative/taxonomy";
import type { ContentFormat } from "@/lib/content/compose";
import type { LaunchCampaign, LaunchPlan, TimelineItem } from "@/lib/launch/types";
import type { WorkAgent } from "@/lib/work/types";

// What the plan's items are called on screen, and what pressing the button on each one does.
//
// The plan speaks in "UGC Video", "Landing Hero" and "distribution". The people reading it run
// a business, so each item is named as the thing they would end up holding.

/** What the button does. "write" makes a checked draft here; the other two open the right page. */
export type Make =
  | { how: "write"; agent: Exclude<WorkAgent, "ugc" | "seo" | "geo"> }
  | { how: "video" }
  | { how: "compose"; format: ContentFormat };

type Words = { name: string; many?: string; make?: Make };

const WORDS: Partial<Record<AssetKind, Words>> = {
  blog: { name: "Article for your site", make: { how: "write", agent: "articles" } },
  linkedin_post: { name: "LinkedIn post", make: { how: "write", agent: "linkedin" } },
  x_thread: { name: "X post", make: { how: "write", agent: "x" } },
  reddit_post: { name: "Reddit reply", make: { how: "write", agent: "reddit" } },
  hero_video: { name: "Launch video", make: { how: "video" } },
  product_demo: { name: "Demo video", make: { how: "video" } },
  ugc_video: { name: "Phone video", many: "phone videos", make: { how: "video" } },
  motion_graphic: { name: "Short animation" },
  landing_hero: { name: "Top of your home page", make: { how: "compose", format: "landing_page" } },
  email: { name: "Email to your list", make: { how: "compose", format: "email" } },
  carousel: { name: "Instagram carousel", make: { how: "compose", format: "carousel" } },
  instagram_post: { name: "Instagram caption", make: { how: "compose", format: "post" } },
  press_release: { name: "Press release", make: { how: "compose", format: "announcement" } },
  advertisement: { name: "Advert" },
  // No button. A case study needs a customer who said yes, and nothing here can write one.
  case_study: { name: "A real customer's story" },
  sales_deck: { name: "Sales slides" },
};

export const makeOf = (kind: AssetKind): Make | undefined => WORDS[kind]?.make;

export function nameOf(item: Pick<TimelineItem, "kind" | "label" | "quantity">): string {
  const w = WORDS[item.kind];
  return item.quantity > 1 ? `${item.quantity} ${w?.many ?? `× ${w?.name ?? item.label}`}` : w?.name ?? item.label;
}

/** "Rao's Bakery — Community" is a campaign's title. On its owner's own page, "Community" is enough. */
export const roleOf = (c: Pick<LaunchCampaign, "title"> | undefined): string => c?.title.split(" — ").slice(1).join(" — ") || c?.title || "";

/** Things you make once, however many campaigns want them. The plan listed two launch videos. */
const ONCE: readonly AssetKind[] = ["hero_video", "product_demo", "landing_hero", "sales_deck"];

/** One line on the page. `keys` is every item in the plan it stands for, so a tick settles them all. */
export type Row = { key: string; keys: string[]; item: TimelineItem; use: string };

export function rowsOf(plan: LaunchPlan, week: number): Row[] {
  const rows: Row[] = [];
  for (const item of plan.weeks[week].items) {
    const role = roleOf(plan.campaigns.find((c) => c.id === item.campaignId)).toLowerCase();
    const same = ONCE.includes(item.kind) ? rows.find((r) => r.item.kind === item.kind) : undefined;
    if (same) { same.keys.push(item.assetKey); same.use += `, ${role}`; }
    else rows.push({ key: item.assetKey, keys: [item.assetKey], item, use: `For ${role}` });
  }
  return rows;
}

/** What the writer is asked for. It reads the site itself, so this only says what the piece is for. */
export const askFor = (item: TimelineItem, plan: LaunchPlan): string => {
  const c = plan.campaigns.find((x) => x.id === item.campaignId);
  return `${nameOf(item)} about one specific thing the business offers. It is for: ${roleOf(c).toLowerCase()}`.slice(0, 140);
};

const WEEK: Record<string, string> = {
  foundation: "Get the basics ready",
  distribution: "Start posting",
  amplification: "Reach more people",
  conversion: "Turn interest into customers",
};

export const weekTitle = (plan: LaunchPlan, i: number): string =>
  i > 0 && plan.weeks[i].phase === plan.weeks[i - 1].phase ? "Keep going" : WEEK[plan.weeks[i].phase] ?? plan.weeks[i].label;

/** Old links point at the thirteen sections this page used to have. Each still lands somewhere sensible. */
export type Tab = "plan" | "goals";
export const tabFor = (hash: string): Tab => (/^#?(goals|mission|team|automation)$/.test(hash) ? "goals" : "plan");
