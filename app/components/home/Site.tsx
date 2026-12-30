import type { ReactNode } from "react";
import Icon from "@/app/components/Icon";
import { SHOW_CONTENT_ENGINE } from "@/lib/flags";
import type { Silk } from "./cards";
import HomeNav, { type Tone } from "./HomeNav";
import Mark from "./Mark";
import "./site.css";

// The frame around every public page, so they are one site rather than several that share a name.

const NAV = [
  ...(SHOW_CONTENT_ENGINE ? [{ href: "/studio/ugc", label: "UGC studio" }, { href: "/creators", label: "Creators" }] : []),
  { href: "/check", label: "Free check" },
  { href: "/tools", label: "Free tools" },
  { href: "/guides", label: "Guides" },
  { href: "/developers", label: "Developers" },
  { href: "/#pricing", label: "Pricing" },
];

/** `first` is what lies under the bar before anyone scrolls: the light, or plain paper. */
export default function Site({ children, first = "light" }: { children: ReactNode; first?: Tone }) {
  return (
    <div className="hm">
      <HomeNav links={NAV} start="Sign up" first={first} account />
      {children}
      <Foot>
        {/* Every page here is linked from every page: Search Console reported the ones reachable
            only from the sitemap as crawled but not indexed, which is what an orphan earns. */}
        <nav aria-label="Footer">
          <a href="/#how">How it works</a>
          <a href="/guides">Guides</a>
          <a href="/check">Free SEO check</a>
          <a href="/tools">Free tools</a>
          <a href="/research/ai-crawlers-india">Research</a>
          <a href="/compare">Populr vs others</a>
          <a href="/developers">Developers</a>
          <a href="/lost-sales">Would an AI buy from you?</a>
          <a href="/ai-report">AI report for companies</a>
          <a href="/mac">Mac app</a>
          <a href="/early-access">Early access</a>
          <a href="/creators">For creators</a>
          <a href="mailto:team@trypopulr.in">Contact</a>
          <a href="/privacy">Privacy policy</a>
          <a href="/terms">Terms of service</a>
        </nav>
        <span className="hm-social">
          <a href="https://www.linkedin.com/company/trypopulr">LinkedIn</a>
          <a href="https://x.com/trypopulr">X</a>
        </span>
      </Foot>
    </div>
  );
}

export function Foot({ children }: { children: ReactNode }) {
  return (
    <footer className="hm-foot">
      <div className="hm-foot-in">{children}</div>
      <p className="hm-foot-word" aria-hidden="true">Populr</p>
    </footer>
  );
}

/** A page's header. `lift` leaves room for the page's first card to rest on the light. */
export function Band({ silk, title, sub, crumbs, lift, children }: {
  silk: Silk;
  title: ReactNode;
  sub?: ReactNode;
  crumbs?: { href?: string; label: string }[];
  lift?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="hm-band" data-silk={silk} data-tone="light" data-lift={lift || undefined}>
      {crumbs && (
        <nav aria-label="Breadcrumb" className="hm-crumbs">
          {crumbs.map((c, i) => (
            <span key={c.label}>
              {i > 0 && <span aria-hidden="true">/ </span>}
              {c.href ? <a href={c.href}>{c.label}</a> : <span aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <h1>{title}</h1>
      {sub && <p className="hm-band-sub">{sub}</p>}
      {children}
    </header>
  );
}

/** One card on the light, for pages that ask one thing: an invitation, a consent, a dead end. */
export function Door({ children, silk = "hero" }: { children: ReactNode; silk?: Silk }) {
  return (
    <div className="hm hm-door" data-silk={silk}>
      <a href="/" className="hm-brand" aria-label="Populr home"><Mark />Populr</a>
      <main className="hm-door-card">{children}</main>
    </div>
  );
}

/** The last thing on a page: one line, one or two buttons, on the light. */
export function End({ silk = "hero", title, sub, children }: { silk?: Silk; title: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <section className="hm-end" data-silk={silk}>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
      <div className="hm-acts-row">{children}</div>
    </section>
  );
}

export function Faq({ items, title = "FAQs" }: { items: readonly { q: string; a: string }[]; title?: string }) {
  return (
    <section id="faq" className="hm-part hm-measure">
      <h2>{title}</h2>
      <div className="hm-faq">
        {items.map((f) => (
          <details key={f.q}>
            <summary>{f.q}<Icon name="plus" size={16} /></summary>
            <p>{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** A row that leads to another page. */
export function Story({ href, silk, meta, title, sub }: { href: string; silk: Silk; meta?: ReactNode; title: string; sub: ReactNode }) {
  return (
    <a className="hm-story" href={href}>
      <span className="hm-story-art" data-silk={silk} aria-hidden="true"><Mark />Populr</span>
      <span className="hm-story-b">
        {meta && <span>{meta}</span>}
        <b>{title}</b>
        <span>{sub}</span>
        <i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg></i>
      </span>
    </a>
  );
}
