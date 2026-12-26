import { FORMAT_META, type UgcBrief, type UgcVersion } from "./types";

// Figures a script says out loud that the business never gave us.
//
// The model is told not to invent numbers, and mostly doesn't. "Mostly" is not good enough for
// a line somebody will film and publish, so every price, percentage, time and count is looked
// up in the site's own text and the brief. What isn't there is shown to the owner to confirm:
// it may well be true, it's just not something we were told.

// ₹1,200 · $15 · 40% · 4am · 10x · 2,000+ · 1998. A bare number under ten ("3 reasons") is
// a way of talking, not a claim.
const FIGURE = /(?:[₹$€£]\s?\d[\d,.]*\s?(?:k|lakh|crore|m)?\b)|(?:\d[\d,.]*\s?(?:%|percent\b|x\b|am\b|pm\b|k\b|lakh\b|crore\b|\+))|(?:\b\d[\d,.]*\b)/giu;

const digitsOf = (s: string) => s.replace(/[^\d.]/g, "").replace(/\.+$/, "").replace(/\.0+$/, "");
// Devanagari, Bengali, Tamil and the rest write their own digits; compare them as 0-9.
const latinDigits = (s: string) => s.replace(/\p{Nd}/gu, (d) => {
  const cp = d.codePointAt(0)!;
  let zero = cp;
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && cp - zero < 9) zero--;
  return String(cp - zero);
});

export function figuresIn(text: string): string[] {
  return (latinDigits(text).match(FIGURE) ?? [])
    .map((f) => f.trim().replace(/[.,]+$/, ""))
    .filter((f) => !/^\d$/.test(f));
}

// "Under 4 hours", "ten minutes": a promise about time, whatever size the number is. Matched
// with its unit, because the 4 in "4 flavours" doesn't back up "4 hours".
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "fifteen", "twenty", "thirty", "forty", "sixty", "ninety"];
const WORD_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 30, 40, 60, 90];
// Not after a currency sign: "$12 month-to-month" is a price, and no length of time.
const TIME = new RegExp(`(?<![$€£₹][\\d.,]*)\\b(\\d+|${NUMBER_WORDS.slice(1).join("|")})[\\s-]?(sec|second|min|minute|hr|hour|day|week|month|year)s?\\b`, "gi");
const UNIT: Record<string, string> = { sec: "second", min: "minute", hr: "hour" };

function timesIn(text: string): { said: string; key: string }[] {
  return [...latinDigits(text).matchAll(TIME)].map((m) => {
    const word = NUMBER_WORDS.indexOf(m[1].toLowerCase());
    const unit = m[2].toLowerCase();
    return { said: m[0], key: `${word > 0 ? WORD_VALUES[word] : Number(m[1])} ${UNIT[unit] ?? unit}` };
  });
}

// "Under 1 KB" has a single digit in it and is still a measurement. The site said 2.5 KB.
const SIZE = /(?<![\d.,])(\d)[\s-]?(kb|mb|gb|tb|ms|km|kg|px)\b/gi;
const sizesIn = (text: string) => [...latinDigits(text).matchAll(SIZE)].map((m) => ({ said: m[0], key: `${m[1]} ${m[2].toLowerCase()}` }));

/** Figures, sizes and lengths of time in one text that another text never mentions. */
export function figuresNotIn(said: string, told: string): string[] {
  const known = new Set(
    (latinDigits(told).match(/\d[\d,.]*/g) ?? []).map(digitsOf),
  );
  const knownTimes = new Set(timesIn(told).map((t) => t.key));
  const times = timesIn(said).filter((t) => !knownTimes.has(t.key)).map((t) => t.said);
  const figures = figuresIn(said).filter((f) => !known.has(digitsOf(f)) && !times.some((t) => t.startsWith(f)));
  const knownSizes = new Set(sizesIn(told).map((t) => t.key));
  return [...new Set([...figures, ...times, ...sizesIn(said).filter((t) => !knownSizes.has(t.key)).map((t) => t.said)])];
}

/** Figures in this version that appear in none of the sources. */
export function unsupportedFigures(version: Pick<UgcVersion, "hook" | "scenes" | "caption" | "cta">, brief: UgcBrief, siteText: string): string[] {
  return figuresNotIn(
    [version.hook.text, ...version.scenes.map((s) => s.line), version.caption, version.cta.text].join("\n"),
    [siteText, brief.product, brief.audience, brief.outcome, brief.objection ?? ""].join("\n"),
  );
}

// Experiences a script gives to somebody we have never met.
//
// Asked for a testimonial, the model writes one: a bakery that doesn't exist, whose orders
// "jumped by next week". It does this however firmly it's told not to, because that is what a
// testimonial looks like. Filmed and posted, it's a fake review. So anything outside the
// square brackets that says what the speaker did, felt or gained is found and handed back to
// them as a gap to fill with something true.
//
// English only. For other languages the instruction in the prompt is all there is, and the
// screen says to check every line.

const DID = "received|tried|used|started|switched|stopped|bought|ordered|found|noticed|saw|got|went|updated|fixed|lost|spent|saved|gained|doubled|grew|learned|learnt|realised|realized|wasted|struggled|thought|felt|loved|hated|fell|changed|discovered|signed|asked|posted|checked|pasted|let|had|was|wasn['’]t|didn['’]t|couldn['’]t|been|came|made|needed|wanted|paid|booked|visited|tasted|opened|gave|told|took|ran|kept|hired|knew";
const GAIN = "jumped|doubled|tripled|grew|rose|soared|increased|climbed|exploded|went up|shot up|picked up|took off|came back|dropped|fell";
const THINGS = "orders?|sales|traffic|revenue|bookings?|followers|customers|leads|reviews|visits|footfall|skin|hair|weight|sleep";
const EXPERIENCE = [
  // I tried, I'd been posting, we finally saw, when I pasted
  new RegExp(`\\b(?:I|we)(?:['’](?:d|ve)| had| have)?(?:\\s+(?:just|already|finally|actually|never|always|only|also|really|even))*\\s+(?:${DID})\\b`, "i"),
  /\bI\s+used\s+to\b/i,
  // I keep ordering, I love, my go-to, at my doorstep, our family night
  /\bI\s+(?:keep|love|know|swear|recommend|always|never|trust|order|use|go|get)\b/i,
  /\bmy\s+(?:go-to|favou?rite|new|whole)\b/i,
  /\b(?:my|our)\s+(?:[\w'’-]+\s+)?(?:flat|apartment|house|home|door|doorstep|kids?|family|husband|wife|mum|mom|mother|friends?|skin|hair)\b/i,
  // my orders jumped; orders doubled
  new RegExp(`\\b(?:${THINGS})\\s+(?:\\w+\\s+){0,2}(?:${GAIN})\\b`, "i"),
  // it told me, Populr gave us
  /\b(?:told|showed|gave|helped|saved|got|made|sent|taught)\s+(?:me|us|my|our)\b/i,
  /\bchanged\s+(?:my|our)\b/i,
  // Mumbai families love it: nobody asked them
  /\b(?:families|customers|people|everyone|everybody|locals|kids|parents|owners|clients|fans)\s+(?:\w+\s+)?(?:love|loves|adore|swear\s+by|swears\s+by|trust|trusts|rave|raves|can['’]t\s+get\s+enough)\b/i,
  // my bakery was getting customers
  /\b(?:my|our)\s+(?:[\w'’-]+\s+){0,3}(?:was|were|had|got|went|stopped|started)\b/i,
];
// Told as something that happened, without an "I": the kids went straight to the plate. From an
// owner it's a description of the shop; from a customer it's a memory they don't have.
const HAPPENED = [
  /\b(?:was|were)\s+(?:still|so|really|super|such|just|absolutely|warm|hot|fresh|perfect|delicious|amazing|incredible|great|worth)\b/i,
  /\bmeant\b/i,
  /\b(?:arrived|turned up|showed up|melted|tasted|smelled|smelt)\b/i,
  /\bthe\s+(?:kids?|family|children)\s+(?:went|loved|ate|finished|devoured|asked|couldn['’]t|were|got)\b/i,
];
/** "I run a bakery": who the speaker is. True only for the owner, of the business itself. */
const IS_SOMEONE = /\bI(?:\s+(?:run|own|manage|work\s+(?:at|for|in))|['’]m\s+(?:a|an|the)|\s+am\s+(?:a|an|the))\b/i;

export function inventsExperience(text: string, brief: Pick<UgcBrief, "product" | "creatorStyle"> & { format?: UgcBrief["format"] }): boolean {
  // Words on a screen are the business's own, whoever was picked to film.
  const owner = brief.creatorStyle === "founder" || (brief.format !== undefined && FORMAT_META[brief.format].group !== "camera");
  // "We started in 2004" is the owner's to say: it's about the business, and they know if it's true.
  const said = text.replace(/\[[^\]]*\]/g, " ").replace(owner ? /\bwe(?:['’](?:d|ve))?\b/gi : /(?!)/g, "they");
  if (EXPERIENCE.some((r) => r.test(said)) || (!owner && HAPPENED.some((r) => r.test(said)))) return true;
  const theirOwn = owner && said.toLowerCase().includes(brief.product.trim().toLowerCase());
  return IS_SOMEONE.test(said) && !theirOwn;
}

const GAPS = {
  open: { owner: "Say your name and what you make", other: "Say who you are and how you came across it" },
  owner: ["Say how you make it, in your own words", "Say what people ask you most", "Say why you do it this way"],
  other: ["Say what you noticed first", "Say what it was like, good or bad", "Say what's different for you now", "Say whether you'd go back, and why"],
};

/**
 * The same version with every invented experience turned into a gap for the person filming.
 *
 * Words on a screen have nobody to fill a gap, so there the line is left out instead.
 */
export function ownWords(v: UgcVersion, base: UgcVersion, brief: UgcBrief): { version: UgcVersion; replaced: number } {
  const words = FORMAT_META[brief.format].group !== "camera";
  const who = brief.creatorStyle === "founder" ? "owner" : "other";
  let gap = 0, replaced = 0;
  const scenes = v.scenes.flatMap((s, i) => {
    if (!inventsExperience(s.line, brief)) return [s];
    replaced += 1;
    if (words) return [];
    const say = i === 0 ? GAPS.open[who] : GAPS[who][gap++];
    // Out of things to ask: a script that's all gaps isn't a script, so the line goes.
    return say ? [{ ...s, line: `[${say}.]` }] : [];
  }).map((s, index) => ({ ...s, index }));
  const badHook = inventsExperience(v.hook.text, brief), badCaption = inventsExperience(v.caption, brief), badCta = inventsExperience(v.cta.text, brief);
  return {
    version: { ...v, scenes: scenes.length > 1 ? scenes : base.scenes, hook: badHook ? base.hook : v.hook, caption: badCaption ? base.caption : v.caption, cta: badCta ? base.cta : v.cta },
    replaced: replaced + Number(badHook) + Number(badCaption) + Number(badCta),
  };
}
