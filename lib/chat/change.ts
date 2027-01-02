import { isEnglish, language, languageCode } from "@/lib/i18n/languages";
import { AGENT, type WrittenApp } from "@/lib/live/pieces";
import { generateText } from "@/lib/services/llm";
import { faultsIn, unfancy } from "@/lib/work/check";
import { checkFacts, factSheet, statements, without } from "@/lib/work/facts";
import { allText, whose, type SiteRead } from "@/lib/work/site";
import type { Work, Writer } from "@/lib/work/types";
import { clean, rulesFor } from "@/lib/work/write";
import type { Focus } from "./types";

// "Make it shorter." The piece on the screen, written again the way they asked.
//
// Apart from the writer in lib/work, which sends a piece back when it isn't the length its form
// asks for: here the owner's word is the form. What isn't theirs to change is the truth, so it is
// read against the site like everything else, and a line nobody can back up comes out.

const LIMIT: Partial<Record<Focus["app"], number>> = { x: 280, threads: 500, instagram: 2_200, linkedin: 3_000 };

export async function rewrite(site: SiteRead, was: Focus, ask: string, o: { brand: string; lang?: string; signal?: AbortSignal; watch?: (e: { draft: string } | { fixing: string[] }) => void; salt?: string }): Promise<Work | null> {
  const app = was.app as WrittenApp, agent = AGENT[app], code = languageCode(o.lang), sheet = factSheet(site, { title: `${was.title} ${ask}`, quote: was.quote }, 4_600);
  const r = await generateText({
    prompt: [
      whose(site, o.brand), ``, sheet, ``,
      `This is a piece written for ${was.app}:`, `"""`, was.text.slice(0, 6_000), `"""`,
      `The owner has read it and says: "${ask.slice(0, 800)}"`,
      `Write it again with that change, and keep everything they didn't ask to change. Their request decides the length, the tone and the language.`,
      LIMIT[was.app] ? `It can't be longer than ${LIMIT[was.app]} characters.` : ``,
      ``, `RULES`, ...rulesFor(agent === "articles"),
      isEnglish(code) ? `` : `- They usually write in ${language(code).name}. Keep to the language the piece is in unless they ask for another.`,
      `Give only the finished text. No preamble, no notes, no quotation marks around it.`,
    ].filter((l, i, all) => l !== "" || all[i - 1] !== "").join("\n"),
    thinkBriefly: true, maxTokens: agent === "articles" ? 1_800 : 1_200, temperature: 0.5, preferProvider: "groq", cacheSalt: `change:${o.salt ?? ""}`, signal: o.signal,
  }).catch(() => null);
  if (!r?.ok) return null;
  const text = clean(unfancy(r.text), agent as Writer);
  if (text.length < 2) return null;
  o.watch?.({ draft: text });

  const cut = await checkFacts(site, text, { brand: o.brand, signal: o.signal, sheet, exempt: /^(?:I|we) (?:work|run|own)|^Subject:|^Hi \[/i }).then((c) => c?.cut ?? null).catch(() => null);
  const wrong = faultsIn(text, agent as Writer, { site: `${allText(site)}\n${o.brand}`, brand: o.brand }).filter((f) => f.kind !== "form" && f.kind !== "slop");
  const out = statements(text).flatMap((s) => {
    const c = cut?.find((x) => x.said === s.said), f = wrong.find((x) => s.said.includes(x.said));
    return c || f ? [{ ...s, why: c?.why || "Your site doesn't say this" }] : [];
  });
  const left = out.length ? without(text, out) : text;
  // Nearly all of it went, so what they asked for isn't something we can say for them. They decide.
  if (out.length && left.trim().length < text.length * 0.4) return { text, confirm: out.map((x) => x.said), ...(cut ? {} : { unchecked: true }) };
  if (out.length) o.watch?.({ fixing: out.map((x) => x.said) });
  return { text: left, confirm: [], ...(out.length ? { cut: out.map(({ said, why }) => ({ said, why })) } : {}), ...(cut ? {} : { unchecked: true }) };
}
