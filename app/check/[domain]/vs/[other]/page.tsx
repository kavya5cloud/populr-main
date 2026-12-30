import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Site, { Band } from "@/app/components/home/Site";
import { DOMAIN_RE, type CheckResult } from "@/lib/check/checks";
import { checkStore } from "@/lib/check/store";
import { tone, verdict, versus, versusPath, type Pair } from "@/lib/check/versus";
import { OG_DEFAULTS } from "@/lib/seo";
import { CompareForm, RunBoth, ShareBar } from "../../../CheckClient";

// /check/<one>/vs/<other> — two results side by side, made to be shared. Not indexed, for the
// same reason a single result isn't: it is a page about other people's websites.

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ domain: string; other: string }> };

const read = (raw: string) => { const d = decodeURIComponent(raw).toLowerCase(); return DOMAIN_RE.test(d) && d.length <= 253 ? d : null; };

async function load(params: Props["params"]) {
  const p = await params, a = read(p.domain), b = read(p.other);
  if (!a || !b) return null;
  const store = checkStore();
  const [ra, rb] = await Promise.all([store.get(a).catch(() => null), store.get(b).catch(() => null)]);
  return { a, b, ra, rb };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const got = await load(params);
  if (!got) return { title: "Not found", robots: { index: false } };
  const { a, b, ra, rb } = got;
  const title = `${a} vs ${b}: SEO & AI check`;
  const description = ra && rb
    ? `${a} scores ${ra.score} out of 100 and ${b} scores ${rb.score}. See what each one gets right, and compare your own site free.`
    : `Compare ${a} and ${b} on what Google and AI assistants read, free.`;
  const url = versusPath(a, b);
  return {
    title, description,
    robots: { index: false, follow: true },
    alternates: { canonical: url },
    openGraph: { ...OG_DEFAULTS, title, description, url, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

function Ring({ r }: { r: CheckResult }) {
  return (
    <div className="cv-side">
      <div className="ck-ring" style={{ ["--pct" as string]: `${r.score}`, ["--tone" as string]: tone(r.score) }} role="img" aria-label={`${r.domain} scores ${r.score} out of 100`}>
        <span className="ck-ring-n">{r.score}</span>
        <span className="ck-ring-of">out of 100</span>
      </div>
      <h2><a href={`/check/${r.domain}`}>{r.domain}</a></h2>
      <p>{r.passed} of {r.total} checks passed</p>
    </div>
  );
}

const Mark = ({ on, who }: { on: boolean; who: string }) => <span className={`ck-mark ${on ? "pass" : "fail"}`} aria-label={`${who}: ${on ? "passed" : "failed"}`}>{on ? "✓" : "✕"}</span>;

/** What one has and the other lacks: what we found on each, and what the one without should do. */
function Ahead({ title, pairs, has, lacks }: { title: string; pairs: Pair[]; has: "a" | "b"; lacks: string }) {
  if (!pairs.length) return null;
  const not = has === "a" ? "b" : "a";
  return (
    <section className="ck-group">
      <h2>{title} <span>{pairs.reduce((n, p) => n + p.points, 0)} points</span></h2>
      <ul>
        {pairs.map((p) => (
          <li key={p.id} className="ck-row">
            <div className="ck-row-body">
              <div className="ck-row-top"><b>{p.label}</b><span className="ck-pts">{p.points}</span></div>
              <p className="ck-detail">On {lacks}: {p[not].detail}</p>
              <p className="ck-fix">{p[not].fix}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function VersusPage({ params }: Props) {
  const got = await load(params);
  if (!got) notFound();
  const { a, b, ra, rb } = got;
  if (a === b) redirect(`/check/${a}`);

  if (!ra || !rb) {
    return (
      <Site>
        <main>
          <Band silk="teal" title={<>{a} and {b}</>} sub="These two haven't been compared yet. It takes about ten seconds."><RunBoth a={a} b={b} label="Compare them" /></Band>
        </main>
      </Site>
    );
  }

  const v = versus(ra, rb), line = verdict(ra, rb);
  const all = [...v.onlyA, ...v.onlyB, ...v.neither, ...v.both];

  return (
    <Site>
      <main>
        <Band silk={ra.score === rb.score ? "ochre" : "teal"} lift title={line} sub="The same fourteen checks, run on both home pages." />
        <div className="hm-wide ck">
          <section className="hm-sheet cv-top">
            <div className="cv-pair"><Ring r={ra} /><span className="cv-vs" aria-hidden="true">vs</span><Ring r={rb} /></div>
            <div className="cv-act">
              {/* The first address is the visitor's own. Nobody wants a button that fixes their competitor. */}
              {ra.passed < ra.total ? <a className="hm-btn" href={`/app?url=${encodeURIComponent(ra.url)}`}>Fix {a} with Populr</a> : <a className="hm-btn" href="/tools/compare-websites">Compare your own site</a>}
              <ShareBar path={versusPath(a, b)} text={`${a} scores ${ra.score}/100 and ${b} scores ${rb.score}/100 for SEO & AI readiness. Compare yours free:`} />
            </div>
          </section>

          {(v.onlyA.length > 0 || v.onlyB.length > 0) && (
            <div className="ck-groups" data-one={!v.onlyA.length || !v.onlyB.length || undefined}>
              <Ahead title={`What ${b} gets right and ${a} doesn't`} pairs={v.onlyB} has="b" lacks={a} />
              <Ahead title={`What ${a} gets right and ${b} doesn't`} pairs={v.onlyA} has="a" lacks={b} />
            </div>
          )}

          <section className="ck-group">
            <h2>Every check</h2>
            <table className="cv-table">
              <thead><tr><th scope="col">Check</th><th scope="col">{a}</th><th scope="col">{b}</th></tr></thead>
              <tbody>{all.map((p) => <tr key={p.id}><th scope="row">{p.label}</th><td><Mark on={p.a.passed} who={a} /></td><td><Mark on={p.b.passed} who={b} /></td></tr>)}</tbody>
            </table>
          </section>

          <section className="ck-again">
            <h2>Compare another two</h2>
            <CompareForm mine={a} />
            <RunBoth a={a} b={b} label="Check these two again" />
          </section>
          <p className="ck-foot">This compares what each home page gives search engines and AI assistants to read. It doesn&apos;t say who ranks higher on Google. <a href="/check">How it works</a></p>
        </div>
      </main>
    </Site>
  );
}
