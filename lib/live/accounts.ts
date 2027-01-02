import { openTo } from "@/lib/social/app-credentials";
import { liveAdapterPlatforms } from "@/lib/social/registry";
import { socialEngine } from "@/lib/social/shared";
import { PLATFORM, POSTING_APPS, type PostingApp } from "./types";

/** Accounts a post can really go to: the app is switched on here, and the account is connected. */
export async function canPost(tenant: string): Promise<{ id: string; platform: PostingApp; handle: string }[]> {
  const live = new Set<string>(liveAdapterPlatforms());
  const all = await socialEngine().listAccounts(tenant).catch(() => []);
  return POSTING_APPS.flatMap((app) => { const a = live.has(PLATFORM[app]) ? all.find((x) => x.platform === PLATFORM[app] && x.status === "connected") : undefined; return a ? [{ id: a.id, platform: app, handle: a.handle }] : []; });
}

/** The apps this person could connect today. */
export const openApps = (email?: string | null): PostingApp[] => POSTING_APPS.filter((a) => openTo(PLATFORM[a], email));
