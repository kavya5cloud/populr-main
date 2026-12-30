import { leader, leaders, yours, type Findings, type Tally } from "./findings.ts";
import type { Brief } from "./types.ts";

// The report as one A4 page after another, for Chrome to print.
//
// One idea to a page, in the order a busy person reads: are we named, against whom, where do
// the AIs look, what do we do. The full list of questions and the method come last, for whoever
// is asked to check it. One colour means "you" throughout; every rival is the same grey.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = (t: Tally) => (t.of ? Math.round((t.named / t.of) * 100) : 0);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

const LOGO = `<span class="logo"><svg viewBox="9 7 43 43" fill="currentColor" stroke="currentColor" stroke-width="4.5" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 27.5 L47 12 L31.5 45.5 L28 31 Z"/></svg>Populr</span>`;

const CSS = `
@page{size:A4;margin:20mm 18mm 18mm;@bottom-left{content:var(--foot);font:400 8.5pt 'Host Grotesk',sans-serif;color:#666860}@bottom-right{content:counter(page) " of " counter(pages);font:400 8.5pt 'Host Grotesk',sans-serif;color:#666860}}
*{box-sizing:border-box;margin:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:400 10.5pt/1.5 'Host Grotesk',system-ui,sans-serif;color:#141513;max-width:174mm;margin:0 auto}
section{break-before:page}section:first-of-type{break-before:auto}
h1{font-weight:500;font-size:34pt;line-height:1.08;letter-spacing:-.025em;max-width:14ch;text-wrap:balance}
h2{font-weight:500;font-size:21pt;line-height:1.15;letter-spacing:-.02em;margin-bottom:3mm;text-wrap:balance}
h3{font-weight:600;font-size:11pt;margin:9mm 0 2.5mm;break-after:avoid}
p{max-width:66ch;text-wrap:pretty}.dim{color:#55574f}
a{color:inherit;text-decoration-color:#b9bcb0;text-underline-offset:2px}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:16mm;color:#55574f}
.logo{display:inline-flex;align-items:center;gap:2mm;font-weight:600;font-size:13pt;color:#141513}.logo svg{width:5mm;height:5mm}
.sample{margin-top:7mm;padding:3.5mm 4.5mm;background:#f1f2ec;border-radius:3mm;font-size:9.5pt;max-width:none}
.lead{margin-top:5mm;font-size:12pt;color:#55574f}
.hero{display:flex;align-items:baseline;gap:5mm;margin:11mm 0 9mm}.hero b{font-weight:500;font-size:52pt;line-height:1;letter-spacing:-.035em;white-space:nowrap}.hero span{font-size:12pt;max-width:32ch}
.bars{display:grid;grid-template-columns:max-content 1fr;gap:2.4mm 4mm;align-items:center;margin:0;padding:0}
.bars dt{font-size:10pt}.bars dd{display:flex;align-items:center;gap:2mm;font-size:10pt;font-variant-numeric:tabular-nums;border-left:1px solid #d0d2c8;min-height:4.6mm}
.bars i{display:block;height:4.6mm;background:#a9ac9f;border-radius:0 1mm 1mm 0}.bars .you{font-weight:600}.bars .you i{background:#2f6a4c}
.short{margin:9mm 0 0;padding:0;list-style:none;display:grid;gap:2.2mm}.short li{padding-left:5mm;position:relative}.short li::before{content:"";position:absolute;left:0;top:2.3mm;width:2mm;height:2mm;border-radius:50%;background:#2f6a4c}
table{width:100%;border-collapse:collapse;font-size:9.5pt}thead{display:table-header-group}tr{break-inside:avoid}
th{font-weight:500;text-align:left;color:#55574f;border-bottom:1px solid #141513;padding:0 2.5mm 1.8mm 0;vertical-align:bottom}
td{border-bottom:1px solid #e4e5de;padding:1.9mm 2.5mm 1.9mm 0;vertical-align:top}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.num:last-child{padding-right:0}td.you,th.you{color:#2f6a4c;font-weight:600}.most{font-weight:600}
.qs td{font-size:9pt;line-height:1.4;padding-top:1.5mm;padding-bottom:1.5mm}.qs .g{break-after:avoid}.qs .g td{font-weight:600;border-bottom-color:#141513;padding-top:5mm;font-size:10pt}
blockquote{margin:0 0 4mm;padding-left:4mm;border-left:2px solid #d0d2c8;break-inside:avoid;max-width:66ch}blockquote cite{display:block;font-style:normal;font-size:9pt;color:#55574f;margin-top:.8mm}
.do{list-style:none;padding:0;margin-top:6mm;display:grid;gap:8mm}.do>li{display:grid;grid-template-columns:9mm 1fr;break-inside:avoid}.do>li>b{font-weight:500;font-size:16pt;line-height:1.1;color:#2f6a4c}
.do h3{margin:0 0 1mm;font-size:13pt;font-weight:500;letter-spacing:-.01em}.do ul{margin:2.2mm 0 0;padding-left:4.5mm;display:grid;gap:1.2mm;max-width:64ch}
.asks{margin:1.2mm 0 0 4.5mm;color:#55574f}
.links{margin-top:3mm}.pages td:nth-child(2){width:38%}.links td{font-size:9pt}
.how{display:grid;grid-template-columns:44mm 1fr;gap:3.2mm 5mm;margin-top:6mm}.how dt{font-weight:600}.how dd{margin:0;max-width:60ch}
.end{margin-top:12mm;padding-top:5mm;border-top:1px solid #e4e5de}
`;

function bars(tally: Tally[]): string {
  const rows = [...tally].sort((a, b) => Number(b.you) - Number(a.you) || pct(b) - pct(a));
  const top = Math.max(...rows.map(pct), 1);
  return `<dl class="bars">${rows.map((t) => `<dt${t.you ? ' class="you"' : ""}>${esc(t.brand)}</dt><dd${t.you ? ' class="you"' : ""}>${t.named ? `<i style="width:${((pct(t) / top) * 86).toFixed(1)}%"></i>` : ""}<span style="padding-left:${t.named ? 0 : 2}mm">${pct(t)}%</span></dd>`).join("")}</dl>`;
}

/** Named n of m, by row. The highest in each row is bold, and yours is always green. */
function grid(first: string, rows: { name: string; tally: Tally[] }[]): string {
  return `<table><thead><tr><th>${first}</th>${rows[0].tally.map((t) => `<th class="num${t.you ? " you" : ""}">${esc(t.brand)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => {
    const top = Math.max(0, ...r.tally.filter((t) => !t.you && t.of).map((t) => t.named / t.of));
    return `<tr><td>${esc(r.name)}</td>${r.tally.map((t) => `<td class="num${t.you ? " you" : top && t.of && t.named / t.of === top ? " most" : ""}">${t.of ? `${t.named} of ${t.of}` : "–"}</td>`).join("")}</tr>`;
  }).join("")}</tbody></table>`;
}

function inShort(brief: Brief, f: Findings): string[] {
  const you = yours(f.tally), top = leader(f.tally), level = leaders(f.tally), out: string[] = [];
  if (!top) out.push("None of the rivals you gave us is named either, so nobody has this yet.");
  else if (pct(you) > Math.max(...level.map(pct))) out.push(`You are named more than any rival. ${top.brand} is next, in ${top.named} of ${plural(top.of, "answer")}.`);
  else if (level.length > 1) out.push(`${list(level.map((t) => t.brand))} are named most, and close enough to call a draw. ${top.brand} is the first name in ${top.first} answers, more than any other.`);
  else out.push(`${top.brand} is named most: in ${top.named} of ${plural(top.of, "answer")}, and first in ${top.first} of them.`);
  const open = f.rows.filter((r) => r.cells.some((c) => c && !c.you && !c.others.length)).length;
  if (open) out.push(`For ${plural(open, "question")}, at least one AI named no product on this list. Nobody here owns ${open === 1 ? "that one" : "those"} yet.`);
  const found = f.foundOnly;
  if (found) out.push(`${found.brand} is in ${found.searched.named} of ${found.searched.of} answers that searched the web, and ${found.memory.named} of ${found.memory.of} from memory. Pages can get a name in even when an AI doesn't remember it.`);
  const site = f.hosts[0];
  if (site && site.answers > 1) out.push(`The site found most often was ${site.host}${site.whose ? `, ${site.whose === brief.you.name ? "your own" : `${site.whose}'s own`}` : ""}: it came up for ${site.answers} of the ${plural(f.searched, "answer")} that searched.`);
  return out;
}

export function reportHtml(brief: Brief, f: Findings): string {
  const you = yours(f.tally), name = esc(brief.you.name);
  const cell = (c: Findings["rows"][number]["cells"][number]) => {
    if (!c) return `<td class="dim">Not asked</td>`;
    const some = c.others.slice(0, 3).map(esc).join(", ") + (c.others.length > 3 ? ` +${c.others.length - 3}` : "");
    return c.you ? `<td class="you">${name}${some ? `<span class="dim" style="font-weight:400">, ${some}</span>` : ""}</td>` : `<td${some ? "" : ' class="dim"'}>${some || "None of these"}</td>`;
  };
  const link = (p: Findings["missing"][number]) => `<tr><td><a href="${esc(p.url)}">${esc(p.title || p.host)}</a><br><span class="dim">${esc(p.host)}</span></td><td>${esc(list(p.names))}</td><td class="num">${p.answers}</td></tr>`;
  const linkHead = `<thead><tr><th>Page</th><th>Names</th><th class="num">Answers</th></tr></thead>`;
  let group = "";

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Does AI recommend ${name}?</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Host+Grotesk:wght@400;500;600&display=block">
<style>:root{--foot:"AI visibility report for ${name}"}${CSS}</style></head><body>

<section>
<div class="top">${LOGO}<span>${day(f.to)}</span></div>
<h1>Does AI recommend ${name}?</h1>
<p class="lead">${name} makes ${esc(brief.does)}. We put ${plural(f.questions, "question")} a buyer might type to ${plural(f.engines.length, "AI")}, and read the ${f.total} answers.</p>
${brief.sample ? `<p class="sample"><b>This is a sample.</b> ${esc(brief.sample)}</p>` : ""}
<div class="hero"><b>${you.named} of ${you.of}</b><span>answers name ${name}</span></div>
<h3 style="margin-top:0">Share of answers that name each product</h3>
${bars(f.tally)}
<ul class="short">${inShort(brief, f).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
</section>

<section>
<h2>You against your rivals</h2>
<p class="dim">A question that already names a rival is left out of that rival's count, so some columns are out of fewer answers.</p>
<h3>By AI</h3>
${grid("AI", f.byEngine)}
<h3>By the kind of question</h3>
${grid("Kind of question", f.byGroup)}
<h3>Named first</h3>
<p>Being named is good. Being the first name a buyer reads is better. ${esc([...f.tally].sort((a, b) => b.first - a.first).filter((t) => t.first && !t.you).slice(0, 3).map((t) => `${t.brand} comes first in ${plural(t.first, "answer")}`).join(", "))}${f.tally.some((t) => t.first && !t.you) ? ". " : ""}${name} comes first in ${you.first}.</p>
${f.quotes.length ? `<h3>What the AIs say</h3><p class="dim" style="margin-bottom:3mm">Their words, not ours. AIs get prices and features wrong, so check before you repeat one.</p>${f.quotes.map((q) => `<blockquote>${esc(q.words)}<cite>About ${esc(q.brand)}. ${esc(q.engine)}, asked “${esc(q.question)}”</cite></blockquote>`).join("")}` : ""}
</section>

${f.pages.found ? `<section>
<h2>Where the AIs look</h2>
<p>When an AI searches before it answers, these are the sites that came up most.</p>
<h3>Sites found most often</h3>
<table><thead><tr><th>Site</th><th class="num">Answers it came up for</th></tr></thead><tbody>${f.hosts.slice(0, 8).map((h) => `<tr><td${h.whose === brief.you.name ? ' class="you"' : ""}>${esc(h.host)}${h.whose ? `<span class="dim">, ${h.whose === brief.you.name ? "your own" : `${esc(h.whose)}'s own`}</span>` : ""}</td><td class="num">${h.answers}</td></tr>`).join("")}</tbody></table>
${f.missing.length ? `<h3>Lists and comparisons that name a rival and not ${name}</h3>
<table class="pages">${linkHead}<tbody>${f.missing.slice(0, 10).map(link).join("")}</tbody></table>` : ""}
<p class="dim" style="margin-top:4mm;font-size:9.5pt">We read ${f.pages.read} of the ${plural(f.pages.found, "page")} found. The others refused, were gone, or came up only once and were left out.</p>
</section>` : ""}

<section>
<h2>What to do first</h2>
<p class="dim">In this order. Each one answers something we found.</p>
<ol class="do">${f.actions.map((a, i) => `<li><b>${i + 1}</b><div><h3>${esc(a.title)}</h3><p>${esc(a.why)}</p><ul>${a.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>${a.asks ? `<p class="asks">${a.asks.map(esc).join("<br>")}</p>` : ""}${a.links?.length ? `<table class="links"><tbody>${a.links.map((p) => `<tr><td><a href="${esc(p.url)}">${esc(p.title || p.host)}</a></td><td class="dim">${esc(p.host)}</td></tr>`).join("")}</tbody></table>` : ""}</div></li>`).join("")}</ol>
</section>

<section>
<h2>Every question we asked</h2>
<p class="dim" style="margin-bottom:2mm">Under each AI, the products it named, in the order it named them. We only looked for ${esc(list([brief.you.name, ...brief.rivals.map((r) => r.name)]))}.</p>
<table class="qs"><thead><tr><th style="width:46%">Question</th>${f.engines.map((e) => `<th>${esc(e.name)}</th>`).join("")}</tr></thead><tbody>${f.rows.map((r) => {
    const head = r.group === group ? "" : `<tr class="g"><td colspan="${f.engines.length + 1}">${esc(r.group)}</td></tr>`;
    group = r.group;
    return `${head}<tr><td>${esc(r.question)}</td>${r.cells.map(cell).join("")}</tr>`;
  }).join("")}</tbody></table>
</section>

<section>
<h2>How this was done</h2>
<dl class="how">
<dt>What we asked</dt><dd>${plural(f.questions, "question")} a buyer might type, written before anything was asked. None of them contains the name ${name}, because an AI will talk about any name you hand it.</dd>
<dt>How we asked</dt><dd>Every question was sent on its own, once to each AI that got it, with nothing added. The AIs were not told this was a test.</dd>
<dt>When</dt><dd>${day(f.from) === day(f.to) ? day(f.to) : `${day(f.from)} to ${day(f.to)}`}.</dd>
${f.engines.map((e) => `<dt>${esc(e.name)}</dt><dd>${esc(e.about)} Asked ${e.asked === f.questions ? `all ${plural(e.asked, "question")}` : `${e.asked} of the ${plural(f.questions, "question")}`}. Model: ${esc(e.model)}.</dd>`).join("")}
<dt>How we counted</dt><dd>By matching names in the text, not by asking another AI. We looked only for the products on page 2, and the AIs name others too. Being named is not the same as being praised, so read the answers that matter to you.</dd>
<dt>What it can't tell you</dt><dd>These are the companies' models, not the apps people use, and the apps can answer differently. The same question can also get a different answer tomorrow. Treat a gap of a few answers as a draw.</dd>
</dl>
<div class="end">${LOGO}<p class="dim" style="margin-top:2mm">trypopulr.in. Every answer in this report is saved, and you can have the full text.</p></div>
</section>
</body></html>`;
}
