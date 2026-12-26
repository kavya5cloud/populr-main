import { SOCIAL_PLATFORMS, type SocialPlatform } from "@/lib/social/types";

// Launch Workspace command bar — deterministic natural-language → intent parsing.
//
// Deliberately not an LLM call: a command changes things, so reading one must be predictable,
// testable and instant. Anything it can't parse confidently is reported as `unknown` with the
// commands it does understand, rather than guessed at.
//
// The summaries are a promise: they sit beside a "Do it" button. Each says what
// app/api/launch/command does for that intent and no more, so change the two together.

export const COMMAND_INTENTS = [
  "launch_product", "create_campaign", "generate_assets",
  "schedule_all", "publish_now", "pause_all", "research_market", "unknown",
] as const;
export type CommandIntent = (typeof COMMAND_INTENTS)[number];

/** Understood, but nothing here can carry them out, so they are answered and never offered. */
export const CANNOT_DO: readonly CommandIntent[] = ["launch_product", "create_campaign", "unknown"];

export type ParsedCommand = {
  intent: CommandIntent;
  /** Human-readable restatement of what will happen — shown before anything runs. */
  summary: string;
  params: {
    timelineDays?: number;
    quantity?: number;
    platform?: SocialPlatform;
    subject?: string;
  };
};

export const COMMAND_EXAMPLES = [
  "Launch my product next week",
  "Create a campaign for the beta waitlist",
  "Generate 10 LinkedIn posts",
  "Schedule everything",
];

const START_ALL = "Mark every unfinished item in the launch plan as in progress. This doesn't schedule or post anything.";

const PLATFORM_WORDS: Record<string, SocialPlatform> = {
  linkedin: "linkedin", instagram: "instagram_business", ig: "instagram_business",
  facebook: "facebook_pages", fb: "facebook_pages", x: "x", twitter: "x",
  threads: "threads", pinterest: "pinterest",
};

export const PLATFORM_NAMES: Record<SocialPlatform, string> = {
  linkedin: "LinkedIn", instagram_business: "Instagram", facebook_pages: "Facebook",
  x: "X", threads: "Threads", pinterest: "Pinterest",
};

/** "next week" → 7, "in 3 weeks" → 21, "in 10 days" → 10, "tomorrow" → 1. */
function parseHorizon(s: string): number | undefined {
  if (/\btomorrow\b/.test(s)) return 1;
  if (/\bnext week\b/.test(s)) return 7;
  if (/\bnext month\b/.test(s)) return 30;
  const weeks = s.match(/\bin (\d{1,2}) weeks?\b/);
  if (weeks) return Number(weeks[1]) * 7;
  const days = s.match(/\bin (\d{1,3}) days?\b/);
  if (days) return Number(days[1]);
  return undefined;
}

function parsePlatform(s: string): SocialPlatform | undefined {
  for (const [word, platform] of Object.entries(PLATFORM_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(s)) return platform;
  }
  return undefined;
}

function parseQuantity(s: string): number | undefined {
  const m = s.match(/\b(\d{1,3})\b/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return n > 0 && n <= 100 ? n : undefined;
}

/**
 * Alternation binds looser than \b, so /\bpause|stop|hold\b/ anchors only the first and
 * last words: "stop" matched inside "nonstop", and "market" inside "marketing", which turned
 * "how is my marketing doing" — a question — into an offer to run a research pass. Harmless
 * while this only served a command bar someone typed into deliberately; not harmless now the
 * chat routes every sentence through it. Every alternation below is grouped.
 */
export function parseCommand(input: string): ParsedCommand {
  const s = input.toLowerCase().trim();
  const timelineDays = parseHorizon(s);
  const platform = parsePlatform(s);
  const quantity = parseQuantity(s);

  if (/\b(launch|ship|go live)\b/.test(s) && !/\bcampaign\b/.test(s)) {
    const days = timelineDays ?? 28;
    return {
      intent: "launch_product",
      summary: "Tell you how long the launch plan runs. I can't launch anything or change its length from here.",
      params: { timelineDays: days },
    };
  }

  if (/\bcreate\b.*\bcampaign\b|\bnew campaign\b|\badd a campaign\b/.test(s)) {
    const subject = input.replace(/.*campaign\s*(for|about|to)?\s*/i, "").trim() || undefined;
    return {
      intent: "create_campaign",
      summary: "I can't add a campaign to the launch plan from here.",
      params: { subject },
    };
  }

  if (/\b(generate|write|draft|make)\b/.test(s) && /\b(posts?|assets?|creatives?|content)\b/.test(s)) {
    const n = quantity ?? 5;
    return {
      intent: "generate_assets",
      summary: `Mark up to ${n} ${platform ? `${PLATFORM_NAMES[platform]} ` : ""}item${n === 1 ? "" : "s"} in the launch plan as in progress. This doesn't write them.`,
      params: { quantity: n, platform },
    };
  }

  if (/\bschedule\b/.test(s)) {
    return {
      intent: "schedule_all",
      summary: START_ALL,
      params: { platform },
    };
  }

  if (/\bpublish\b/.test(s)) {
    return { intent: "publish_now", summary: START_ALL, params: { platform } };
  }

  if (/\b(pause|stop|hold)\b/.test(s)) {
    return { intent: "pause_all", summary: "Mark every in-progress item in the launch plan as paused. Posts already scheduled still go out.", params: {} };
  }

  if (/\b(research|trends?|competitors?|market|opportunit\w*)\b/.test(s)) {
    return { intent: "research_market", summary: "Search this week's news and Reddit for what the launch plan is about.", params: { subject: input.trim() } };
  }

  return {
    intent: "unknown",
    summary: `I can't act on that yet. Try: ${COMMAND_EXAMPLES.join(" · ")}`,
    params: {},
  };
}

export function isSocialPlatform(v: unknown): v is SocialPlatform {
  return typeof v === "string" && (SOCIAL_PLATFORMS as readonly string[]).includes(v);
}
