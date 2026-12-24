import type { Work } from "@/lib/work/types";

/** What was checked before this was shown, and what's left for a person to check. */
export default function ReadBack({ work, text, domain, fix }: { text: string; work: Omit<Work, "text" | "paste">; domain: string; /** Something to paste into the site, not something to publish. */ fix: boolean }) {
  const cut = work.cut ?? [], ask = work.confirm.length > 0 || Boolean(work.unchecked);
  if (fix && !ask) return null;
  const gaps = !fix && /\[[^\]\n]{3,}\]/.test(text);
  return (
    <div className={"doc-check" + (ask ? " ask" : "")}>
      {work.unchecked
        ? <p><b>Not checked yet.</b> Our fact checker was busy, so compare this with {domain} before you use it.</p>
        : !ask && <p><b>Checked against {domain}.</b> The check can miss things, so read it once before you use it.</p>}
      {gaps && <p>Fill in the parts in [square brackets]. Your site doesn&apos;t give those facts.</p>}
      {work.confirm.length > 0 && <><p><b>Check before you use it.</b> Your site doesn&apos;t say this:</p><ul>{work.confirm.map((c) => <li key={c}>{c}</li>)}</ul></>}
      {cut.length > 0 && (
        <details>
          <summary>We took out {cut.length === 1 ? "one line" : `${cut.length} lines`} your site doesn&apos;t back up</summary>
          <ul>{cut.map((c) => <li key={c.said}>{c.said}{c.why && <span>{c.why}</span>}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
