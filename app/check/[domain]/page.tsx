import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BADGES, badgeCode, badgeSrc } from "@/lib/check/badge";
import { DOMAIN_RE, type Check } from "@/lib/check/checks";
import { checkStore } from "@/lib/check/store";
import Site, { Band } from "../../components/home/Site";
import { CheckForm, CompareForm, CopySnippet, RunCheck, ShareBar } from "../CheckClient";
import { OG_DEFAULTS } from "@/lib/seo";

// /check/<domain> — one site's result, made to be shared: a score with every point
// explained, a share bar, and a way to fix it. Not indexed: these are pages about other
// people's websites, and a list of them in search results would be thin and unwelcome.

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ domain: string }> };

async function load(raw: string) {
  const domain = decodeURIComponent(raw).toLowerCase();
  if (!DOMAIN_RE.test(domain) || domain.length > 253) return null;
  return { domain, result: await checkStore().get(domain).catch(() => null) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const got = await load((await params).domain);
  if (!got) return { title: "Not found", robots: { index: false } };
  const { domain, result } = got;
  const title = result ? `${domain} scores ${result.score}/100 for SEO & AI readiness` : `SEO & AI check for ${domain}`;
  const description = result
    ? `${result.passed} of ${result.total} checks passed. See what Google and AI assistants can read on ${domain} — and check your own site free.`
    : `Check ${domain} for SEO and AI readiness, free.`;
  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical: `/check/${domain}` },
    openGraph: { ...OG_DEFAULTS, title, description, url: `/check/${domain}`, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

function Row({ c }: { c: Check }) {
  return (
    <li className={`ck-row ${c.passed ? "pass" : "fail"}`}>
      <span className="ck-mark" aria-label={c.passed ? "Passed" : "Failed"}>{c.passed ? "✓" : "✕"}</span>
      <div className="ck-row-body">
        <div className="ck-row-top"><b>{c.label}</b><span className="ck-pts">{c.passed ? `+${c.points}` : `0 / ${c.points}`}</span></div>
        <p className="ck-detail">{c.detail}</p>
        {!c.passed && <p className="ck-fix">{c.fix}</p>}
      </div>
    </li>
  );
}

export default async function CheckResultPage({ params }: Props) {
  const got = await load((await params).domain);
  if (!got) notFound();
  const { domain, result } = got;

  return (
    <Site>
      <main>
        {!result ? (
          <Band silk="teal" title={<>{domain} hasn&apos;t been checked yet</>} sub="It takes about ten seconds."><RunCheck domain={domain} label={`Check ${domain}`} /></Band>
        ) : (
          <>
            <Band
              silk={result.score >= 75 ? "teal" : result.score >= 50 ? "ochre" : "clay"} lift
              title={domain}
              sub={<>{result.passed} of {result.total} checks passed, grade {result.grade}. Checked {new Date(result.checkedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.</>}
            />
            <div className="hm-wide ck">
            <section className="hm-sheet ck-score">
              <div className="ck-ring" style={{ ["--pct" as string]: `${result.score}`, ["--tone" as string]: result.score >= 75 ? "#2f7d5b" : result.score >= 50 ? "#a5711e" : "#a8341f" }} role="img" aria-label={`Score ${result.score} out of 100`}>
                <span className="ck-ring-n">{result.score}</span>
                <span className="ck-ring-of">out of 100</span>
              </div>
              <div className="ck-score-copy">
                <h2>{result.score >= 90 ? "Keep it that way" : `Fix the ${result.total - result.passed} that failed without touching code`}</h2>
                <p>Populr drafts every fix, you approve it, and it goes live: through a one-line snippet, or your coding agent applies it in your site&apos;s code.</p>
                <div className="ck-btns">
                  <a className="hm-btn" href={`/app?url=${encodeURIComponent(result.url)}`}>{result.passed === result.total ? "Keep it fixed with Populr" : "Fix my site with Populr"}</a>
                  <a className="hm-btn hm-btn-quiet" href="/developers">Use my coding agent</a>
                </div>
                <ShareBar path={`/check/${domain}`} text={`${domain} scores ${result.score}/100 for SEO & AI readiness. Check yours free:`} />
              </div>
            </section>

            <div className="ck-groups">
              {(["search", "ai"] as const).map((g) => {
                const rows = result.checks.filter((c) => c.group === g);
                const earned = rows.filter((c) => c.passed).reduce((n, c) => n + c.points, 0);
                return (
                  <section key={g} className="ck-group">
                    <h2>{g === "search" ? "Search basics" : "AI & sharing readiness"} <span>{earned} / 50</span></h2>
                    <ul>{[...rows].sort((a, b) => Number(a.passed) - Number(b.passed)).map((c) => <Row key={c.id} c={c} />)}</ul>
                  </section>
                );
              })}
            </div>

            <section className="ck-again">
              <h2>See how you compare</h2>
              <p>Put a competitor next to {domain} and see what each one gets right.</p>
              <CompareForm mine={domain} />
            </section>

            {result.score >= 75 && (
              <section className="ck-badge">
                <h2>Show it off</h2>
                <p>Add your score to your site&apos;s footer. It is checked again every week, so it stays true.</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={badgeSrc(domain, "light")} alt={`Website check by Populr: ${result.score} out of 100`} width={BADGES.light.width} height={BADGES.light.height} />
                <CopySnippet code={badgeCode(domain, "light")} />
                <a className="ck-link" href={`/tools/website-badge?site=${domain}`}>See the dark and small ones</a>
              </section>
            )}

            <section className="ck-again">
              <h2>Check another site</h2>
              <p>A client&apos;s, or your other business.</p>
              <CheckForm cta="Check it" />
              <RunCheck domain={domain} label={`Re-check ${domain}`} />
            </section>
            <p className="ck-foot">Scores count the checks a site passes; each check shows what we found. <a href="/check">How it works</a></p>
            </div>
          </>
        )}
      </main>
    </Site>
  );
}
