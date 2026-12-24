import { figuresNotIn, inventsExperience } from "@/lib/ugc/claims";
import { slopIn } from "@/lib/ugc/slop";
import type { Writer } from "./types";

// Reading a draft the way its owner should: is every number ours, did that happen, are we
// pretending to be a customer.
//
// Found by pressing every button on the old dashboard. The Reddit agent recommended a bakery
// as a happy customer of it. The LinkedIn agent wrote that switching "cut the script size in
// half, and our pages loaded noticeably faster", about nobody. Rules in the prompt had
// forbidden both.

export type Fault = { kind: "figure" | "experience" | "promise" | "unproven" | "slop" | "form" | "hidden"; said: string; fix: string };

/** What a shop can only say if it's true: found in a draft, each has to be on the site too. */
const PROMISES = /\b(?:same[- ]day|next[- ]day|overnight|24\/7|around the clock|free (?:delivery|shipping|returns?|trial|consultation|samples?|installation)|money[- ]back|refunds?|guarantee[ds]?|warranty|certified|award[- ]winning|awards?|organic|vegan|gluten[- ]free|sugar[- ]free|halal|jain|handmade|hand[- ]crafted|patented|open[- ]source|best[- ]sell(?:er|ers|ing)|most popular|number one|#1|no\.? ?1|limited (?:time|edition|stock)|selling out|last (?:few|chance)|discount|sale ends)\b/gi;
/** Results, told as if somebody had measured them. */
const RESULTS = /\b(?:in half|by half|half the (?:time|price|cost|size)|twice (?:as|the)|(?:double|triple)[ds]?|tenfold|noticeabl[ey]|dramatic(?:ally)?|significant(?:ly)?|skyrocket\w*|identical|(?:family|time|lab|customer)[- ](?:tested|approved|proven)|proven|studies show|research shows|statistics|on average|most (?:people|customers|businesses|owners|companies)|(?:many|some|our|most) (?:users|customers|people|clients|guests) (?:report|say|tell|find|agree|love|notice))\b/gi;
/** Speaking as someone from the business. Anything else in a public forum is an advert in disguise. */
const DISCLOSES = /\b(?:I|we)(?:['’](?:m|re)| am| are)?\s+(?:(?:a|the|one of the|part of the)\s+)?(?:run|own|work|make|made|bake|build|built|founder|founders|co-?founder|team|started|staff|owner)\b|\b(?:my|our) (?:own )?(?:shop|bakery|company|product|business|team|tool|app|store|studio|startup)\b|\bdisclosure\b|\bfull disclosure\b|\bfrom the team at\b/i;

const simple = (s: string) => s.toLowerCase().replace(/[-\s]+/g, " ").replace(/s$/, "");
const matches = (r: RegExp, text: string) => [...new Set([...text.matchAll(r)].map((m) => m[0]))];
const sentences = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

const COMMON = new Set("a about after all also am an and any are as at be because been before both but by can come could do does each every for from get give go had has have here how i if in into is it its just keep know like look make many may me more most much my need no not now of off on one only or our out over own people same say see she should so some still such take than that the their them then there these they thing this those through to too two under until up us use used using very want was way we well were what when where which while who why will with without work would you your".split(" "));
/** Words that carry the claim, cut to a stem: "baking" and "baked" are the same evidence. */
export const stems = (t: string) => (t.toLowerCase().replace(/[’']\w+/g, "").match(/\p{L}{3,}/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 5));

/** The model types a hyphen and a space that look right and aren't: search treats them as other characters. */
export const unfancy = (s: string) => s.replace(/[\u2010\u2011]/g, "-").replace(/[\u00a0\u202f\u2009]/g, " ");

/** The share of a line's telling words that the site also uses. 1 when it has none to judge. */
export function support(line: string, site: string): number {
  const known = new Set(stems(site)), w = [...new Set(stems(line))];
  return w.length ? w.filter((x) => known.has(x)).length / w.length : 1;
}

/**
 * Sentences about the business that its site gives no grounds for.
 *
 * "Each kitchen replicates the exact mixing, baking and cooling steps" has no number in it and
 * nobody's feelings, and it is still made up. What gives it away is that hardly a word of it
 * appears anywhere on the site. Advice to the reader isn't a claim, so only lines that speak
 * for the business are looked at.
 */
export function unprovenIn(said: string, site: string, brand: string): string[] {
  const known = new Set(stems(site)), name = brand.toLowerCase().split(/\s+/)[0];
  return sentences(said).filter((s) => {
    if (/^#|\?$/.test(s) || !(/\b(?:we|our|us)\b/i.test(s) || (name.length > 2 && s.toLowerCase().includes(name)))) return false;
    const w = [...new Set(stems(s))].filter((x) => !name.startsWith(x));
    return w.length >= 5 && w.filter((x) => known.has(x)).length / w.length < 0.6;
  });
}

export function faultsIn(text: string, agent: Writer, opts: { site: string; brand: string }): Fault[] {
  const out: Fault[] = [];
  const told = simple(opts.site);
  // A gap for the owner to fill is not a claim.
  const said = text.replace(/\[[^\]]*\]/g, " ").replace(/^\s*\d+[.)/]\s*/gm, "").replace(/https?:\/\/\S+/g, " ");

  for (const f of figuresNotIn(said, opts.site)) out.push({ kind: "figure", said: f, fix: "This number isn't on the site. Leave it out or use one that is." });
  for (const p of matches(PROMISES, said)) if (!told.includes(simple(p))) out.push({ kind: "promise", said: p, fix: "The site never says this. Leave it out." });
  for (const r of matches(RESULTS, said)) if (!told.includes(simple(r))) out.push({ kind: "promise", said: r, fix: "Nobody measured this. Say what the thing does and leave the result out." });

  // The words belong to the business, so "we" is theirs to say. What a customer felt is not.
  const brief = { product: opts.brand, creatorStyle: "founder" as const };
  for (const s of sentences(said)) {
    // Headings and questions put words in nobody's mouth.
    if (/^#|\?$/.test(s)) continue;
    if (agent === "reddit" && DISCLOSES.test(s)) continue;
    if (inventsExperience(s, brief)) out.push({ kind: "experience", said: s, fix: "This tells a story nobody gave us. Say something about the product." });
  }
  const caught = out.map((f) => f.said);
  for (const s of unprovenIn(said, opts.site, opts.brand)) if (!caught.some((t) => s.includes(t))) out.push({ kind: "unproven", said: s, fix: "The site doesn't say this about the business. Replace it with something the site does say, or cut it." });
  const slop = slopIn(said);
  if (slop) out.push({ kind: "slop", said: slop, fix: "This is a stock phrase. Say the plain thing." });

  if (agent === "reddit" && !DISCLOSES.test(said)) out.push({ kind: "hidden", said: "no mention of who is writing", fix: `Say in the first two sentences that you work at ${opts.brand}.` });
  if (agent === "x" && text.length > 280) out.push({ kind: "form", said: `${text.length} characters`, fix: "X allows 280. Cut it to under 260." });
  if (agent === "linkedin" && said.split(/\s+/).length > 220) out.push({ kind: "form", said: "too long", fix: "Keep it under 180 words." });
  return out;
}

/** What still needs the owner's eye, in the draft's own words. Style is ours to fix, not theirs to confirm. */
export const toConfirm = (faults: Fault[]) =>
  [...new Set(faults.filter((f) => ["figure", "promise", "experience", "unproven"].includes(f.kind)).map((f) => f.said))].slice(0, 6);
