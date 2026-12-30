import { describe, expect, it } from "vitest";
import { GUIDES } from "@/lib/guides";
import { homeAlternates, LANDING, LANDING_LOCALES } from "@/lib/i18n/landing";
import { CANONICAL_HOST, DISALLOWED, PUBLIC_ROUTES, SITE_DESCRIPTION, SITE_URL, url } from "@/lib/seo";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

// These guard the agreements that break quietly: a sitemap listing a route robots blocks,
// a canonical host that differs from the one in the sitemap, a description long enough to
// be truncated in a result. None of it fails a build — it just stops working.

describe("site identity", () => {
  it("has an absolute origin with no trailing slash", () => {
    expect(SITE_URL).toMatch(/^https:\/\//);
    expect(SITE_URL.endsWith("/")).toBe(false);
  });

  it("keeps the default description short enough not to be cut in a result", () => {
    // Google truncates around 155–160 characters.
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(160);
    expect(SITE_DESCRIPTION.length).toBeGreaterThan(50);
  });

  it("builds absolute urls without doubling or dropping the slash", () => {
    expect(url("/privacy")).toBe(`${SITE_URL}/privacy`);
    expect(url("privacy")).toBe(`${SITE_URL}/privacy`);
    expect(url("/")).toBe(`${SITE_URL}/`);
  });
});

describe("sitemap", () => {
  const entries = sitemap();

  it("lists every public route, every guide and every language version, once each", () => {
    expect(entries).toHaveLength(PUBLIC_ROUTES.length + GUIDES.length + LANDING_LOCALES.length);
    expect(new Set(entries.map((e) => e.url)).size).toBe(entries.length);
  });

  it("lists each guide at its real url", () => {
    for (const g of GUIDES) {
      expect(entries.some((e) => e.url.endsWith(`/guides/${g.slug}`)), `${g.slug} missing`).toBe(true);
    }
  });

  it("uses absolute urls on the canonical host", () => {
    for (const e of entries) expect(e.url.startsWith(SITE_URL)).toBe(true);
  });

  it("does not list anything robots disallows", () => {
    // A sitemap that advertises a blocked URL is a contradiction; Search Console reports it
    // as an error and the URL is neither crawled nor trusted.
    for (const e of entries) {
      const path = e.url.slice(SITE_URL.length) || "/";
      for (const blocked of DISALLOWED) {
        expect(path === blocked || path.startsWith(blocked)).toBe(false);
      }
    }
  });

  it("leads with the home page, spelled the same way its canonical is", () => {
    // Search Console reported a duplicate because the sitemap said ".../" while the page's
    // own canonical said "..." — same page, two strings.
    expect(entries[0].url).toBe(SITE_URL);
    expect(entries[0].url.endsWith("/")).toBe(false);
    expect(entries[0].priority).toBe(1);
  });

  it("excludes the signed-in product and the admin screens", () => {
    const paths = entries.map((e) => e.url);
    for (const p of ["/app", "/studio", "/account", "/early-access/admin"]) {
      expect(paths).not.toContain(url(p));
    }
  });
});

describe("per-page metadata", () => {
  // Titles and descriptions are what a search result shows. Two pages sharing either is the
  // state this site was actually in — every page inherited the root title — so it is worth
  // asserting rather than eyeballing.
  async function collect() {
    const [root, ea, creators, privacy, terms, dev, mac, devDocs, check, tools, crawlers, llms, schema, serp, research, linkPreview, robotsGen, compare, versus, badge, report, lost] = await Promise.all([
      import("@/app/layout"),
      import("@/app/early-access/layout"),
      import("@/app/creators/page"),
      import("@/app/privacy/page"),
      import("@/app/terms/page"),
      import("@/app/developers/page"),
      import("@/app/mac/page"),
      import("@/app/developers/docs/page"),
      import("@/app/check/page"),
      import("@/app/tools/page"),
      import("@/app/tools/ai-crawler-checker/page"),
      import("@/app/tools/llms-txt-generator/page"),
      import("@/app/tools/schema-markup-generator/page"),
      import("@/app/tools/serp-preview/page"),
      import("@/app/research/ai-crawlers-india/page"),
      import("@/app/tools/link-preview-checker/page"),
      import("@/app/tools/robots-txt-generator/page"),
      import("@/app/compare/page"),
      import("@/app/tools/compare-websites/page"),
      import("@/app/tools/website-badge/page"),
      import("@/app/ai-report/page"),
      import("@/app/lost-sales/page"),
    ]);
    const title = (m: { title?: unknown }) =>
      typeof m.title === "string" ? m.title : String((m.title as { default?: string })?.default ?? "");
    return [
      { path: "/", title: title(root.metadata), meta: root.metadata },
      { path: "/early-access", title: title(ea.metadata), meta: ea.metadata },
      { path: "/creators", title: title(creators.metadata), meta: creators.metadata },
      { path: "/privacy", title: title(privacy.metadata), meta: privacy.metadata },
      { path: "/compare", title: title(compare.metadata), meta: compare.metadata },
      { path: "/terms", title: title(terms.metadata), meta: terms.metadata },
      { path: "/developers", title: title(dev.metadata), meta: dev.metadata },
      { path: "/mac", title: title(mac.metadata), meta: mac.metadata },
      { path: "/lost-sales", title: title(lost.metadata), meta: lost.metadata },
      { path: "/ai-report", title: title(report.metadata), meta: report.metadata },
      { path: "/developers/docs", title: title(devDocs.metadata), meta: devDocs.metadata },
      { path: "/check", title: title(check.metadata), meta: check.metadata },
      { path: "/tools", title: title(tools.metadata), meta: tools.metadata },
      { path: "/tools/ai-crawler-checker", title: title(crawlers.metadata), meta: crawlers.metadata },
      { path: "/tools/llms-txt-generator", title: title(llms.metadata), meta: llms.metadata },
      { path: "/tools/schema-markup-generator", title: title(schema.metadata), meta: schema.metadata },
      { path: "/tools/serp-preview", title: title(serp.metadata), meta: serp.metadata },
      { path: "/research/ai-crawlers-india", title: title(research.metadata), meta: research.metadata },
      { path: "/tools/link-preview-checker", title: title(linkPreview.metadata), meta: linkPreview.metadata },
      { path: "/tools/robots-txt-generator", title: title(robotsGen.metadata), meta: robotsGen.metadata },
      { path: "/tools/compare-websites", title: title(versus.metadata), meta: versus.metadata },
      { path: "/tools/website-badge", title: title(badge.metadata), meta: badge.metadata },
    ];
  }

  it("covers every statically-declared public route", async () => {
    // Guides are generated from lib/guides.ts by generateMetadata rather than declared in a
    // page file, so they are asserted in tests/guides-seo.test.ts instead of collected here.
    const pages = await collect();
    expect(pages.map((p) => p.path).sort()).toEqual(
      PUBLIC_ROUTES.map((r) => r.path).filter((p) => p !== "/guides").sort(),
    );
  }, 20_000);   // the first to load all twenty pages, which takes a while on a busy computer

  it("gives every page a unique title", async () => {
    const titles = (await collect()).map((p) => p.title);
    expect(titles.every((t) => t.length > 0)).toBe(true);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("gives every page a unique description", async () => {
    const descs = (await collect()).map((p) => String(p.meta.description ?? ""));
    expect(descs.every((d) => d.length > 0)).toBe(true);
    expect(new Set(descs).size).toBe(descs.length);
  });

  it("gives every page a canonical pointing at itself", async () => {
    for (const p of await collect()) {
      expect(p.meta.alternates?.canonical).toBe(p.path);
    }
  });

  it("does not repeat the brand, which the title template already appends", async () => {
    // "Privacy Policy — Populr" + template = "Privacy Policy — Populr — Populr".
    for (const p of await collect()) {
      if (p.path === "/") continue;   // the root default is a full title, not a template arg
      expect(p.title).not.toMatch(/Populr/);
    }
  });
});

describe("the home page in other languages", () => {
  // Google ignores hreflang that isn't reciprocal: if /fr names / but / doesn't name /fr,
  // neither annotation counts. These pin both directions and the sitemap's copy of the set.

  it("every language version is in the sitemap, naming all the others", () => {
    const entries = sitemap();
    const set = homeAlternates();
    for (const l of LANDING_LOCALES) {
      const e = entries.find((x) => x.url === url(`/${l}`));
      expect(e, l).toBeTruthy();
      expect(Object.keys(e!.alternates?.languages ?? {}).sort(), l).toEqual(Object.keys(set).sort());
    }
  });

  it("the English home names every language version back, with itself as x-default", async () => {
    const { metadata } = await import("@/app/layout");
    const langs = (metadata.alternates?.languages ?? {}) as Record<string, string>;
    for (const l of LANDING_LOCALES) expect(langs[LANDING[l].hreflang], l).toBe(`/${l}`);
    expect(langs["x-default"]).toBe("/");
  });

  it("each version is canonical to itself and lists the same set", async () => {
    const { generateMetadata } = await import("@/app/[locale]/page");
    for (const l of LANDING_LOCALES) {
      const m = await generateMetadata({ params: Promise.resolve({ locale: l }) });
      expect(m.alternates?.canonical, l).toBe(`/${l}`);
      expect(m.alternates?.languages, l).toEqual(homeAlternates());
    }
  });

  it("every version carries the same structure, so none is a thin copy", () => {
    const en = LANDING.fr;
    for (const l of LANDING_LOCALES) {
      const c = LANDING[l];
      expect(c.steps, l).toHaveLength(en.steps.length);
      expect(c.faq.length, l).toBeGreaterThanOrEqual(3);
      expect(c.description.length, l).toBeGreaterThan(100);
      expect(c.description.length, l).toBeLessThanOrEqual(175);
    }
  });

  it("only offers languages the product can write in", async () => {
    const { LANGUAGE_CODES } = await import("@/lib/i18n/languages");
    for (const l of LANDING_LOCALES) {
      expect(LANGUAGE_CODES.some((code) => code.startsWith(`${l}-`)), l).toBe(true);
    }
  });
});

describe("/worked stays out of results", () => {
  // It renders the signed-in workspace's own outcomes, so a crawler — always logged out —
  // got a back link, "Loading…" and an empty table, listed in the sitemap as proof.

  it("is not a public route, so neither the sitemap nor llms.txt lists it", () => {
    expect(PUBLIC_ROUTES.map((r) => r.path)).not.toContain("/worked");
  });

  it("carries noindex", async () => {
    const { metadata } = await import("@/app/worked/layout");
    expect((metadata.robots as { index?: boolean })?.index).toBe(false);
  });

  it("is NOT disallowed in robots, or the noindex could never be read", () => {
    // The tempting fix is wrong. A disallowed URL is not fetched, so its noindex is never
    // seen, and a page with inbound links can stay in results as a bare URL indefinitely.
    expect(DISALLOWED.some((d) => d === "/worked" || d === "/worked/")).toBe(false);
  });
});

describe("canonical host", () => {
  it("is www, matching what the domain actually serves", () => {
    // This test previously asserted non-www, and was wrong for weeks — Vercel serves www and
    // 308s non-www to it. Nothing broke only because APP_URL overrides CANONICAL_HOST in
    // production, so the wrong value sat behind a variable that happened to be set.
    //
    // A green test guarding an incorrect default is worse than no test: it makes the bug
    // look deliberate, and the next person to notice assumes it was considered.
    expect(CANONICAL_HOST).toBe("https://www.trypopulr.in");
  });

  // Regression guard for a real outage. A www -> non-www redirect used to live in
  // next.config.ts while Vercel's primary domain redirected non-www -> www. The two pointed
  // at each other and every URL on the site bounced until the browser gave up.
  //
  // Host and protocol redirects belong to the platform, which sees the request first and is
  // the only place that knows the whole domain setup. The app must not have an opinion.
  it("does not redirect on host or protocol from the app", async () => {
    const { default: config } = await import("../next.config");
    const redirects = await config.redirects!();
    for (const r of redirects) {
      for (const h of r.has ?? []) {
        expect(h.type, `redirect on ${r.source} matches host — that is the platform's job`).not.toBe("host");
        expect(h.key, `redirect on ${r.source} matches protocol — that is the platform's job`).not.toBe("x-forwarded-proto");
      }
      // Nothing here should send traffic to another origin either.
      expect(r.destination.startsWith("http")).toBe(false);
    }
  });

  it("still redirects the legacy content paths", async () => {
    const { default: config } = await import("../next.config");
    const redirects = await config.redirects!();
    const sources = redirects.map((r) => r.source);
    expect(sources).toContain("/privacy-policy");
    expect(sources).toContain("/terms-of-service");
  });
});

describe("robots", () => {
  const r = robots();
  const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;

  it("points at the sitemap on the canonical host", () => {
    expect(r.sitemap).toBe(url("/sitemap.xml"));
  });

  it("allows the public site", () => {
    expect(rule.allow).toBe("/");
    expect(rule.userAgent).toBe("*");
  });

  it("blocks the API and every signed-in surface", () => {
    const disallow = rule.disallow as string[];
    for (const p of ["/api/", "/app", "/studio", "/account", "/early-access/admin"]) {
      expect(disallow).toContain(p);
    }
  });

  it("agrees with the host used for canonicals", () => {
    expect(r.host).toBe(SITE_URL);
  });
});
