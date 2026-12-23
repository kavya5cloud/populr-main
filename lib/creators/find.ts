// Where to look for someone to film, and what to say to them.

export type Look = { topic: string; city: string; language: string };
export type SearchLink = { where: string; label: string; why: string; url: string };

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Searches that find people who already film this kind of thing nearby.
 *
 * Small and local on purpose. Someone with 4,000 followers in the right neighbourhood answers
 * messages and brings people through the door; someone with 400,000 does neither.
 */
export function searchLinks({ topic, city, language }: Look): SearchLink[] {
  const t = tidy(topic), c = tidy(city), near = tidy(`${t} ${c}`);
  if (!t) return [];
  const yt = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  const g = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  const tag = near.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return [
    { where: "YouTube", label: near, why: "People who have already filmed this.", url: yt(near) },
    ...(c ? [{ where: "YouTube", label: `${c} vlog ${t}`, why: "Local vloggers who go to places like yours.", url: yt(`${c} vlog ${t}`) }] : []),
    ...(language && !/english/i.test(language) ? [{ where: "YouTube", label: `${near} ${language}`, why: `People who film in ${language}.`, url: yt(`${near} ${language}`) }] : []),
    { where: "Instagram", label: `#${tag}`, why: "Recent posts under this tag. Needs an Instagram login.", url: `https://www.instagram.com/explore/tags/${encodeURIComponent(tag)}/` },
    { where: "Google", label: `Instagram creators: ${near}`, why: "Instagram profiles that say they film this.", url: g(`site:instagram.com ${t} creator ${c}`.trim()) },
    { where: "Google", label: `UGC creator ${c || t}`, why: "People who already make videos for businesses.", url: g(`site:instagram.com "ugc creator" ${c || t}`) },
  ];
}

/** A first message. The parts only the business knows are left in brackets. */
export function firstMessage({ name, business, about, site, topic }: { name: string; business: string; about: string; site: string; topic: string }): string {
  const who = tidy(business) || "[your business]";
  return [
    `Hi ${tidy(name) || "[their name]"},`,
    ``,
    `I run ${who}${site ? ` (${site.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")})` : ""}. What we do: ${tidy(about) || "[one line on what you do]"}`,
    ``,
    `I'm looking for someone who films ${tidy(topic) || "[what you'd like filmed]"}, and I'd like to pay you for one 30-second vertical video, shot on your phone. I'd send a script, and you can change the words so it sounds like you.`,
    ``,
    `What you'd get: [the product or a visit] and [amount].`,
    `If you post it on your own page, please turn on the paid partnership label, because it is one.`,
    ``,
    `Would you be up for it? If so, what do you charge?`,
  ].join("\n");
}
