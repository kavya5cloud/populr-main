"use client";
import HomeHero from "./HomeHero";
import Mark, { Logo } from "@/app/components/home/Mark";
import LightField from "@/app/components/home/LightField";
import "@/app/components/home/site.css";
import "./dash.css";
import StudioNav from "@/app/studio/StudioNav";
import { boardForChat, feedFromBoard, isFix, pickToday } from "@/lib/work/pick";
import { DOC_KINDS } from "@/lib/work/docs-kinds";
import type { Board, Job, Work } from "@/lib/work/types";
import AccountConnections from "@/app/components/AccountConnections";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadLocal, loadState, saveState, workspaceId, type Saved, type Profile, type Draft, type ChatMsg, type ChatAction, type FeedEntry, type ChatAgentStep, type ChatSource } from "@/lib/store";
import { isResearchQuestion } from "@/lib/agents/live/intent";
import { CANNOT_DO } from "@/lib/launch/command";
import VoiceCall, { unlockedPlayer } from "./VoiceCall";
import { carryColdEmail } from "@/app/studio/outreach/handoff";
import { EmailsDue } from "@/app/studio/outreach/EmailsDue";
import { CHANNEL_LABELS, formatWindowLabel, channelSchedule, type PublishChannel } from "@/lib/publish-times";
import { matchGscSite, displaySite } from "@/lib/gsc-match";
import { fetchPushStatus, subscribePush, unsubscribePush, type PushStatus } from "@/lib/push-client";
import { AIProcessing } from "@/app/components/ai-processing";
import { extractJson, LlmJsonError } from "@/lib/llm-json";
import { isContentEnginePath, SHOW_CONTENT_ENGINE } from "@/lib/flags";
import Icon from "@/app/components/Icon";
import FirstLook from "./_components/FirstLook";
import Today, { SiteScore } from "./_components/Today";
import Piece from "./_components/Piece";
import SaveToWordPress from "./_components/SaveToWordPress";
import ReadBack from "./_components/ReadBack";
import DashboardSkeleton from "./_components/DashboardSkeleton";
import SeoAudit from "./_components/SeoAudit";
import SeoAutopilot, { AutopilotNudge } from "./_components/SeoAutopilot";
import EditorAccess from "./_components/EditorAccess";
import Section from "@/app/components/Section";
import DocSkeleton from "@/app/components/DocSkeleton";
import { ai, askServer, hostOf, PLAN_REFUSED, type AiError } from "./_lib/ai";
import { SOURCES, SOURCE_LABEL, canonicalSource, type SourceType } from "./_lib/sources";
import { arrivalFor } from "./_lib/arrival";
import { logRecBatch, logRecEvent } from "./_lib/telemetry";
import { trialSnapshot } from "./_lib/trial";
import { PRICE, TRIAL_DAYS } from "@/lib/billing/plans";
import type { PlanSnapshot } from "@/lib/billing/meter";
import { AGENTS, DOCS, normalizeProfile, realCompetitors } from "./_lib/catalog";
import { Chart } from "./_components/Chart";
import { AuthModal } from "./_components/AuthModal";
import { DEFAULT_NEXT, safeNext } from "@/lib/auth-next";



/* ---------- component ---------- */
/** Where the user was heading before we asked them to sign in / paste their site. */
const NEXT_KEY = "populr:next";
/** The job a visitor pressed when they were asked for an account. It is written once they have one. */
const JOB_KEY = "populr:job";
/** Whether there is something to check by hand. That goes above the piece; "it was checked" goes below. */
const needsEye = (w: Omit<Work, "text" | "paste">) => w.confirm.length > 0 || Boolean(w.unchecked);
/** By title too: ids repeat from one business to the next, and they may log in to another one. */
const jobKey = (j: Job) => `${j.id}|${j.title}`;
/** Set while this browser has a plan and no account, so coming back doesn't flash the dashboard. */
const LOOK_KEY = "populr:look";
/** They have had their free one. The server decides; this only saves them a wait to be told. */
const TRIED_KEY = "populr:tried";

/**
 * Only internal product paths. A `next` value arrives from the URL, so it is untrusted:
 * reject protocol-relative URLs (which leave the origin), traversal segments (which
 * resolve somewhere other than where they read), and anything outside /studio and /app.
 */
function isSafeNext(v: string): boolean {
  if (v.startsWith("//") || v.includes("..") || v.includes("\\")) return false;
  if (!/^\/(studio|app)(\/|$|\?)/.test(v)) return false;
  // A saved link or an old bookmark can still carry a content-engine destination. Sending
  // someone through sign-in only to bounce them off the far end is worse than ignoring the
  // hint and landing them on the dashboard.
  return !isContentEnginePath(v.split("?")[0]);
}

export default function AppPage() {
  const [entered, setEntered] = useState(false);
  // Voice calls with the CMO. The button appears only when the server can actually do
  // speech, so nobody taps "Call" to be told it isn't set up.
  const [voiceReady, setVoiceReady] = useState(false);
  const [calling, setCalling] = useState(false);
  const callPlayer = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    fetch("/api/voice/turn").then((r) => r.json()).then((d) => setVoiceReady(!!d?.available)).catch(() => {});
  }, []);
  // True until the saved workspace has been read. Without it the first paint has to guess
  // which screen someone is on, and it guesses "new visitor" for every returning one.
  const [hydrating, setHydrating] = useState(true);
  const [cloud, setCloud] = useState(false);
  const [url, setUrl] = useState("");
  const [inputUrl, setInputUrl] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [competitors, setCompetitors] = useState<{ n: string; c: string }[]>([]);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [feed, setFeed] = useState<Record<string, FeedEntry>>({});
  const [feedAt, setFeedAt] = useState<number | undefined>(undefined);
  /** What the agents found on the site, and when. `feed` is the same thing in its older shape. */
  const [board, setBoard] = useState<Board | null>(null);
  const [reading, setReading] = useState(false);
  const [boardError, setBoardError] = useState("");
  const [docCache, setDocCache] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"overview" | "seo">("overview");
  const [range, setRange] = useState<"7d" | "30d">("7d");
  const [gscSite, setGscSite] = useState<string>("");
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [doc, setDoc] = useState<{ title: string; body: string; loading?: boolean; /** Set when it was read back against the site. */ checked?: Omit<Work, "text" | "paste">; paste?: string; /** Who wrote it, so it can be drawn the way it will look. */ agent?: string } | null>(null);
  // Real AI-search visibility. Null means "never checked" — which the panel says out loud,
  // because "not checked" and "checked, you were not named" are opposite facts and the old
  // hardcoded version could express neither.
  const [geo, setGeo] = useState<{ summary: string; items: [string, string][]; engine: string; checkedAt: number } | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [demo, setDemo] = useState(false);
  const [progress, setProgress] = useState<number>(-1);
  const [busyItem, setBusyItem] = useState<string>("");
  const [recIds, setRecIds] = useState<Record<string, string>>({});
  const [source, setSource] = useState<SourceType>("website");
  const [sourceDesc, setSourceDesc] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [busyAction, setBusyAction] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [chatMode, setChatMode] = useState<"strategy" | "copy">("strategy");
  const [authUser, setAuthUser] = useState<string | null>(null);
  const [accountsEnabled, setAccountsEnabled] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authStart, setAuthStart] = useState<{ mode: "login" | "signup"; next?: string }>({ mode: "login" });
  const openAuth = (mode: "login" | "signup") => { setAuthStart({ mode }); setAuthOpen(true); };
  const [trial, setTrial] = useState<{ active: boolean; daysLeft: number; endsAt: string } | null>(null);
  const [plan, setPlan] = useState<PlanSnapshot | null>(null);
  const [payment, setPayment] = useState<"waiting" | "late" | "done" | null>(null);
  const [planStripHidden, setPlanStripHidden] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [wasLooking, setWasLooking] = useState(false);
  const [tried, setTried] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [mtab, setMtab] = useState<"company" | "analytics" | "agents" | "chat">("agents");
  const [gsc, setGsc] = useState<{ configured: boolean; connected: boolean; sites: string[] }>({ configured: false, connected: false, sites: [] });
  const [gscError, setGscError] = useState<string | null>(null);
  const [verifyPopup, setVerifyPopup] = useState(false);
  const verifyShownRef = useRef(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [resuming, setResuming] = useState<string | null>(null);
  /** Sent here with a site while the saved workspace is still being read. */
  const [arriving, setArriving] = useState(false);
  /** The saved workspace has been read, from this browser and from the account. */
  const [settled, setSettled] = useState(false);
  /** A different site typed on the home page, waiting for "yes, start over". */
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  const [startError, setStartError] = useState("");
  /** Their page can't be opened, so ask what they do instead. */
  const [askWhat, setAskWhat] = useState(false);
  const [gscData, setGscData] = useState<null | {
    site: string; impressions: string; clicks: string; ctr: string; position: string;
    deltas: { impressions: string; clicks: string; ctr: string; position: string };
    series: { labels: string[]; impressions: number[]; clicks: number[] };
    queries: { pos: string; query: string; trend: string; clicks?: number; ctr?: string }[];
    pages: { page: string; impressions: number; clicks: number; ctr: string; position: string }[];
    hourClicks: { hour: number; clicks: number }[];
  }>(null);

  const chatBodyRef = useRef<HTMLDivElement>(null);
  const hydrated = useRef(false);

  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2600); };
  // Surface WHY it failed. A model that replies without JSON (or gets cut off) used to
  // surface as the useless "Unexpected end of JSON input" — now it says so plainly.
  const aiErrorText = (err: unknown) => {
    if (err instanceof LlmJsonError) {
      return err.reason === "no_json"
        ? "the site couldn't be read cleanly — try again, or use a different URL"
        : "the response was cut short — try again";
    }
    return err instanceof Error ? err.message : String(err);
  };
  const liveTrial = useMemo(() => trialSnapshot(trial, nowTick), [trial, nowTick]);

  useEffect(() => {
    const tick = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("cosmos.chatMode");
      if (stored === "copy" || stored === "strategy") setChatMode(stored);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("cosmos.chatMode", chatMode);
    } catch {}
  }, [chatMode]);

  /* ---- hydrate from persistence on mount ---- */
  //
  // Local first, and synchronously, before anything is awaited.
  //
  // This used to await loadState(), which fetches /api/state — so every mount, including
  // pressing back, rendered "What are we growing?" until the network answered and then
  // snapped to the dashboard. On a phone that is the two seconds of the wrong screen someone
  // reported. localStorage already holds the same workspace and reads instantly, so the
  // branch is decided from that and the cloud copy reconciles behind it.
  useEffect(() => {
    const apply = (saved: Saved) => {
      setUrl(saved.url); setProfile(saved.profile);
      setCompetitors(saved.competitors || []); setChat(saved.chat || []);
      setDrafts(saved.drafts || []); setFeed(saved.feed || {}); setFeedAt(saved.feedAt);
      setDocCache(saved.docs || {});
      setBoard(saved.board || null);
      setGscSite(saved.gscSite || "");
      setRecIds(saved.recIds || {});
      setEntered(true);
    };

    const local = loadLocal();
    try { setWasLooking(localStorage.getItem(LOOK_KEY) === "1"); setTried(localStorage.getItem(TRIED_KEY) === "1"); } catch { /* private mode */ }
    if (local?.profile) apply(local);
    // Someone sent here by the home page sees their dashboard taking shape, not a second form
    // asking for the address they just typed.
    else if (new URLSearchParams(window.location.search).get("url")) setArriving(true);
    // Whether there is a workspace is now known, so a branch can be chosen without guessing.
    setHydrating(false);

    (async () => {
      const { saved, cloud } = await loadState();
      setCloud(cloud);
      if (saved?.profile) apply(saved);
      hydrated.current = true;
    })().catch(() => {}).finally(() => setSettled(true));
  }, []);

  /* ---- auth status ---- */
  // Arriving from the home page hero, which submits ?url=.
  //
  // Fill the field and start in one go, so the handoff does not ask anyone to type the same
  // address twice. Runs once: the ref guards against a re-render restarting it, and the
  // parameter is stripped from the address bar so a refresh cannot re-run a generation
  // nobody asked for a second time.
  //
  // Nothing happens until the saved workspace is known, local copy and account copy both.
  // This used to look at `entered` on the first render, before either had been applied, so a
  // person with a workspace had their chat replaced and one business's profile written over
  // another's address. Now: same site opens it, a different site asks first.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!settled || autoStarted.current) return;
    const incoming = new URLSearchParams(window.location.search).get("url")?.trim();
    if (!incoming) return;
    autoStarted.current = true;

    const clean = new URL(window.location.href);
    clean.searchParams.delete("url");
    window.history.replaceState({}, "", clean.toString());

    const move = arrivalFor(incoming, entered ? url : null);
    // On a phone the dashboard is one column at a time, and this is the one they came for.
    setMtab("agents");
    if (move.kind === "start") {
      setInputUrl(incoming);
      fetch("/api/growth/start", { method: "POST", keepalive: true }).catch(() => {});
      void analyze(incoming);
    } else if (move.kind === "ask") setSwitchTo(move.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, entered, url]);

  const loadMe = useCallback(async () => {
    const d = await fetch("/api/auth/me").then((r) => r.json());
    setAuthUser(d.user?.email || null); setAccountsEnabled(!!d.accountsEnabled); setTrial(d.trial || null); setPlan(d.plan || null);
    return d as { plan?: PlanSnapshot };
  }, []);

  useEffect(() => {
    loadMe().catch(() => {}).finally(() => setAuthReady(true));
  }, [loadMe]);

  // /app?signin=1 and /app?signup=1 are how every menu and the billing buttons ask for an
  // account. `next` is where the person was going: signing in brings them back to this same
  // address, now with an account, and this sends them on.
  useEffect(() => {
    if (!authReady) return;
    const q = new URLSearchParams(window.location.search);
    const mode = q.has("signup") ? "signup" : q.has("signin") ? "login" : null;
    if (!mode) return;
    const to = q.get("next") ? safeNext(q.get("next")) : DEFAULT_NEXT;
    if (authUser) {
      if (to !== DEFAULT_NEXT) { window.location.replace(to); return; }
      for (const k of ["signin", "signup", "next"]) q.delete(k);
      window.history.replaceState({}, "", `/app${q.size ? `?${q}` : ""}`);
    } else if (accountsEnabled) {
      setAuthStart({ mode, next: to === DEFAULT_NEXT ? undefined : to });
      setAuthOpen(true);
    }
  }, [authReady, authUser, accountsEnabled]);

  // The server just refused an AI request, so what the screen says about the plan is out of
  // date. A visitor who has had their free look is asked to sign up, not shown an error.
  useEffect(() => {
    const onRefused = (e: Event) => {
      if ((e as CustomEvent<string>).detail === "sign_in_required") { setAuthStart({ mode: "signup" }); setAuthOpen(true); }
      loadMe().catch(() => {});
    };
    window.addEventListener(PLAN_REFUSED, onRefused);
    return () => window.removeEventListener(PLAN_REFUSED, onRefused);
  }, [loadMe]);

  // Back from checkout. Polar's confirmation arrives on its own schedule, usually seconds later
  // but not always, and it's the only proof of payment. Until it lands this account still reads
  // as unpaid, so someone who just paid must not be asked to subscribe again.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("subscribed")) return;
    setPayment("waiting");
    // Cleared only once there's an answer: taking it off the address straight away stops the
    // check for good if this effect runs twice, which React does in development.
    const finish = () => {
      clearInterval(poll);
      const clean = new URL(window.location.href);
      clean.searchParams.delete("subscribed");
      window.history.replaceState({}, "", clean.toString());
    };
    let tries = 0;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const poll = setInterval(async () => {
      tries++;
      const d = await loadMe().catch(() => null);
      if (d?.plan?.tier === "paid") {
        finish();
        setPayment("done");
        hide = setTimeout(() => setPayment(null), 6000);
      } else if (tries >= 8) {
        finish();
        setPayment("late");
      }
    }, 2000);
    return () => { clearInterval(poll); if (hide) clearTimeout(hide); };
  }, [loadMe]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    // clear the local workspace so the signed-out user can't keep using the account's data
    try { localStorage.removeItem("cosmos.state"); localStorage.removeItem("cosmos.nudgeDismissed"); } catch {}
    location.reload();
  }

  // Their plan is made and they have no account. They see all of it, and get one thing written.
  const looking = authReady && accountsEnabled && !authUser && entered;
  useEffect(() => {
    if (!authReady) return;
    try { if (looking) localStorage.setItem(LOOK_KEY, "1"); else localStorage.removeItem(LOOK_KEY); } catch { /* private mode */ }
  }, [authReady, looking]);

  // Once the workspace is genuinely usable — signed in where required, and a profile
  // exists — resume whatever the user originally clicked. Nothing is lost to the detour.
  useEffect(() => {
    if (!entered || !profile) return;
    if (accountsEnabled && !authUser) return;
    let target: string | null = null;
    try { target = sessionStorage.getItem(NEXT_KEY); } catch { target = null; }
    if (!target || !isSafeNext(target)) return;
    try { sessionStorage.removeItem(NEXT_KEY); } catch { /* ignore */ }
    setResuming(target);
    // A beat so the "brand understood" state is seen rather than flashing past.
    const timer = setTimeout(() => { window.location.assign(target!); }, 900);
    return () => clearTimeout(timer);
  }, [entered, profile, authUser, accountsEnabled]);

  /* ---- Google Search Console status (+ handle OAuth redirect) ---- */
  useEffect(() => {
    fetch("/api/google/status").then((r) => r.json()).then((g) => {
      setGsc(g);
      setGscError(null);
      if (g.connected && g.sites?.length && url) {
        const matched = matchGscSite(g.sites, url);
        if (matched) setGscSite(matched);
      }
    }).catch(() => {});
    const p = new URLSearchParams(window.location.search).get("gsc");
    if (p) {
      const msg: Record<string, string> = {
        connected: "Search Console connected",
        notconfigured: "Google isn't configured on the server yet",
        denied: "Connection cancelled",
        error: "Couldn't connect — try again",
        login: "Sign in first, then connect",
      };
      if (msg[p]) { setToast(msg[p]); setTimeout(() => setToast(""), 3000); }
      window.history.replaceState({}, "", "/app");
    }
    const qs = new URLSearchParams(window.location.search);
    const nxt = qs.get("next");
    if (nxt && !qs.has("signin") && !qs.has("signup") && isSafeNext(nxt)) {
      // Keep the user's intent across sign-in and website analysis. Only internal
      // product paths are accepted — a `next` from a URL is untrusted input.
      try { sessionStorage.setItem(NEXT_KEY, nxt); } catch { /* private mode */ }
    }
    const t = qs.get("tab");
    if (t === "agents" || t === "analytics" || t === "company" || t === "chat") setMtab(t);
  }, [authUser, url]);

  /* ---- one-time "site not verified" popup when connected but no verified property ---- */
  useEffect(() => {
    if (authUser && gsc.connected && gsc.sites.length === 0 && !verifyShownRef.current) {
      verifyShownRef.current = true;
      setVerifyPopup(true);
    }
  }, [authUser, gsc]);

  /* ---- push notification status ---- */
  useEffect(() => {
    if (!authUser) { setPushStatus(null); return; }
    fetchPushStatus().then(setPushStatus).catch(() => {});
  }, [authUser]);

  /* ---- pull real Search Console data when connected ---- */
  useEffect(() => {
    if (!gsc.connected || !gsc.sites.length) { setGscData(null); setGscError(null); return; }
    const site = (gscSite && gsc.sites.includes(gscSite) ? gscSite : null) || matchGscSite(gsc.sites, url) || gsc.sites[0];
    if (site && site !== gscSite) setGscSite(site);
    const q = new URLSearchParams({ site, range, url });
    fetch(`/api/google/data?${q}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) {
          setGscData(null);
          setGscError(d.error);
        } else {
          setGscData(d);
          setGscError(null);
        }
      })
      .catch((err) => {
        setGscData(null);
        setGscError(String(err).slice(0, 120));
      });
  }, [gsc, range, gscSite, url]);

  /* ---- persist whenever meaningful state changes ---- */
  useEffect(() => {
    if (!hydrated.current || !entered || !profile || demo) return;
    const s: Saved = { url, profile, competitors, chat, drafts, feed, feedAt, docs: docCache, board, gscSite, recIds };
    saveState(s);
  }, [url, profile, competitors, chat, drafts, feed, feedAt, docCache, board, entered, demo, gscSite, recIds]);

  useEffect(() => { chatBodyRef.current?.scrollTo(0, chatBodyRef.current.scrollHeight); }, [chat, typing]);

  /* ---- analyze ---- */
  // `override` exists for the home page handoff. Reading only state meant the caller had to
  // set it first and then wait a render for the closure to catch up — two effects and a ref
  // to sequence something that is really one action. Passing the value removes the ordering
  // problem rather than timing around it.
  const analyze = useCallback(async (override?: string) => {
    const raw = (override ?? inputUrl).trim();
    if (!raw) return;
    const { url: u, display } = canonicalSource(source, raw);
    setUrl(u); setProgress(0); setGscError(null); setGscSite(""); setRecIds({});
    setArriving(false); setStartError("");
    const bump = (n: number) => setProgress(n);
    let lastErr: unknown = null;
    try {
      bump(1);
      // Retry once so a single flaky response / malformed JSON doesn't drop the whole
      // analysis into demo mode (and then get saved).
      let p: Profile | null = null;
      // One request reads the site, runs the checks, describes the business and proposes the
      // day's work. It used to be three, and the one that proposed the work never saw the site.
      const site = source !== "gbp";
      let made: { board: Board; profile?: Record<string, unknown> } | null = null;
      if (site) {
        try {
          made = await askServer<{ board: Board; profile?: Record<string, unknown> }>("/api/agents/board", { url: u, profile: true, about: sourceDesc.trim() || undefined });
          const said = made.profile ? normalizeProfile(made.profile) as unknown as Profile : null;
          if (said?.name && said.oneLiner) p = { ...said, competitors: realCompetitors(said) };
        } catch (e) {
          lastErr = e;
          if ((e as AiError)?.code === "page_unreadable") { setAskWhat(true); throw e; }
          if (["sign_in_required", "plan_required", "free_limit", "free_one_site", "plan_limit"].includes((e as AiError)?.code ?? "")) throw e;
        }
      }
      for (let attempt = 0; attempt < 2 && !p; attempt++) {
        try {
          const subject = source === "website" ? `the website ${u}` : `the ${SOURCE_LABEL[source]} ${display} (${u})`;
          const srcNote = source === "website" ? "" : " Social pages expose limited content — infer carefully from what's available, never invent specifics.";
          const descLine = sourceDesc.trim() ? `\nThe owner describes the business as: "${sourceDesc.trim().slice(0, 300)}". Treat this as the primary source of truth.` : "";
          // `description` is asked for last and is allowed to go missing.
          //
          // It is a four-sentence field on the end of a seven-key object, so it is the part
          // that gets cut when a response runs long — and a truncated JSON object is not a
          // partial profile, it is a parse failure. One flaky generation therefore blanked
          // the competitor list and the overview together, which is the symptom that got
          // reported. normalizeProfile now drops a malformed field instead of losing the
          // object, and a missing overview is repaired by its own call below.
          //
          // Newly worth guarding: the default model thinks before it answers, so part of the
          // output budget is spent before the first character of JSON is written.
          const txt = await ai(
            `Analyze ${subject} using the page content above.${srcNote}${descLine}\nRespond ONLY with JSON, no markdown fences, no preamble:\n{"name":"company name","oneLiner":"what it does in one sentence","audience":"who buys it","positioning":"2-sentence positioning summary","competitors":["3-4 real competitor company names"],"voice":"3 adjectives for brand voice","description":"a 4-sentence company overview for a dashboard sidebar"}`,
            source === "gbp" ? undefined : u,
            // With their own line about the business there's something true to go on without it.
            { needPage: source === "website" && !sourceDesc.trim() },
          );
          p = normalizeProfile(extractJson<Profile>(txt));
        } catch (e) {
          lastErr = e;
          if ((e as AiError)?.code === "page_unreadable") { setAskWhat(true); break; }
          // Busy, and it says for how long: wait it out rather than spend the second try on
          // the same answer.
          const wait = (e as AiError)?.code === "rate_limited" ? (e as AiError).retryAfter ?? 0 : 0;
          if (attempt === 0 && wait > 0 && wait <= 60) await new Promise((r) => setTimeout(r, wait * 1000 + 500));
        }
      }
      if (!p) throw lastErr || new Error("profile_failed");
      bump(3);
      setProfile(p);
      const comps = (p.competitors || []).slice(0, 4).map((n, i) => ({ n, c: ["#E86A3A", "#5A8DE8", "#E8843A", "#9A6AE8"][i % 4] }));
      setCompetitors(comps);

      // Repair the overview only if it did not survive. Usually it does, and this costs
      // nothing; when it does not, one extra call beats a panel reading "—". Failing here
      // costs the overview alone — profile, competitors and feed are already set above, and
      // positioning stands in meanwhile.
      if (!p.description) {
        const brandForDesc = p.name;
        ai(`Write a four-sentence company overview of ${brandForDesc} for a dashboard sidebar, grounded in the page content above. What they sell, who buys it, and what makes them different. Plain prose, no headings, no bullets, no preamble. Never invent statistics, funding, headcount or customer names.`,
           source === "gbp" ? undefined : u)
          .then((desc) => {
            const clean = (desc || "").trim();
            if (clean) setProfile((prev) => (prev ? { ...prev, description: clean } : prev));
          })
          .catch(() => {});   // positioning already covers this slot
      }
      const found = made?.board ?? null;
      const finalFeed = found ? feedFromBoard(found) : {};
      setBoard(found); setBoardError("");
      setFeed(finalFeed);
      setFeedAt(Date.now());
      logRecBatch(u, p, finalFeed).then((ids) => { if (Object.keys(ids).length) setRecIds(ids); });
      setDocCache({});
      const start = found ? pickToday(found.jobs)[0] : undefined;
      setChat([{ who: "ai", text: [
        found?.pages.length ? `I read ${found.pages.length} ${found.pages.length === 1 ? "page" : "pages"} of ${found.domain} and ran ${found.checks.length} checks. It scores ${found.score} out of 100.` : `I've noted what you told me about ${p.name || hostOf(u)}.`,
        start ? `I'd start with this: ${start.title}.` : "",
        "Ask me anything about it.",
      ].filter(Boolean).join(" ") }]);
      bump(5); setDemo(false); setEntered(true);
    } catch (e) {
      setProgress(-1);
      setDemo(false);
      // On the start screen, beside the address: a toast is only drawn on the dashboard, so
      // this used to put someone back at an empty form with no reason given.
      const why = aiErrorText(e ?? lastErr).slice(0, 180);
      setStartError((e as AiError)?.code ? why : `${display} couldn't be read: ${why}`);
    }
  }, [inputUrl, source, sourceDesc]);

  /* ---- the board ---- */
  const readAgain = useCallback(async () => {
    if (!url) return;
    setReading(true); setBoardError("");
    try {
      // What they've already had, so tomorrow isn't today again.
      const had = (board?.jobs ?? []).filter((j) => j.quote).map((j) => j.title);
      const d = await askServer<{ board: Board }>("/api/agents/board", { url, avoid: board && Date.now() - board.at > 3_600_000 ? had : [], about: profile?.description || profile?.oneLiner });
      const next = feedFromBoard(d.board);
      setBoard(d.board); setFeed(next); setFeedAt(Date.now());
      if (profile) logRecBatch(url, profile, next).then((ids) => { if (Object.keys(ids).length) setRecIds(ids); });
    } catch (e) {
      const why = aiErrorText(e).slice(0, 180);
      setBoardError(why);
      if (board) showToast(why);
    } finally { setReading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, board, profile]);

  // A new day's work is ready when the dashboard is opened, not when somebody asks for it. The
  // old board stays on screen while the new one is made.
  const readToday = useRef(false);
  useEffect(() => {
    if (readToday.current || !settled || !authReady || !entered || !profile || !url || (accountsEnabled && !authUser)) return;
    readToday.current = true;
    if (!board || Date.now() - board.at > 20 * 3_600_000) void readAgain();
  }, [settled, authReady, entered, profile, url, accountsEnabled, authUser, board, readAgain]);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDoc(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc]);

  /** Which of today's jobs already has something written for it. */
  const done = useMemo(() => new Set((board?.jobs ?? []).filter((j) => drafts.some((d) => d.jobId === j.id && d.title === j.title)).map((j) => j.id)), [board, drafts]);

  async function doJob(job: Job) {
    // The studio makes the video: words on a page are not what that job asked for.
    if (job.agent === "ugc" && SHOW_CONTENT_ENGINE) { window.location.href = `/studio/ugc?idea=${encodeURIComponent(job.title)}`; return; }
    const fix = isFix(job);
    if (looking && tried && !fix) { join(job); return; }
    setBusyItem(job.id);
    setDoc({ title: job.title, body: "", loading: true });
    try {
      const { work } = await askServer<{ work: Work }>("/api/agents/work", { url, brand: profile?.name, language: profile?.language, job });
      setDoc({ title: job.title, body: work.text, paste: work.paste, checked: work, agent: job.agent });
      setDemo(false);
      const recId = recIds[`${job.agent}:${(board?.jobs ?? []).filter((j) => j.agent === job.agent).findIndex((j) => j.id === job.id)}`];
      if (looking && !fix) { setTried(true); try { localStorage.setItem(TRIED_KEY, "1"); } catch { /* private mode */ } }
      if (!fix) setDrafts((d) => [...d, { id: `${job.id}:${Date.now()}`, jobId: job.id, title: job.title, channel: job.agent, body: work.text, approved: false, recId, confirm: work.confirm }]);
      logRecEvent(recId, "drafted", { title: job.title, body: work.text, channel: job.agent });
    } catch (e) {
      setDoc(null);   // the panel opened optimistically; take it away rather than leave it spinning
      if ((e as AiError)?.code === "sign_in_required") { if (!fix) setTried(true); join(job); }
      else showToast(aiErrorText(e).slice(0, 160));
    } finally { setBusyItem(""); }
  }

  /** Ask for an account, and remember what they wanted done so it can be done when they have one. */
  function join(job?: Job) {
    if (job) { try { sessionStorage.setItem(JOB_KEY, jobKey(job)); } catch { /* private mode */ } }
    setDoc(null);
    openAuth("signup");
  }

  // They have the account now. Do the thing they asked for, once.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !settled || !authUser || !board) return;
    resumed.current = true;
    let key: string | null = null;
    try { key = sessionStorage.getItem(JOB_KEY); sessionStorage.removeItem(JOB_KEY); } catch { /* private mode */ }
    const job = key ? board.jobs.find((j) => jobKey(j) === key) : undefined;
    if (job) void doJob(job);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, authUser, board]);

  /* ---- docs ---- */
  async function openDoc(id: string, name: string) {
    if (docCache[id]) { setDoc({ title: name, body: docCache[id] }); return; }
    if (!profile || !DOC_KINDS.includes(id as never)) return;
    setDoc({ title: name, body: "", loading: true });
    try {
      const { work } = await askServer<{ work: Work }>("/api/agents/work", { url, brand: profile.name, doc: id, competitors: competitors.map((c) => c.n) });
      setDocCache((c) => ({ ...c, [id]: work.paste ?? work.text }));
      setDoc({ title: name, body: work.text, paste: work.paste, checked: work });
    } catch (e) {
      setDoc(null);
      showToast(aiErrorText(e).slice(0, 200));
    }
  }

  /* ---- chat ---- */
  /**
   * Does this instruction correspond to something Populr can actually carry out?
   *
   * Deterministic parse on the server (`preview: true` runs nothing), so a question is
   * never mistaken for an order by a model in a hurry. The answer is only ever an offer:
   * a false positive costs a button nobody presses, whereas acting on one would schedule
   * a week of posts because someone asked whether they should.
   */
  async function offerFor(text: string): Promise<ChatAction | undefined> {
    try {
      const r = await fetch("/api/launch/command", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, preview: true, wsid: workspaceId() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!d?.ok || !d.parsed || CANNOT_DO.includes(d.parsed.intent)) return undefined;
      return { intent: d.parsed.intent, summary: d.parsed.summary, text };
    } catch { return undefined; }
  }

  /** Carry out an offer the founder accepted, and report what actually happened. */
  async function runAction(msgIndex: number) {
    const msg = chat[msgIndex];
    if (!msg?.action || msg.action.ran) return;
    setBusyAction(msgIndex);
    try {
      const r = await fetch("/api/launch/command", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: msg.action.text, wsid: workspaceId() }),
      });
      const d = await r.json().catch(() => ({}));
      const done = d?.outcome?.done || (d?.ok ? "Done." : "That didn't go through.");
      // Marked on the message, so an offer already taken cannot be taken again by scrolling
      // back up to it.
      setChat((c) => c.map((m, i) => (i === msgIndex && m.action ? { ...m, action: { ...m.action, ran: done } } : m)));
      const details: string[] = Array.isArray(d?.outcome?.details) ? d.outcome.details : [];
      setChat((c) => [...c, { who: "ai", text: [done, ...details].join("\n"), intent: "action" }]);
    } catch {
      showToast("That didn't go through. Try again.");
    } finally { setBusyAction(null); }
  }

  /**
   * A market question, answered by the research and strategy agents in the open.
   *
   * Each step arrives as it starts and finishes and is drawn into the same message, so the
   * founder sees "Searching this week's news…" turn into "81 articles", and a step that
   * could not run says why. The answer and its numbered sources land last.
   */
  async function sendResearch(q: string) {
    const rid = `r${Date.now().toString(36)}`;
    const patch = (f: (m: ChatMsg) => ChatMsg) => setChat((c) => c.map((m) => (m.rid === rid ? f(m) : m)));
    setChat((c) => [...c, { who: "ai", text: "", intent: "research", rid, steps: [], sources: [] }]);
    try {
      const r = await fetch("/api/agents/research", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wsid: workspaceId(), question: q, profile: { name: profile?.name, oneLiner: profile?.oneLiner, audience: profile?.audience, competitors: competitors.map((x) => x.n) } }),
      });
      if (!r.ok || !r.body) throw new Error(r.status === 429 ? "Too many research requests — give it a minute." : "research failed");
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as { type: string; step?: ChatAgentStep; sources?: ChatSource[]; text?: string };
          if (e.type === "step" && e.step) {
            const step = e.step;
            patch((m) => ({ ...m, steps: [...(m.steps ?? []).filter((s) => s.id !== step.id), step] }));
          } else if (e.type === "sources" && e.sources) {
            const sources = e.sources;
            patch((m) => ({ ...m, sources }));
          } else if (e.type === "answer") {
            patch((m) => ({ ...m, text: e.text ?? "" }));
          }
        }
      }
    } catch (err) {
      patch((m) => ({ ...m, text: err instanceof Error && /Too many/.test(err.message) ? err.message : "The research didn't go through. Try again in a moment." }));
    }
  }

  async function sendChat() {
    const q = chatInput.trim(); if (!q) return;
    // Market questions go to the live agents; everything else to the CMO as before.
    if (isResearchQuestion(q)) {
      setChatInput(""); setChat((c) => [...c, { who: "me", text: q }]);
      await sendResearch(q);
      return;
    }
    setChatInput(""); setChat((c) => [...c, { who: "me", text: q }]); setTyping(true);
    let reply: string;
    let intent = "strategy";
    // Asked alongside the answer, not instead of it. The CMO still explains its thinking;
    // the offer is what turns an explanation into something that happens.
    const offer = offerFor(q);
    try {
      // The server owns classification, evidence retrieval, deterministic decision-making,
      // and rendering. The browser sends the founder's request, never an assembled prompt.
      // The server reads the first 4,000 characters, so the oldest turns give way, never the newest.
      const facts = board ? `CMO: ${boardForChat(board).slice(0, 1_600)}\n` : "";
      const recentTurns = facts + chat.slice(-6).map((m) => `${m.who === "me" ? "Founder" : "CMO"}: ${m.text}`).join("\n").slice(-(3_900 - facts.length));
      const lastAi = [...chat].reverse().find((m) => m.who === "ai")?.text || "";
      const r = await fetch("/api/cmo/respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wsid: workspaceId(), url, profile, question: q, recentTurns, source: lastAi, hasSelection: !!lastAi }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.text) throw new Error(d.hint || d.error || "no answer came back");
      reply = d.text as string;
      intent = d.intent || "strategy";
      setDemo(false);
    } catch (e) {
      reply = `I couldn't answer that just now (${aiErrorText(e).slice(0, 200)}). Try again in a minute.`;
    }
    const action = await offer;
    setTyping(false); setChat((c) => [...c, { who: "ai", text: reply, intent, action }]);
  }

  function reset() {
    if (!confirm("Analyze a different website? Current session will be cleared.")) return;
    clearWorkspace();
    try { localStorage.removeItem("cosmos.state"); } catch {}
  }

  /** Empties the screen only. The saved copy is replaced when a new analysis finishes, so a
   *  site that can't be read costs nothing: a reload brings the old workspace back. */
  function clearWorkspace() {
    setEntered(false); setProfile(null); setInputUrl(""); setUrl(""); setProgress(-1);
    setChat([]); setDrafts([]); setCompetitors([]); setGscSite(""); setGscError(null); setFeed({}); setBoard(null); setBoardError(""); setDocCache({}); setRecIds({});
  }

  const pendingDrafts = useMemo(() => drafts.filter((d) => !d.published), [drafts]);
  const approvedDrafts = useMemo(() => pendingDrafts.filter((d) => d.approved), [pendingDrafts]);

  async function togglePush() {
    if (!pushStatus?.configured || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushStatus.subscribed) {
        await unsubscribePush();
        setPushStatus((p) => p ? { ...p, subscribed: false, prefs: { ...p.prefs, enabled: false } } : p);
        showToast("Reminders off");
      } else {
        const ok = await subscribePush(pushStatus.publicKey);
        if (ok) {
          const s = await fetchPushStatus();
          setPushStatus(s);
          showToast("Publish reminders on");
        } else showToast("Couldn't enable — check browser permissions");
      }
    } finally { setPushBusy(false); }
  }

  function approveDraft(id: string) {
    // Use the UUID stamped on the draft at creation — never the current recIds map,
    // which may belong to a newer generation (mislinked events would corrupt the dataset).
    logRecEvent(drafts.find((d) => d.id === id)?.recId, "approved");
    setDrafts((ds) => ds.map((d) => d.id === id ? { ...d, approved: true, approvedAt: new Date().toISOString() } : d));
    showToast("Approved — we'll remind you at the right time");
  }

  function markPublished(id: string) {
    logRecEvent(drafts.find((d) => d.id === id)?.recId, "published");
    setDrafts((ds) => ds.map((d) => d.id === id ? { ...d, published: true } : d));
    showToast("Marked published");
  }

  function openDraft(d: Draft) {
    setDoc({ title: d.title, body: d.body, agent: d.channel, ...(d.confirm ? { checked: { confirm: d.confirm } } : {}) });
  }

  // Read-only: GET never triggers a check, so opening the dashboard costs nothing.
  useEffect(() => {
    fetch("/api/geo", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.report) {
          setGeo({ summary: d.summary, items: d.items, engine: d.report.engine, checkedAt: d.report.checkedAt });
        }
      })
      .catch(() => {});   // an absent panel beats a broken one
  }, []);

  async function runGeoCheck() {
    if (geoBusy || !profile) return;
    setGeoBusy(true);
    try {
      const r = await fetch("/api/geo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand: profile.name, host: hostOf(url),
          category: profile.oneLiner, audience: profile.audience,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.report) { showToast(d.hint || "Couldn't run the check right now"); return; }
      setGeo({ summary: d.summary, items: d.items, engine: d.report.engine, checkedAt: d.report.checkedAt });
      showToast(d.summary);
    } catch {
      showToast("Couldn't reach the AI-search check");
    } finally {
      setGeoBusy(false);
    }
  }
  const suggestedQuestions = useMemo(() => {
    const brand = profile?.name || hostOf(url) || "this site";
    // From today's board, so the first question is about something on this screen.
    const first = board ? pickToday(board.jobs)[0] : undefined;
    const about = board?.jobs.find((j) => j.agent === "x" || j.agent === "linkedin" || j.agent === "ugc")?.title;
    return chatMode === "copy"
      ? [
          `Write a better first line for ${hostOf(url) || "my site"}`,
          about ? `Write an Instagram caption about this: ${about}` : `Write an Instagram caption for ${brand}`,
          `Write a WhatsApp message to past customers`,
        ]
      : [
          first ? `Why start with "${first.title}"?` : `What should I do first?`,
          `Which of these can I skip this week?`,
          `Who should ${brand} be selling to?`,
        ];
  }, [chatMode, profile, url, board]);

  /* ================= ONBOARDING ================= */
  const steps = ["opening your site", "reading its main pages", "running the checks", "finding what's worth doing", "making sure every idea quotes your site"];

  // Once the analysis starts, the dashboard's shape appears immediately.
  //
  // It used to stay on the onboarding screen with a progress list for the full ten to twenty
  // seconds. A progress list says "it is working"; it never says "here is what you are
  // getting", and that is the question a person has ten seconds after pasting a URL.
  /**
   * Where an account stands once nobody is paying, and the way to change it.
   *
   * This was a full-screen wall reading "Your free month has ended", back when the end of a
   * trial meant the end of access. There is a free plan now, and a wall would stop someone
   * reading their own drafts to tell them they can still use the product. It renders in every
   * branch because a returning customer often has no workspace in local storage, and takes the
   * new-visitor screen rather than the dashboard.
   *
   * Everything in it comes from the server, including whether the allowance is really used up.
   */
  const planStrip = payment ? (
    <div className="plan-strip" role="status">
      <span>
        {payment === "waiting" ? "Confirming your payment…"
          : payment === "done" ? "You're subscribed. Thank you."
          : "Your payment hasn't reached us yet. If you were charged, it should appear within a minute or two, so refresh to check."}
      </span>
    </div>
  ) : authUser && plan && (plan.exhausted || (plan.tier === "free" && !planStripHidden)) ? (
    <div className="plan-strip" role="status">
      <span>
        {plan.exhausted
          ? plan.tier === "trial"
            ? `You've used the ${plan.aiLimit} AI actions in your free trial.`
            : `You've used this month's ${plan.aiLimit.toLocaleString("en-US")}${plan.tier === "free" ? " free" : ""} AI actions. They start again on ${new Date(plan.resetsAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.`
          : `You're on the free plan: ${plan.aiLimit - plan.aiUsed} of ${plan.aiLimit} AI actions left this month.`}
      </span>
      <span className="plan-strip-acts">
        {/* Links, not fetches: the checkout route reads the session, builds the checkout on the
            server and redirects on to Polar. */}
        {plan.canSubscribe && plan.tier !== "paid" ? (
          <>
            <a className="acct-btn pri" href="/api/billing/checkout">Subscribe — ${PRICE.monthly}/mo</a>
            {plan.canSubscribeYearly && <a className="acct-btn" href="/api/billing/checkout?plan=yearly">${PRICE.yearly}/yr</a>}
          </>
        ) : (
          <a className="acct-btn" href="/account">{plan.canGetPro ? "See Pro" : "Your plan"}</a>
        )}
        {!plan.exhausted && <button className="plan-strip-x" aria-label="Hide" onClick={() => setPlanStripHidden(true)}><Icon name="close" size={13} /></button>}
      </span>
    </div>
  ) : null;

  // Nothing is rendered until the workspace is known. One frame of an empty shell beats a
  // returning customer watching the new-visitor screen and then being thrown somewhere else.
  if (hydrating) return <div className="appui" />;

  if (!entered && (progress >= 0 || arriving)) {
    return (
      <>
        <DashboardSkeleton steps={steps} progress={Math.max(0, progress)} />
        {planStrip}
      </>
    );
  }

  if (!entered) {
    return (
      <div className="appui">
        {accountsEnabled && !authUser && (
          <button className="authbtn ob-auth" onClick={() => openAuth("login")}>Log in</button>
        )}
        {authUser && (
          <span className="who ob-auth"><span className="whoemail">{authUser}</span><button className="lo" onClick={logout}>Log out</button></span>
        )}
        {authOpen && <AuthModal start={authStart.mode} next={authStart.next} onClose={() => setAuthOpen(false)} />}
        {planStrip}
        <div className="onboard hm-hero">
          <LightField />
          <div className="ob-in">
            <a href="/" className="hm-brand" aria-label="Populr home"><Mark />Populr</a>
            <h1>What are we growing?</h1>
            <p className="s">
              {source === "website"
                ? <>Paste your website. Populr reads it, figures out your positioning, and builds today&apos;s plan.</>
                : <>No website needed — point Populr at where your business lives and it builds today&apos;s plan.</>}
            </p>
            <div className="urlbox">
              <input
                value={inputUrl}
                onChange={(e) => setInputUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && analyze()}
                // Always text. type="url" made the browser reject a bare domain here too, so
                // the two entry points disagreed: the home page took "linear.app" and this one
                // refused it. canonicalSource() adds the scheme for either.
                type="text"
                inputMode={source === "website" ? "url" : "text"}
                autoCapitalize="off"
                autoCorrect="off"
                placeholder={SOURCES.find((s) => s.id === source)?.placeholder}
                autoComplete="off"
                spellCheck={false}
              />
              <button className="go" onClick={() => analyze()} disabled={progress >= 0}>Analyze</button>
            </div>
            {(source !== "website" || askWhat) && (
              <div className="urlbox src-desc">
                <input
                  value={sourceDesc}
                  onChange={(e) => setSourceDesc(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && analyze()}
                  type="text"
                  placeholder={askWhat ? "what do you do, and for whom?" : "what do you do? (optional)"}
                  aria-label="What you do"
                  maxLength={300}
                  autoComplete="off"
                />
              </div>
            )}
            <div className="src-row" role="tablist" aria-label="What are you growing?">
              <span className="src-lead">grow a</span>
              {SOURCES.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && <span className="src-sep" aria-hidden="true">·</span>}
                  <button
                    role="tab"
                    aria-selected={source === s.id}
                    className={"src-opt" + (source === s.id ? " on" : "")}
                    onClick={() => { setSource(s.id); setInputUrl(""); }}
                  >
                    {s.label}
                  </button>
                </span>
              ))}
              <span style={{ whiteSpace: "nowrap" }}>
                <span className="src-sep" aria-hidden="true">·</span>
                <span className="src-soon">more sources in early access</span>
              </span>
            </div>
            {startError && <p className="ob-err" role="alert">{startError}</p>}
            <p className="ob-note">read-only · nothing publishes without you</p>
            {progress >= 0 && (
              <div className="progress">
                {steps.map((s, i) => (
                  <div className={"pl" + (progress > i ? " done" : "")} key={i}>
                    {progress > i ? "● " : progress === i ? "◐ " : "○ "}{s}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  /** Drafts are saved. A fix is something to paste, and isn't. */
  const kept = Boolean(doc && drafts.some((d) => d.title === doc.title));
  /** What was just written, read or fixed. The same panel with an account or without one. */
  const docPanel = doc && (
    <div className="docwrap" onClick={(e) => { if (e.target === e.currentTarget) setDoc(null); }}>
      <div className="docpanel" role="dialog" aria-modal="true" aria-label={doc.title}>
        <div className="doc-head">
          <span className="dt">{doc.title}</span>
          {!doc.loading && (
            <button onClick={() => { navigator.clipboard?.writeText(doc.paste ?? doc.body).then(() => showToast("Copied")); }}><Icon name="doc" size={13} /> Copy</button>
          )}
          <button aria-label="Close" onClick={() => setDoc(null)}><Icon name="close" size={15} /></button>
        </div>
        {doc.loading
          ? <div className="doc-body"><DocSkeleton /></div>
          : (
            <>
              <div className="doc-body">
                {doc.checked && needsEye(doc.checked) && <ReadBack work={doc.checked} text={doc.body} domain={hostOf(url)} fix={Boolean(doc.paste)} />}
                <Piece agent={doc.agent} title={doc.title} text={doc.body} brand={profile?.name || hostOf(url)} domain={hostOf(url)} google={doc.checked?.google} doubts={doc.checked?.confirm} />
                {doc.paste && <pre className="doc-paste" tabIndex={0} aria-label="What to paste">{doc.paste}</pre>}
                {doc.checked && !needsEye(doc.checked) && <ReadBack work={doc.checked} text={doc.body} domain={hostOf(url)} fix={Boolean(doc.paste)} />}
              </div>
              {looking ? (
                <div className="doc-foot">
                  <button className="td-go" onClick={() => join()}>{kept ? "Save this and get the rest" : "Get the rest"}</button>
                  {doc.checked?.link && <a className="td-do" href={doc.checked.link.href} target={/^(?:\/|mailto:)/.test(doc.checked.link.href) ? undefined : "_blank"} rel="noopener noreferrer">{doc.checked.link.label}</a>}
                  <p>{kept ? "A free account keeps it. " : ""}{TRIAL_DAYS} days of everything, no card.</p>
                </div>
              ) : doc.checked?.link && (
                <div className="doc-foot">
                  {doc.checked.find && <a className="td-go" href={doc.checked.find.href} onClick={() => carryColdEmail(doc.title, doc.checked?.find?.search ?? "", doc.body)}>{doc.checked.find.label}</a>}
                  <a className={doc.checked.find ? "td-do" : "td-go"} href={doc.checked.link.href} target={/^(?:\/|mailto:)/.test(doc.checked.link.href) ? undefined : "_blank"} rel="noopener noreferrer">{doc.checked.link.label}</a>
                  {doc.checked.find && <p>Populr writes a line about each business from its own site. You press send, from your own mailbox.</p>}
                </div>
              )}
              {!looking && doc.agent === "articles" && <SaveToWordPress key={doc.title} title={doc.title} text={doc.body} />}
            </>
          )}
      </div>
    </div>
  );

  /** A different site typed on the home page. Nothing is cleared until they say so. */
  const switchPanel = switchTo && (
    <div className="authwrap" role="dialog" aria-modal="true" aria-labelledby="switch-h">
      <div className="authcard">
        <h3 id="switch-h">You already have a workspace here</h3>
        <div className="authsub">It&apos;s for <strong>{profile?.name || hostOf(url)}</strong>. Starting with <strong>{hostOf(switchTo)}</strong> clears its chat, drafts and documents.</div>
        <button className="submit" autoFocus onClick={() => setSwitchTo(null)}>Keep {profile?.name || hostOf(url)}</button>
        <div className="toggle"><button onClick={() => { const next = switchTo; setSwitchTo(null); clearWorkspace(); setInputUrl(next); void analyze(next); }}>Start over with {hostOf(switchTo)}</button></div>
      </div>
    </div>
  );

  const modal = authOpen && <AuthModal start={authStart.mode} next={authStart.next} carries={entered} onClose={() => { setAuthOpen(false); try { sessionStorage.removeItem(JOB_KEY); } catch { /* private mode */ } }} />;

  // Known to have had no account last time, and not yet known whether that changed.
  if (wasLooking && !authReady) return <div className="appui" />;

  if (looking) {
    return (
      <FirstLook board={board} name={profile?.name || hostOf(url)} busy={busyItem} error={boardError} reading={reading} tried={tried} done={done} written={drafts} onOpen={openDraft} onWork={doJob} onRefresh={() => void readAgain()} onJoin={openAuth} onOther={reset}>
        {docPanel}
        {switchPanel}
        {modal}
        {toast && <div className="toast">{toast}</div>}
      </FirstLook>
    );
  }

  /* ================= DASHBOARD ================= */
  return (
    <div className="appui dash2">
      {/* Read again once the business has a name: the panel shows whose workspace this is. */}
      <StudioNav key={profile?.name ?? ""} />
      <div className="appshell">
        <div className="topbar">
          <div className="tb-l">
            <Logo />
            <span className="sep">·</span>
            <span className="tb-name">{profile?.name || hostOf(url)}</span>
          </div>
          <div className="tb-r">
            {authUser && (
              <button className="bell" onClick={() => setPlanOpen(true)} title="Today's posting plan">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" /><path d="M3.5 9h17M8 3v3M16 3v3" /><path d="M7.5 13h2M11 13h2M14.5 13h2M7.5 16.5h2M11 16.5h2" />
                </svg>
              </button>
            )}
            {authUser && pushStatus?.configured && (
              <button
                className={"bell bell-push" + (pushStatus.subscribed ? " on" : "")}
                onClick={togglePush}
                disabled={pushBusy}
                title={pushStatus.subscribed ? "Publish reminders on" : "Enable publish reminders"}
              >
                {pushStatus.subscribed ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9a6 6 0 0 1 12 0c0 4.5 1.8 5.7 1.8 5.7H4.2S6 13.5 6 9z" />
                    <path d="M10.2 20a1.9 1.9 0 0 0 3.6 0" />
                    <circle cx="17.5" cy="6" r="2.4" fill="currentColor" stroke="none" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9a6 6 0 0 1 12 0c0 4.5 1.8 5.7 1.8 5.7H4.2S6 13.5 6 9z" />
                    <path d="M10.2 20a1.9 1.9 0 0 0 3.6 0" />
                    <path d="M4 3.5l16 17" opacity="0.85" />
                  </svg>
                )}
              </button>
            )}
            {authUser && plan?.tier === "trial" && liveTrial && <a href="/account" className="trialchip">{liveTrial.daysLeft} days left</a>}
            {authUser && plan?.tier === "free" && <a href="/account" className="trialchip">Free plan</a>}
            {authUser ? (
              <span className="who"><span className="whoemail">{authUser}</span><button className="lo" onClick={logout}>Log out</button></span>
            ) : accountsEnabled ? (
              <button className="authbtn" onClick={() => openAuth("login")}>Log in</button>
            ) : null}
            <a href="/account" className="avatar" title="Account">{(authUser?.[0] || hostOf(url)[0] || "c").toUpperCase()}</a>
            <button className="tb-burger" onClick={() => setNavOpen((v) => !v)} aria-label="Menu" aria-expanded={navOpen}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
          </div>
          {navOpen && (
            <>
              <div className="tb-scrim" onClick={() => setNavOpen(false)} />
              <div className="tb-drop" role="menu">
                {SHOW_CONTENT_ENGINE && <a href="/studio/ugc" role="menuitem">UGC studio</a>}
                {SHOW_CONTENT_ENGINE && <a href="/studio/creators" role="menuitem">Creators</a>}
                <a href="/studio/social" role="menuitem">Publishing</a>
                <a href="/studio/outreach" role="menuitem">Cold email</a>
                <a href="/worked" role="menuitem">Results</a>
                <a href="/studio/integrations" role="menuitem">Settings</a>
                <a href="/account" role="menuitem">Billing</a>
                <details className="tb-more">
                  <summary>More</summary>
                  <a href="/tomorrow" role="menuitem">Tomorrow</a>
                  <a href="/studio/launch" role="menuitem">Launch</a>
                  <a href="/app/campaigns" role="menuitem">Missions</a>
                  <a href="/app/team" role="menuitem">Team</a>
                  <a href="/studio/preferences" role="menuitem">Preferences</a>
                  <button role="menuitem" onClick={() => { setNavOpen(false); setPlanOpen(true); }}>Today&apos;s posting plan</button>
                  {authUser && pushStatus?.configured && (
                    <button role="menuitem" onClick={() => { togglePush(); }} disabled={pushBusy}>
                      Publish reminders: {pushStatus.subscribed ? "on" : "off"}
                    </button>
                  )}
                </details>
                <span className="tb-drop-status">{cloud ? "Saved to your account" : "Saved in this browser"}{plan?.tier === "trial" && liveTrial ? `. ${liveTrial.daysLeft} days of trial left` : ""}</span>
                {authUser ? (
                  <button role="menuitem" onClick={() => { setNavOpen(false); logout(); }}>Log out</button>
                ) : accountsEnabled ? (
                  <>
                    <button role="menuitem" onClick={() => { setNavOpen(false); openAuth("login"); }}>Log in</button>
                    <button role="menuitem" onClick={() => { setNavOpen(false); openAuth("signup"); }}>Sign up</button>
                  </>
                ) : null}
              </div>
            </>
          )}
        </div>

        {demo && (
          <div className="banner">
            running on demo data — add a working AI key to <code>groq_key.txt</code> / <code>.env.local</code> for real output
          </div>
        )}

        <div className="dash2-body" data-tab={mtab}>
          <main className="dash2-main">
            <div className="dash2-tabs" role="tablist" aria-label="Dashboard">
              {([["agents", "Today"], ["analytics", "Site and numbers"], ["company", "Your business"]] as const).map(([id, label]) => (
                <button key={id} role="tab" id={`tab-${id}`} aria-selected={mtab === id || (id === "agents" && mtab === "chat")} aria-controls={`view-${id}`} onClick={() => setMtab(id)}>{label}</button>
              ))}
            </div>

          {/* YOUR BUSINESS */}
          <section className="dv dv-company" id="view-company" role="tabpanel" aria-labelledby="tab-company">
            <div className="dv-in">
              <h1 className="dv-h">{profile?.name || "Your business"}</h1>
              <p className="company-desc">{profile?.description || profile?.positioning || "Nothing written yet."}</p>
              {(profile?.audience || profile?.voice) && (
                <dl className="dv-facts">
                  {profile?.audience && <div><dt>Who it&apos;s for</dt><dd>{profile.audience}</dd></div>}
                  {profile?.voice && <div><dt>How it sounds</dt><dd>{profile.voice}</dd></div>}
                </dl>
              )}
              <Section id="documents" label="Documents">
                {DOCS.map((doc) => (
                  <button className="docrow" key={doc.id} onClick={() => openDoc(doc.id, doc.name)}>
                    <span className="di"><Icon name={doc.icon} size={15} /></span><span className="dn">{doc.name}<small>{doc.what}</small></span>
                  </button>
                ))}
              </Section>
              <Section id="competitors" label="Competitors" meta={competitors.length || null}>
                {competitors.length ? competitors.map((c) => (
                  <div className="comp-row" key={c.n}>
                    <span className="cdot" style={{ background: c.c + "22", border: `1px solid ${c.c}55`, color: c.c }}>●</span>
                    <span>{c.n}</span>
                  </div>
                )) : (
                  <div className="placeholder" style={{ marginTop: 0 }}>No competitors found yet. Tell the CMO who you lose customers to.</div>
                )}
              </Section>
              <button className="td-link dv-reset" onClick={reset}>Use Populr for a different website</button>
            </div>
          </section>

          {/* THE SITE, AND WHAT GOOGLE SAYS ABOUT IT */}
          <section className="dv dv-analytics" id="view-analytics" role="tabpanel" aria-labelledby="tab-analytics">
            <h1 className="dv-h">Your site</h1>
            <div className="tabs">
              {(["overview", "seo"] as const).map((t) => (
                <button key={t} className={"tab" + (tab === t ? " on" : "")} onClick={() => setTab(t)}>{t === "overview" ? "Overview" : "Fix my site"}</button>
              ))}
            </div>
            <div className="dv-in">
              {tab === "overview" && board && <SiteScore board={board} busy={busyItem} onWork={doJob} />}
              {gsc.configured && authUser && !gsc.connected && (
                <a href="/api/google/connect" className="gsc-card">
                  <span className="gsc-ic">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="6.4" /><path d="M15.8 15.8L20 20" /><path d="M8.6 13.2v-2M11 13.2V8.8M13.4 13.2v-3.1" /></svg>
                  </span>
                  <span className="gsc-txt">
                    <strong>Connect Google Search Console</strong>
                    <span>See how often you show up in Google, what people searched, and who clicked.</span>
                  </span>
                  <span className="gsc-go">Connect →</span>
                </a>
              )}
              {gsc.connected && gsc.sites.length === 0 && (
                <div className="gsc-card" style={{ cursor: "default", borderColor: "rgba(232,180,90,.3)" }}>
                  <span className="gsc-ic" style={{ background: "rgba(232,180,90,.12)", borderColor: "rgba(232,180,90,.28)", color: "var(--amberr)" }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4" /><path d="M12 17h.01" /><path d="M10.3 3.9 2.4 18a1.9 1.9 0 0 0 1.7 2.8h15.8a1.9 1.9 0 0 0 1.7-2.8L13.7 3.9a1.9 1.9 0 0 0-3.4 0z" /></svg>
                  </span>
                  <span className="gsc-txt">
                    <strong>Connected, but no verified site</strong>
                    <span>This Google account owns no verified site in Search Console, so there&apos;s nothing to show yet.</span>
                  </span>
                  <a className="gsc-go" href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" style={{ background: "var(--amberr)" }}>Verify a site →</a>
                </div>
              )}
              {gsc.connected && gsc.sites.length > 1 && (
                <div className="rangebar" style={{ marginBottom: 12 }}>
                  <span className="rlabel">Property</span>
                  <select className="sitesel" value={gscSite || gsc.sites[0]} onChange={(e) => setGscSite(e.target.value)}>
                    {gsc.sites.map((s) => <option key={s} value={s}>{displaySite(s)}</option>)}
                  </select>
                </div>
              )}
              {gscData && <div className="rangebar">
                <span className="rlabel">Showing</span>
                <span className="pillset">
                  <button className={"rpill" + (range === "7d" ? " on" : "")} onClick={() => setRange("7d")}>Last 7 days</button>
                  <button className={"rpill" + (range === "30d" ? " on" : "")} onClick={() => setRange("30d")}>Last 30 days</button>
                </span>
              </div>}

              {tab === "overview" && (
                <>
                  {url && <AutopilotNudge url={url} onOpen={() => setTab("seo")} />}
                  <div className="an-h">How people found you</div>
                  {!gscData ? (
                    <p className="geo-note">{gscError
                      ? `Search Console didn't load (${gscError}). Nothing is shown in its place.`
                      : gsc.connected && gsc.sites.length === 0 ? "Connected, but this Google account has no verified site yet."
                      : gsc.connected ? "Loading from Search Console."
                      : "Not measured yet. Only Google knows this, and Search Console is how it tells you. Connect it and the real numbers show here."}</p>
                  ) : (
                    <>
                      <div className="an-s">From Google Search Console, {displaySite(gscData.site)}</div>
                      <div className="statgrid">
                        <div className="statrow">
                          <div className="stat"><div className="sl">Impressions</div><div className="sv">{gscData.impressions}</div><div className="sd">{gscData.deltas.impressions}</div></div>
                          <div className="stat"><div className="sl">Clicks</div><div className="sv">{gscData.clicks}</div><div className="sd">{gscData.deltas.clicks}</div></div>
                          <div className="stat"><div className="sl">Click rate</div><div className="sv">{gscData.ctr}</div><div className="sd">{gscData.deltas.ctr}</div></div>
                        </div>
                        <div className="statfoot"><span>avg. position <b>{gscData.position}</b> ({gscData.deltas.position})</span><span>vs prior {range === "7d" ? "7" : "30"} days</span></div>
                      </div>
                      <Section id="traffic" label="Impressions & clicks" variant="head">
                        <div className="chartbox"><Chart labels={gscData.series.labels} primary={gscData.series.impressions} secondary={gscData.series.clicks} /></div>
                        <div className="legend"><span><i />Impressions</span><span className="l2"><i />Clicks</span></div>
                      </Section>
                    </>
                  )}
                  {profile && (
                    <Section
                      id="geo"
                      label="AI search visibility"
                      variant="head"
                      sub={geo
                        ? `${geo.summary} · asked ${new Date(geo.checkedAt).toLocaleDateString()} via ${geo.engine}`
                        : "Ask an AI assistant what a buyer would ask, and see whether you come up"}
                    >
                      {(geo?.items ?? []).slice(0, 4).map(([t], i) => (
                        <div className="georow" key={i}><span className="geodot" />{t}</div>
                      ))}
                      <button className="go2 geo-run" onClick={runGeoCheck} disabled={geoBusy || !profile}>
                        {geoBusy ? <span className="btn-spin" aria-label="Checking" /> : geo ? "Check again" : "Run the check"}
                      </button>
                      {!geo && (
                        <p className="geo-note">Nothing has been measured yet. This asks an AI model four
                        questions a buyer would ask, without naming you, and reports whether you came up.</p>
                      )}
                    </Section>
                  )}
                  {/* Real positions or none. There is no third option that is not a lie:
                      a search ranking is a measurement, and the only thing that can supply
                      one is Search Console. */}
                  {gscData && <Section id="queries" label="Top queries" variant="head">
                    {(
                      <div style={{ marginTop: 8 }}>
                        {gscData.queries.slice(0, 5).map((r, i) => (
                          <div className="rankrow" key={i}><span className="rankpos">{r.pos}</span><span className="rq">{r.query}</span><span className="rt">{r.trend}</span></div>
                        ))}
                      </div>
                    )}
                  </Section>}
                </>
              )}

              {tab === "seo" && (
                <>
                  {/* The audit runs on any public URL, so this tab has something real to show
                      from the first session — it used to say "connect Search Console" and
                      nothing else, which meant an empty tab until someone completed OAuth on
                      a verified property. Search Console data still appears below when it is
                      connected; the two are complementary, not alternatives. */}
                  {url && <SeoAudit url={url} />}
                  {url && <SeoAutopilot url={url} prefill={{ name: profile?.name, description: profile?.oneLiner }} />}
                  {url && <EditorAccess />}
                  {!gscData ? (
                    <div className="placeholder" style={{ marginTop: 18 }}><b style={{ color: "var(--dim)" }}>Search Console</b><br /><span className="mono" style={{ fontSize: 11 }}>Connect it to add your real queries, positions and CTR</span></div>
                  ) : (
                    <>
                      <div className="an-h">Top queries</div>
                      <div className="an-s">Position trends vs prior period</div>
                      <div style={{ marginTop: 8 }}>
                        {gscData.queries.map((r, i) => (
                          <div className="rankrow" key={i}>
                            <span className="rankpos">{r.pos}</span>
                            <span className="rq">{r.query}</span>
                            <span className="rt">{r.trend}</span>
                          </div>
                        ))}
                      </div>
                      {gscData.pages.length > 0 && (
                        <Section id="ctr" label="Seen but not clicked" variant="head" sub="Pages people see in Google and mostly skip">
                          {gscData.pages.map((p, i) => (
                            <div className="pagerow" key={i}>
                              <span className="pgpath">{p.page}</span>
                              <span className="pgmeta">{p.impressions} imp · {p.ctr} CTR · #{p.position}</span>
                            </div>
                          ))}
                        </Section>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </section>

          {/* TODAY */}
          <section className="dv dv-agents" id="view-agents" role="tabpanel" aria-labelledby="tab-agents">
            <div className="dv-in">
              <HomeHero company={profile?.name} left={board ? pickToday(board.jobs, done).length : null} reading={reading} />
              {authUser && <EmailsDue />}
              <Today board={board} busy={busyItem} done={done} refreshing={reading} error={boardError} onWork={doJob} onRefresh={() => void readAgain()} />
              {pendingDrafts.length > 0 && (
                <div className="pubqueue">
                  <div className="pq-head">
                    <span className="label">Written and ready</span>
                    <span className="pq-sub">{pendingDrafts.length - approvedDrafts.length} to look at{approvedDrafts.length ? `, ${approvedDrafts.length} approved` : ""}</span>
                  </div>
                  {pendingDrafts.slice(0, 6).map((dr) => (
                    <div className="pq-item" key={dr.id}>
                      <div className="pq-main">
                        <span className="pq-ch">{(CHANNEL_LABELS as Record<string, string>)[dr.channel] || (dr.channel === "ugc" ? "Video" : dr.channel === "outreach" ? "Cold email" : dr.channel)}</span>
                        <span className="pq-title">{dr.title}</span>
                      </div>
                      <span className="pq-acts">
                        {!dr.approved && <button className="go2 go2-pri" onClick={() => approveDraft(dr.id)}>Approve</button>}
                        <button className="go2 go2-sec" onClick={() => openDraft(dr)}>View</button>
                        {dr.approved && <button className="go2 go2-pri" onClick={() => markPublished(dr.id)}>Published</button>}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {/* The agents publish through these accounts, so this is where linking them
                  belongs — not on a settings page you have to know exists. After the work, not
                  before it: what to make comes first, where it goes comes second. */}
              <section className="td-rest td-out">
                <h2>Where it gets posted</h2>
                <p>Connect an account and approved posts can go out from here. <a href="/app/assistant">Set up automatic posting</a></p>
                <AccountConnections />
              </section>
            </div>
          </section>
          </main>

          {/* CHAT */}
          <aside className="dash2-chat" aria-label="Your CMO">
            <div className="col-head">
              <span className="ct">Ask your CMO</span>
              {voiceReady && (
                <button type="button" className="vc-start" onClick={() => { callPlayer.current = unlockedPlayer(); setCalling(true); }} aria-label="Start a voice call with your AI CMO">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
                  </svg>
                  Call
                </button>
              )}
            </div>
            {calling && <VoiceCall profile={{ name: profile?.name, oneLiner: profile?.oneLiner, audience: profile?.audience }} player={callPlayer.current} onClose={() => setCalling(false)} />}
            <div className="col-body chat-body" ref={chatBodyRef}>
              <div className="chat-tools">
                <div className="chat-mode" role="tablist" aria-label="Chat mode">
                  <button type="button" className={chatMode === "strategy" ? "on" : ""} onClick={() => setChatMode("strategy")}>Strategy</button>
                  <button type="button" className={chatMode === "copy" ? "on" : ""} onClick={() => setChatMode("copy")}>Copy</button>
                </div>
                <span className="chat-hint">{chatMode === "copy" ? "Writes it for you" : "Helps you decide"}</span>
              </div>
              <div className="chat-chips" aria-label="Suggested prompts">
                {suggestedQuestions.map((s) => (
                  <button key={s} type="button" className="chat-chip" onClick={() => setChatInput(s)}>{s}</button>
                ))}
              </div>
              {chat.map((m, i) => {
                const isContent = m.who === "ai" && ["content", "edit", "transform"].includes(m.intent || "");
                const label = m.who === "me" ? "you" : isContent ? "deliverable" : "AI CMO";
                return (
                  <div key={i} style={{ display: "contents" }}>
                    <span className={"msg-meta" + (m.who === "me" ? " me" : "")}>{label}</span>
                    <div className={"msg " + m.who + (isContent ? " deliverable" : "")}>
                      {/* The live agents' steps, in the order they ran. */}
                      {m.steps && m.steps.length > 0 && (
                        <ol className="agent-steps" aria-label="What the agents did">
                          {m.steps.map((s) => (
                            <li key={s.id} className={"agent-step " + s.status}>
                              <span className="agent-step-mark" aria-hidden="true" />
                              <span className="agent-step-body">
                                <span className="agent-step-who">{s.agent}</span>
                                <span className="agent-step-label">{s.label}</span>
                                {s.detail && <span className="agent-step-detail">{s.detail}</span>}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                      {m.text}
                      {m.sources && m.sources.length > 0 && (
                        <ol className="agent-sources" aria-label="Sources">
                          {m.sources.map((s) => (
                            <li key={s.n}>
                              <span className="agent-src-n">{s.n}</span>
                              <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>
                              <span className="agent-src-via">{[s.via, s.publisher].filter(Boolean).join(" · ")}</span>
                            </li>
                          ))}
                        </ol>
                      )}
                      {m.who === "ai" && (
                        <div className="msg-actions">
                          <button onClick={() => { navigator.clipboard?.writeText(m.text).then(() => showToast("Copied")); }}>Copy</button>
                        </div>
                      )}
                      {/* What it can do about what it just said.
                          Restated before it runs and never run on its own: the parse is
                          deterministic but the instruction was written by a person, and
                          "should we publish now?" and "publish now" are one word apart. */}
                      {m.action && (
                        <div className="msg-do">
                          {m.action.ran ? (
                            <span className="msg-done">{m.action.ran}</span>
                          ) : (
                            <>
                              <span className="msg-do-what">{m.action.summary}</span>
                              <button
                                className="msg-do-go"
                                disabled={busyAction === i}
                                onClick={() => runAction(i)}
                              >
                                {busyAction === i ? "Working…" : "Do it"}
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {typing && (
                <div className="chat-processing">
                  <AIProcessing requestType={chatMode === "copy" ? "creative" : "strategy"} active={typing} />
                </div>
              )}
            </div>
            <div className="chat-foot">
              <div className="chatbox">
                <input value={chatInput} onChange={(e) => setChatInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendChat()} placeholder="Ask about your marketing" aria-label="Ask your CMO" autoComplete="off" />
                <button className="send" onClick={sendChat} aria-label="Send">↑</button>
              </div>
            </div>
          </aside>
        </div>

        <div className="mobilenav">
          {([
            ["agents", "calendar", "Today"],
            ["analytics", "chart", "Site"],
            ["company", "library", "Business"],
            ["chat", "brain", "Ask"],
          ] as const).map(([id, ic, label]) => (
            <button key={id} className={mtab === id ? "on" : ""} onClick={() => setMtab(id)}>
              <span className="mi"><Icon name={ic} size={18} /></span>{label}
            </button>
          ))}
        </div>
      </div>

      {docPanel}
      {switchPanel}
      {verifyPopup && (
        <div className="authwrap" onClick={(e) => { if (e.target === e.currentTarget) setVerifyPopup(false); }}>
          <div className="authcard">
            <button className="xclose" aria-label="Close" onClick={() => setVerifyPopup(false)}><Icon name="close" size={15} /></button>
            <h3>Your website isn&apos;t verified yet</h3>
            <div className="authsub">Google Search Console only shares data for sites you&apos;ve verified ownership of — and this Google account doesn&apos;t have any yet.</div>
            <a className="submit" href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" style={{ display: "block", textAlign: "center", textDecoration: "none" }}>Verify my site in Search Console →</a>
            <div className="toggle"><button onClick={() => setVerifyPopup(false)}>Do this later</button></div>
          </div>
        </div>
      )}
      {planOpen && (() => {
        const sched = channelSchedule();
        const chColor = (ch: string) => AGENTS.find((a) => a.id === ch)?.color || "#2f6a4c";
        const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const today = new Date();
        const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(today.getDate() + i); return d; });
        const todayDow = today.getDay();
        const todayChannels = sched.filter((s) => s.days.includes(todayDow)).sort((a, b) => a.startHour - b.startHour);
        return (
          <div className="authwrap" onClick={(e) => { if (e.target === e.currentTarget) setPlanOpen(false); }}>
            <div className="plancard">
              <div className="plan-head">
                <div><strong>Content plan</strong><div className="plan-sub">What to post, at each channel&apos;s peak window</div></div>
                <button className="xclose" onClick={() => setPlanOpen(false)} aria-label="Close">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
              <div className="plan-week">
                {week.map((d, i) => {
                  const chs = sched.filter((s) => s.days.includes(d.getDay()));
                  return (
                    <div className={"plan-day" + (i === 0 ? " today" : "")} key={i}>
                      <div className="pd-dow">{DOW[d.getDay()]}</div>
                      <div className="pd-num">{d.getDate()}</div>
                      <div className="pd-dots">{chs.slice(0, 4).map((s) => <span key={s.channel} className="pd-dot" style={{ background: chColor(s.channel) }} />)}</div>
                    </div>
                  );
                })}
              </div>
              <div className="plan-today">Today · {today.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</div>
              {todayChannels.length ? todayChannels.map((s) => {
                const item = feed[s.channel]?.items?.[0]?.[0];
                return (
                  <div className="plan-row" key={s.channel}>
                    <span className="plan-ch" style={{ color: chColor(s.channel) }}>●</span>
                    <div className="plan-info">
                      <div className="plan-line"><b>{s.label}</b><span className="plan-win">{s.window}</span></div>
                      <div className="plan-what">{item || `Draft a post for ${s.label}`}</div>
                    </div>
                    <button className="plan-go" onClick={() => { setPlanOpen(false); setMtab("agents"); }}>Open</button>
                  </div>
                );
              }) : <div className="plan-empty">Nothing peaks today — a good day to plan ahead.</div>}
            </div>
          </div>
        );
      })()}
      {resuming && (
        <div className="resume" role="status" aria-live="polite">
          <span className="resume-dot" />
          <span>Brand understood — opening {resuming.includes("launch") ? "Launch Workspace" : resuming.includes("ugc") ? "UGC" : resuming.includes("social") ? "Publishing" : "Content"}…</span>
        </div>
      )}
      {modal}
      {planStrip}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
