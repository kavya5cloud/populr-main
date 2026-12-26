import type { ReactNode } from "react";
import { SECOND } from "@/lib/work/email";
import { approxWidth, DESCRIPTION, fitToWidth, TITLE } from "@/lib/tools/serp";
import type { Work, WorkAgent } from "@/lib/work/types";
import Prose from "./Prose";

// A finished piece, drawn the way it will look where it goes: a post as a post, an email as an
// email, a page title as the line people click in Google.
//
// Nothing here is made up to fill the picture. There are no likes, no follower count and no
// @name, because we don't know them.

type Props = { agent?: string; title: string; text: string; brand: string; domain: string; google?: Work["google"]; /** Lines the site doesn't back up. Marked where they stand, so they can be found. */ doubts?: string[] };

/** The text with its doubtful lines marked. */
export function marked(text: string, doubts: string[] = []): ReactNode {
  const found = doubts.filter((d) => d && text.includes(d));
  if (!found.length) return text;
  const at = found.map((d) => ({ d, i: text.indexOf(d) })).sort((a, b) => a.i - b.i || b.d.length - a.d.length);
  const out: ReactNode[] = []; let from = 0;
  for (const { d, i } of at) { if (i < from) continue; out.push(text.slice(from, i), <mark key={i}>{d}</mark>); from = i + d.length; }
  return [...out, text.slice(from)];
}

const Face = ({ name, line }: { name: string; line: string }) => (
  <header><span className="pc-face" aria-hidden="true">{name.trim()[0]?.toUpperCase()}</span><span><b>{name}</b><small>{line}</small></span></header>
);
const Paras = ({ text, doubts }: { text: string; doubts?: string[] }) => <>{text.split(/\n{2,}/).filter((p) => p.trim()).map((p, i) => <p key={i}>{marked(p.trim(), doubts)}</p>)}</>;

function Google({ title, description, domain, label }: { title: string; description: string; domain: string; label: string }) {
  const t = fitToWidth(title || domain, TITLE.maxPx, (s) => approxWidth(s, TITLE.sizePx)), d = fitToWidth(description, DESCRIPTION.maxPx, (s) => approxWidth(s, DESCRIPTION.sizePx));
  return (
    <div className="pc-google">
      <span className="pc-when">{label}</span>
      <small>{domain}</small>
      <b>{t.shown}</b>
      <p>{description ? d.shown : "Google picks its own words from the page."}</p>
    </div>
  );
}

function Email({ text, doubts }: { text: string; doubts?: string[] }) {
  const [first, second] = text.split(SECOND), subject = first.match(/^Subject:\s*(.+)$/m)?.[1] ?? "";
  return (
    <>
      <article className="pc pc-mail"><div className="pc-subject"><span>Subject</span><b>{subject}</b></div><Paras text={first.replace(/^Subject:.*$/m, "")} doubts={doubts} /></article>
      {second?.trim() && <><p className="pc-label">{SECOND.replace(/:$/, "")}</p><article className="pc pc-mail"><Paras text={second} doubts={doubts} /></article></>}
    </>
  );
}

export default function Piece({ agent, title, text, brand, domain, google, doubts }: Props) {
  if (google) {
    return (
      <>
        <div className="pc-pair">
          <Google label="Now" domain={domain} title={google.was.title} description={google.was.description} />
          <Google label="With the fix" domain={domain} title={google.title} description={google.description} />
        </div>
        <Prose text={text} mark={(t) => marked(t, doubts)} />
      </>
    );
  }
  switch (agent as WorkAgent | undefined) {
    case "x": return (
      <article className="pc"><Face name={brand} line={domain} /><Paras text={text} doubts={doubts} /><footer>{text.length} of 280 characters</footer></article>
    );
    case "linkedin": return <article className="pc"><Face name={brand} line={domain} /><Paras text={text} doubts={doubts} /></article>;
    case "reddit": return (
      <>
        <p className="pc-ask"><span>Someone asks</span>{title}</p>
        <article className="pc pc-reply"><Paras text={text} doubts={doubts} /></article>
      </>
    );
    case "outreach": return <Email text={text} doubts={doubts} />;
    case "articles": return <div className="pc-page"><Prose text={text} mark={(t) => marked(t, doubts)} /></div>;
    default: return <Prose text={text} mark={(t) => marked(t, doubts)} />;
  }
}
