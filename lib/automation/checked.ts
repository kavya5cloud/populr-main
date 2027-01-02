import { wordsCard, cardLine } from "@/lib/live/card";
import { writeOne, type WrittenApp } from "@/lib/live/pieces";
import { keepPicture, readPicture } from "@/lib/social/pictures";
import { logId } from "@/lib/log-id";
import { siteNameFrom } from "@/lib/tools/llms-txt";
import type { Asset, SocialPlatform } from "@/lib/social/types";
import { readSite } from "@/lib/work/site";
import type { ResolvedContent } from "./sources";
import type { QueueItem } from "./types";

// The daily post, written from the owner's own website and read back against it.
//
// The other writer (`composeWithAi`) has never seen the website, and nobody reads a post that
// goes out at nine in the morning before the customers do. So when there is a website, this is the
// only one that writes. If it can't, the slot is tried again later. It is never handed to the
// writer nobody checks.

/** Where a slot's platform has a form of its own in the writer. The rest are kept as they were. */
const FORM: Partial<Record<SocialPlatform, Exclude<WrittenApp, "blog">>> = { linkedin: "linkedin", x: "x", facebook_pages: "facebook", instagram_business: "instagram", threads: "threads" };
export const canWriteFor = (p: SocialPlatform) => p in FORM;

export type FromSite = {
  website: string; brand?: string; language?: string;
  /** The openings of what was posted lately, so today is about something else. */
  recent?: string[];
  signal?: AbortSignal;
};

/** Why a person has to read this one first, in the owner's words. Null when it can go out. */
export function whyHold(work: { confirm: string[]; unchecked?: boolean }): string | null {
  if (work.unchecked) return "Populr couldn't check this one against your website, so it's waiting for you.";
  if (work.confirm.length) return `Your website doesn't say this: “${work.confirm[0].slice(0, 160)}”. Is it true?`;
  return null;
}

export async function writeChecked(slot: QueueItem, o: FromSite): Promise<ResolvedContent | null> {
  const app = FORM[slot.platform];
  if (!app) return null;
  const site = await readSite(o.website), brand = o.brand || siteNameFrom(`<title>${site.pages[0].title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title>`, site.url);
  const made = await writeOne(site, app, { brand, lang: o.language, avoid: (o.recent ?? []).map((t) => t.split("\n")[0].slice(0, 120)).filter(Boolean), signal: o.signal, salt: slot.id });
  if (!made || o.signal?.aborted) return null;

  const assets: Asset[] = [], line = made.piece.card ? cardLine(made.piece.card) : null;
  if (line) {
    try {
      const image = readPicture(await wordsCard(line, { brand, domain: site.domain, look: null, square: app === "instagram" }));
      if (image) assets.push(await keepPicture(slot.tenant, image, `${line} ${brand}`.slice(0, 200)));
    } catch (e) {
      // Nobody has approved a picture here, so the post is still the post without one.
      console.warn(JSON.stringify({ event: "daily_picture_not_kept", workspace: logId(slot.tenant), error: String(e).slice(0, 120) }));
    }
  }
  return { text: made.work.text, assetIds: assets.map((a) => a.id), assets, origin: "ai_queue", provider: null, model: null, confidence: null, checked: true, hold: whyHold(made.work) };
}
