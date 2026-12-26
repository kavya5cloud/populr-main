// The parts of a cold email that aren't left to the model: a way to say no, a name at the
// bottom, and an honest subject line.
//
// Populr writes these and never sends them. Each one goes from the owner's own mailbox, one
// person at a time, after they have filled in who it is for.

export const SECOND = "If they don't answer in four days, send this:";
/** What makes it a letter and not a mailshot, and only the owner can write it. */
export const THEIRS = "[One true thing you saw on their site.]";
/** The model's own go at that line, or its copy of the instruction. */
const OPENING = /\[(?!first name)[^\]]*\b(?:saw|noticed|their (?:site|business|website))\b[^\]]*\]\.?/gi;
export const NO_THANKS = "If this isn't for you, tell me and I won't write again.";
export const SAYS_NO = /\b(?:won['’]t|will not|stop) (?:write|email|contact|writ|bother|message)|\bunsubscribe\b/i;

/** Every line is its own short paragraph, as an email is read. Lists stay together. */
const apart = (s: string) => s.replace(/([^\n])\n(?![\n\-*•]|\d+[.)])/g, "$1\n\n");
const tidy = (s: string) => s.replace(/\n{3,}/g, "\n\n").trim();
/** A sign-off the model added anyway. Ours carries the name to fill in. */
const unsigned = (s: string) => s.replace(/\n+(?:best|thanks|thank you|regards|kind regards|best regards|cheers|sincerely|warmly)?,?\s*\n*\[?(?:your|my) name\]?[^\n]*(?:\n[^\n]{0,60})?\s*$/i, "").replace(/\n+(?:best|regards|kind regards|best regards|cheers|sincerely|warmly),?\s*$/i, "").trim();

/** The first email and the follow-up, laid out the same way every time. */
export function coldEmail(raw: string, opts: { brand: string; english: boolean }): string {
  const subject = (raw.match(/^\s*subject:\s*(.+)$/im)?.[1] ?? "").replace(/^(?:(?:re|fwd?)\s*:\s*)+/i, "").trim() || `A question from ${opts.brand}`;
  const [one = "", two = ""] = raw.replace(/^\s*subject:.*$/gim, "").split(/^\s*-{3,}\s*$/m).map((p) => apart(unsigned(tidy(p))));
  const greet = (p: string) => (opts.english ? `Hi [first name],\n\n${p.replace(/^(?:hi|hello|hey|dear)\b[^\n,]*,?\s*/i, "")}` : p);
  const sign = `[Your name], ${opts.brand}`;
  return tidy([
    `Subject: ${subject}`, greet(one.replace(OPENING, "").trim()).replace(/^(.*)$/m, `$1\n\n${THEIRS}`),
    opts.english && !SAYS_NO.test(one) ? NO_THANKS : "", sign,
    ...(two ? [SECOND, greet(two), "[Your name]"] : []),
  ].filter(Boolean).join("\n\n"));
}

/** Opens the first email in whatever they already send from. The follow-up is for another day. */
export function mailLink(text: string): string {
  const first = text.split(SECOND)[0], subject = first.match(/^Subject:\s*(.+)$/m)?.[1] ?? "";
  const body = tidy(first.replace(/^Subject:.*$/m, "")).replace(/\n/g, "\r\n");
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
