import type { ReactNode } from "react";

/** What the writers produce: paragraphs, "## " headings and "- " lists. Never as HTML, so nothing in it can run. */
export default function Prose({ text, mark = (t) => t }: { text: string; /** Dresses a line, e.g. to mark one that needs checking. */ mark?: (line: string) => ReactNode }) {
  const out: ReactNode[] = [];
  let list: string[] = [], para: string[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{mark(l)}</li>)}</ul>);
    if (para.length) out.push(<p key={out.length}>{mark(para.join("\n"))}</p>);
    list = []; para = [];
  };
  for (const line of text.split("\n")) {
    const head = line.match(/^#{1,4}\s+(.+)/), item = line.match(/^\s*[-*•]\s+(.+)/);
    if (head) { flush(); out.push(<h3 key={out.length}>{head[1]}</h3>); }
    else if (item) { if (para.length) flush(); list.push(item[1]); }
    else if (!line.trim()) flush();
    else { if (list.length) flush(); para.push(line); }
  }
  flush();
  return <>{out}</>;
}
