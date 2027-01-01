import { generateText } from "@/lib/services/llm";
import { extractJson } from "@/lib/llm-json";
import { generateLlmsTxt } from "@/lib/tools/llms-txt";
import { ANSWER_CRAWLERS } from "@/lib/tools/robots";
import { slopIn } from "@/lib/ugc/slop";
import { withoutBackstage } from "./backstage";
import { faultsIn, toConfirm, unfancy } from "./check";
import { allText, forPrompt, type SiteRead } from "./site";
import type { Job, Work } from "./types";

// The exact thing to paste, for each thing the checks found wrong. Most need no model: the
// right tag is the right tag. The two that need writing are held to the same limits the check
// uses, so pasting the answer passes it.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const HEAD = "Paste this between <head> and </head> on your home page. If you use Shopify, Wix or WordPress, look for the SEO settings of the page instead.";
const FITS = { title: [15, 60], description: [70, 160] } as const;

async function writeMeta(site: SiteRead, kind: keyof typeof FITS, brand: string, signal?: AbortSignal): Promise<Work | null> {
  const home = site.pages[0], [min, max] = FITS[kind];
  const now = kind === "title" ? home.title : home.description;
  const prompt = [
    `A business's home page needs a better ${kind === "title" ? "page title" : "meta description"} for Google.`,
    forPrompt(site, 3_000), ``, now ? `It is now: "${now}"` : `It has none.`, ``,
    kind === "title"
      ? `Write 3 titles. Each is ${min} to ${max} characters, says what the business sells in the words a buyer types, and where if it serves one place, with "${brand}" at the end after " | ". No slogans.`
      : `Write 3 descriptions. Each is ${min} to ${max} characters: what they sell, one exact detail from the site, and what to do next. No slogans.`,
    `Use only what the site says. Never invent a number or a claim.`,
    `Return ONLY JSON: {"options":[string,string,string]}`,
  ].join("\n");
  const r = await generateText({ prompt, preferProvider: "groq", thinkBriefly: true, json: true, maxTokens: 900, temperature: 0.4, cacheSalt: `work:meta:${kind}`, signal }).catch(() => null);
  if (!r?.ok) return null;
  let options: string[] = [];
  try { options = (extractJson<{ options?: unknown[] }>(r.text).options ?? []).filter((o): o is string => typeof o === "string").map((o) => unfancy(o).replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim()); } catch { return null; }
  const told = `${allText(site)}\n${brand}`;
  const good = options.filter((o) => o.length >= min && o.length <= max && !slopIn(o) && withoutBackstage(o, { brief: "", told }) === o);
  const best = good.find((o) => !toConfirm(faultsIn(o, "x", { site: told, brand })).length) ?? good[0];
  if (!best) return null;
  return {
    text: [`That is ${best.length} characters${now ? `. Yours is ${now.length} now.` : "."}`, ``, HEAD].join("\n"),
    google: { title: home.title, description: home.description, [kind]: best, was: { title: home.title, description: home.description } },
    paste: kind === "title" ? `<title>${esc(best)}</title>` : `<meta name="description" content="${esc(best)}">`,
    confirm: toConfirm(faultsIn(best, "x", { site: told, brand })),
  };
}

/** Only what the site says about itself. What it doesn't say is left for the owner, not guessed. */
function businessData(site: SiteRead, brand: string): Work {
  const text = allText(site), home = site.pages[0];
  const phone = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,5}\)[\s-]?)?\d{3,5}[\s-]?\d{3,4}[\s-]?\d{0,4}/g)?.find((p) => { const n = p.replace(/\D/g, "").length; return n >= 10 && n <= 13; })?.trim();
  const email = text.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/)?.[0]?.replace(/\.$/, "");
  const data = { "@context": "https://schema.org", "@type": "Organization", name: brand, url: site.url, ...(home.description ? { description: home.description } : {}), ...(phone ? { telephone: phone } : {}), ...(email ? { email } : {}) };
  return {
    text: [`This tells Google and AI assistants who you are, in the form they read.`, ``, HEAD, ``, `If people visit you, change "Organization" to "LocalBusiness" and add your address and opening hours.`].join("\n"),
    paste: [`<script type="application/ld+json">`, JSON.stringify(data, null, 2), `</script>`].join("\n"),
    confirm: [phone, email].filter((x): x is string => Boolean(x)),
  };
}

export async function fixJob(site: SiteRead, job: Job, opts: { brand: string; signal?: AbortSignal }): Promise<Work | null> {
  const home = site.pages[0], origin = new URL(site.url).origin, done = (text: string[], paste?: string[]): Work => ({ text: text.join("\n"), confirm: [], ...(paste ? { paste: paste.join("\n") } : {}) });
  switch (job.check) {
    case "title": case "description": return writeMeta(site, job.check, opts.brand, opts.signal);
    case "jsonld": case "business": return businessData(site, opts.brand);
    case "llms": {
      const r = await generateLlmsTxt(site.url, { budgetMs: 12_000 }).catch(() => null);
      return r ? done([`Save this as a file called llms.txt so it opens at ${origin}/llms.txt. It was made from ${r.pages} of your own pages.`], [r.content.trim()]) : null;
    }
    case "og": return {
      ...done([`This is what WhatsApp, LinkedIn and X show when someone shares your link.`, ``, HEAD, ``, `Put a picture 1200 by 630 pixels at ${origin}/share.jpg, or change that line to one you already have.`], [`<meta property="og:title" content="${esc(home.title || opts.brand)}">`, `<meta property="og:description" content="${esc(home.description || home.title || opts.brand)}">`, `<meta property="og:url" content="${esc(site.url)}">`, `<meta property="og:image" content="${origin}/share.jpg">`, `<meta name="twitter:card" content="summary_large_image">`]),
      link: { href: "/tools", label: "Check how your link looks" },
    };
    case "canonical": return done([HEAD, ``, `Each other page needs the same line with its own address.`], [`<link rel="canonical" href="${esc(site.url)}">`]);
    case "viewport": return done([HEAD], [`<meta name="viewport" content="width=device-width, initial-scale=1">`]);
    case "lang": return done([`Add your language to the first tag of every page. For Hindi use "hi", for Tamil "ta", for Marathi "mr". For English:`], [`<html lang="en">`]);
    case "h1": return done([`Your home page should have one <h1>, saying what you sell. Make the others <h2>.`], [`<h1>${esc(home.title.split(/\s[|–—-]\s/)[0] || opts.brand)}</h1>`]);
    case "sitemap": return done([`Google uses this file to find every page. Save it so it opens at ${origin}/sitemap.xml. These are the pages we found; add the rest.`, ``, `Then add this line to ${origin}/robots.txt:`, `Sitemap: ${origin}/sitemap.xml`], [`<?xml version="1.0" encoding="UTF-8"?>`, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`, ...site.pages.map((p) => `  <url><loc>${esc(p.url)}</loc></url>`), `</urlset>`]);
    case "crawlable": return done([`Your robots.txt tells every search engine to stay out. Open ${origin}/robots.txt and remove the line "Disallow: /" under "User-agent: *". It should read:`], [`User-agent: *`, `Allow: /`]);
    case "ai-crawlers": return { ...done([`Add this to the end of ${origin}/robots.txt, and remove any "Disallow: /" or "Disallow: /*" under these names. They find the pages ChatGPT, Claude, Perplexity and DuckDuckGo use in answers.`, ``, `If you keep pages private with lines like "Disallow: /admin", copy those lines under "Allow: /" too. A crawler that is named follows only the lines under its own name.`, ``, `Crawlers that only collect text to train AI, like GPTBot, are not in this list. Blocking those is your choice.`], [...ANSWER_CRAWLERS.map((c) => `User-agent: ${c.agent}`), `Allow: /`]), link: { href: "/tools", label: "Test your robots.txt" } };
    case "https": return done([`Ask your web host to turn on a free SSL certificate, then send http:// visitors to https://. Most hosts have one switch for both.`]);
    default: return null;
  }
}
