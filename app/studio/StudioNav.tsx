"use client";
import { usePathname } from "next/navigation";
import { Logo } from "@/app/components/home/Mark";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SHOW_CONTENT_ENGINE } from "@/lib/flags";
import { loadLocal } from "@/lib/store";

// Named after what you want rather than what runs. "Market Intelligence", "Learning Engine" and
// "Creative Studio" are what the subsystems are called in the code, and every one of them made
// the reader translate before they could choose.
//
// Grouped by the order the work happens in: make it, publish it, see how it did. What you set
// once sits at the bottom, out of the way of what you do every day. What most people don't need
// in their first week is under "More", which opens by itself when you are on one of its pages:
// fourteen places at once is a map, and a new customer came for one thing.

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="17" height="17" {...stroke} aria-hidden="true">{children}</svg>
);

type Item = { href: string; label: string; icon: ReactNode; match?: (p: string) => boolean };

const DAY: Item[] = [
  {
    href: "/app", label: "Home",
    icon: svg(<><path d="M4 11l8-6 8 6" /><path d="M6 10v9h12v-9" /></>),
  },
  {
    href: "/app/chat", label: "Chat",
    icon: svg(<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />),
  },
  {
    // Outside the studio: the agents get the whole screen.
    href: "/app/live", label: "Watch them work",
    icon: svg(<><rect x="3.5" y="4" width="7" height="7" rx="1.8" /><rect x="13.5" y="4" width="7" height="7" rx="1.8" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.8" /><path d="M14 14l7 2.6-3 1.2-1.3 3z" /></>),
  },
  {
    href: "/studio/learning", label: "Results",
    icon: svg(<><path d="M4 19V5M4 19h16" /><path d="M8 16l4-6 3 3 5-7" /></>),
    // Opportunities and performance are both "how is it going", so they live together.
    match: (p) => p === "/studio/learning" || p === "/studio/market" || p === "/worked",
  },
];

const MAKE: Item[] = [
  // Create only appears when there is something behind it. A nav item that redirects to the
  // page you came from is worse than one that isn't there.
  ...(SHOW_CONTENT_ENGINE ? [{
    href: "/studio", label: "Create",
    icon: svg(<><path d="M4 20l1.2-4.2L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.2 18.8 4 20z" /><path d="M14.5 6.5l3 3" /></>),
    // images and motion are absent: both routes redirect to /studio/create, and a nav item
    // that highlights for a page you are bounced off is worse than no nav item.
    match: (p: string) => p === "/studio" || /^\/studio\/(create|documents|ads|videos|blitz|library)$/.test(p),
  }, {
    href: "/studio/ugc", label: "UGC studio",
    icon: svg(<><rect x="6.5" y="3" width="11" height="18" rx="2.6" /><path d="M10.5 9.4v5.2l4-2.6z" /></>),
  },
  {
    href: "/studio/creators", label: "Creators",
    icon: svg(<><circle cx="12" cy="8.2" r="3.7" /><path d="M5 20c.6-3.7 3.4-5.7 7-5.7s6.4 2 7 5.7" /></>),
  }] : []),
];

const PUBLISH: Item[] = [
  {
    href: "/studio/social", label: "Publishing",
    icon: svg(<><rect x="3" y="4.5" width="18" height="16" rx="2.5" /><path d="M3 9h18M8 2.5v4M16 2.5v4" /></>),
    match: (p) => p === "/studio/social" || p === "/studio/publishing",
  },
  {
    href: "/studio/outreach", label: "Cold email",
    icon: svg(<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M4 7.4l8 5.8 8-5.8" /></>),
  },
];

const SET_UP: Item[] = [
  {
    href: "/studio/integrations", label: "Settings",
    icon: svg(<><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.7 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.09a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z" /></>),
    match: (p) => p === "/studio/integrations" || p === "/studio/jobs",
  },
  {
    href: "/account", label: "Billing",
    icon: svg(<><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h3" /></>),
  },
];

const MORE: Item[] = [
  {
    // First, and deliberately outside /studio: the whole point is that a founder can read
    // this and stop, without entering the workspace at all.
    href: "/tomorrow", label: "Tomorrow",
    icon: svg(<><rect x="3" y="4.5" width="18" height="16" rx="2.5" /><path d="M3 9.5h18" /><path d="M12 13v4M10 15h4" /></>),
  },
  {
    // A launch plan and the agents' work on it, step by step.
    href: "/studio/launch", label: "Launch",
    icon: svg(<><path d="M5 19c1-4 3-7 7-11l4-4 4 4-4 4c-4 4-7 6-11 7z" /><path d="M9 15l-2 2" /></>),
  },
  {
    href: "/studio/intelligence", label: "Intelligence",
    icon: svg(<><path d="M12 3a6 6 0 0 0-3.6 10.8V17h7.2v-3.2A6 6 0 0 0 12 3z" /><path d="M9.6 20h4.8" /></>),
  },
  {
    // The nine agents and what they each did today, across the workspace. "Team" used to
    // open the launch workspace below, while the dashboard's "team" link opened this — two
    // destinations under one name. Now there is one Team, and the launch workspace is
    // called what it is.
    href: "/app/team", label: "Team",
    icon: svg(<><circle cx="9" cy="8" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 5.5a3 3 0 0 1 0 5.6" /><path d="M17.5 19a5.5 5.5 0 0 0-2-4.2" /></>),
  },
  {
    // Before Settings, because it is a decision about the business rather than about the
    // software — and because the language it holds governs unattended publishing.
    href: "/studio/preferences", label: "Preferences",
    icon: svg(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z" /></>),
  },
];

const GROUPS = [
  { label: null, items: DAY }, { label: "Make", items: MAKE }, { label: "Publish", items: PUBLISH }, { label: null, items: SET_UP },
].filter((g) => g.items.length);
const NAV = [...GROUPS.flatMap((g) => g.items), ...MORE];

/** Whose marketing this is. Read after the page loads: the server doesn't know. */
function Workspace() {
  const [who, setWho] = useState<{ name: string; site: string } | null>(null);
  useEffect(() => {
    const s = loadLocal(), site = (s?.url ?? "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");
    if (site) setWho({ name: s?.profile?.name || site, site });
  }, []);
  return (
    <Link href="/app" className="st-who">
      <span className="st-who-ic" aria-hidden="true">{who ? [...who.name][0]?.toUpperCase() : svg(<path d="M12 6v12M6 12h12" />)}</span>
      <span className="st-who-t"><b>{who?.name ?? "Add your website"}</b><small>{who?.site ?? "So it knows your business"}</small></span>
    </Link>
  );
}

/** Who is signed in, or the way in. Empty until the server answers, so it never says the wrong one. */
function You({ path }: { path: string }) {
  const [me, setMe] = useState<{ user: { email: string } | null; accountsEnabled: boolean } | null>(null);
  useEffect(() => { fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json()).then(setMe).catch(() => {}); }, []);
  if (!me || (!me.user && !me.accountsEnabled)) return null;
  if (me.user) return <Link href="/account" className="st-you" title={me.user.email}>{me.user.email}</Link>;
  const back = `next=${encodeURIComponent(path)}`;
  return (
    <div className="st-in">
      <a href={`/app?signin=1&${back}`}>Log in</a>
      <a href={`/app?signup=1&${back}`} className="st-in-go">Sign up</a>
    </div>
  );
}

function NavLink({ item, path }: { item: Item; path: string }) {
  const active = item.match ? item.match(path) : path === item.href;
  return (
    <Link href={item.href} className={"st-link" + (active ? " on" : "")} aria-current={active ? "page" : undefined}>
      <span className="st-link-ic">{item.icon}</span>
      <span className="st-link-label">{item.label}</span>
    </Link>
  );
}

export default function StudioNav() {
  const path = usePathname();
  /**
   * Mobile only.
   *
   * The rail used to become a horizontally scrolling strip below 900px — 731px of links in
   * a 375px viewport, with the scrollbar hidden. Half the product (Team, Intelligence,
   * Results, Settings) was reachable only by guessing that the row scrolled. A menu bar
   * shows where you are and puts everything one tap away instead.
   *
   * Desktop is untouched: the vertical rail is unchanged above 900px, and this state is
   * simply never used there.
   */
  const [open, setOpen] = useState(false);

  // Close on navigation — without this the sheet stays open over the page you just opened.
  useEffect(() => { setOpen(false); }, [path]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const here = (i: Item) => (i.match ? i.match(path) : path === i.href);
  const current = NAV.find(here), inMore = MORE.some(here);

  return (
    <nav className={"st-nav" + (open ? " open" : "")} aria-label="Populr">
      <Link href="/app" className="st-brand">
        <Logo />
      </Link>

      {/* The mobile bar. Hidden on desktop by CSS, so the markup costs nothing there. */}
      <button
        type="button" className="st-menu-btn" aria-expanded={open} aria-controls="st-links"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="st-menu-where">{current?.label ?? "Menu"}</span>
        <span className="st-menu-ic" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="16" height="16" {...stroke}>
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </span>
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
      </button>

      <div className="st-links" id="st-links">
        <Workspace />
        {GROUPS.map((g, n) => (
          <div key={g.label ?? n} className="st-group" role="group" aria-label={g.label ?? undefined}>
            {g.label && <p aria-hidden="true">{g.label}</p>}
            {g.items === SET_UP && (
              <details className="st-more" key={String(inMore)} open={inMore}>
                <summary className="st-link"><span className="st-link-ic">{svg(<path d="M7 10l5 5 5-5" />)}</span><span className="st-link-label">More</span></summary>
                {MORE.map((i) => <NavLink key={i.href} item={i} path={path} />)}
              </details>
            )}
            {g.items.map((i) => <NavLink key={i.href} item={i} path={path} />)}
            {g.items === SET_UP && <You path={path} />}
          </div>
        ))}
      </div>
    </nav>
  );
}
