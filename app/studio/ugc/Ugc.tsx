"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, localeLabel, type LanguageCode } from "@/lib/i18n/languages";
import { loadState, workspaceId } from "@/lib/store";
import { humanError, humanThrow } from "@/lib/ui/errors";
import { fitTo, gapsIn, reelFor, type Reel } from "@/lib/ugc/reel";
import { SAMPLES } from "@/lib/ugc/samples";
import { stockFor, stockSrc } from "@/lib/ugc/stock";
import type { Idea } from "@/lib/ugc/ideas";
import {
  CREATOR_STYLES, CREATOR_STYLE_META, UGC_FORMATS, VOICE_STYLES, VOICE_STYLE_META, metaFor,
  type CreatorStyle, type UgcFormat, type UgcPackage, type UgcVersion, type VoiceStyle,
} from "@/lib/ugc/types";
import ClipMaker, { type VideoState } from "./ClipMaker";
import type { Media } from "./draw";
import { forgetPhoto, loadClip, loadPhoto, makeFile, recordScreen, savedPhoto, sitePhotos } from "./media";
import ReelView, { backImage } from "./ReelView";
import "./ugc.css";

// The video studio: say what you want, get posts you can watch, change and download.
//
// Every card is a real post drawn by the same code that makes the file, with this business's
// words and photo in it. Past "drafts" it's the existing publishing engine, so videos get the
// same approvals, schedule and retries as every other post.

type Kind = "business" | "agent";
/** Something to put behind the words: theirs, from their site, or from our free set. */
type Behind = { key: string; from: "yours" | "site" | "stock"; media: Media | null; back: string };
type Take = { pkg: UgcPackage; v: UgcVersion; reel: Reel; behind: Behind };

const ORDER: UgcFormat[] = ["slideshow", "wall_of_text", "chat", "reply", "problem_solution", "product_demo", "reasons", "comparison", "testimonial", "day_in_life", "unboxing"];
const AGENT_ORDER: UgcFormat[] = ["product_demo", "chat", "slideshow", "reply", "comparison", "reasons", "wall_of_text", "problem_solution", "testimonial", "unboxing", "day_in_life"];
/** What "Any format" makes: three posts that don't look alike. */
const MIX: Record<Kind, UgcFormat[]> = { business: ["slideshow", "wall_of_text", "reply"], agent: ["chat", "slideshow", "comparison"] };
const GROUPS = [["all", "All"], ["text", "Words on screen"], ["camera", "Someone on camera"], ["image", "Pictures"]] as const;

const icon = (d: React.ReactNode) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const PLAY = <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>;

/** Cards are drawn small, so they load the small copy. */
const small = (src: string) => src.replace(/\.webp$/, "-s.webp");
const bare = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "");
const fromIdea = (i: { hook: string; lines: string[] }, format: UgcFormat, name: string): Reel =>
  reelFor({ hook: { id: "", text: i.hook, rationale: "", strength: 0 }, scenes: i.lines.map((line, index) => ({ index, at: 0, line, visual: "" })) }, format, name);

export default function UgcStudio() {
  const [kind, setKind] = useState<Kind>("business");
  const [idea, setIdea] = useState("");
  const [format, setFormat] = useState<UgcFormat | "any">("any");
  const [product, setProduct] = useState("");
  const [audience, setAudience] = useState("");
  const [outcome, setOutcome] = useState("");
  const [objection, setObjection] = useState("");
  const [creatorStyle, setCreatorStyle] = useState<CreatorStyle>("founder");
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>("conversational");
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [site, setSite] = useState("");
  const [known, setKnown] = useState<boolean | null>(null);
  const [more, setMore] = useState(false);
  const asked = useRef({ brief: "", times: 0 });

  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [thinking, setThinking] = useState(false);
  const [media, setMedia] = useState<Media | null>(null);
  const [photos, setPhotos] = useState<Media[]>([]);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [stopRec, setStopRec] = useState<(() => void) | null>(null);
  const [video, setVideo] = useState<VideoState | null>(null);
  const [paying, setPaying] = useState(false);

  const [pkgs, setPkgs] = useState<UgcPackage[]>([]);
  const [recent, setRecent] = useState<UgcPackage[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [at, setAt] = useState<{ t: number } | null>(null);
  const [clock, setClock] = useState(0);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const plain = useRef(false);
  const [making, setMaking] = useState<number | null>(null);
  const stopMaking = useRef<AbortController | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [group, setGroup] = useState<(typeof GROUPS)[number][0]>("all");
  const [calm, setCalm] = useState(true);
  const [away, setAway] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  /* ---- what we already know ---- */
  const loadRecent = useCallback(async () => {
    const d = await fetch(`/api/ugc?wsid=${encodeURIComponent(workspaceId())}`).then((r) => r.json()).catch(() => null);
    if (d?.ok) setRecent(d.packages);
  }, []);
  const loadVideo = useCallback(async (): Promise<VideoState | null> => {
    const d = await fetch("/api/ugc/video", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (d?.ok) setVideo(d);
    return d?.ok ? d : null;
  }, []);

  // Start from the business they already told us about. Anything typed first is kept.
  useEffect(() => {
    setCalm(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (new URLSearchParams(window.location.search).get("for") === "agent") setKind("agent");
    void savedPhoto().then((m) => { if (m) setMedia((x) => x ?? m); });
    void loadState().then(({ saved }) => {
      const p = saved?.profile;
      setKnown(!!(p && saved?.url));
      if (!p) return;
      setProduct((v) => v || p.name || ""); setAudience((v) => v || p.audience || ""); setOutcome((v) => v || p.oneLiner || "");
      if (p.language) setLanguage(p.language);
      if (saved.url) setSite(saved.url);
    }).catch(() => setKnown(false));
    void loadRecent();
    fetch(`/api/social/dashboard?wsid=${encodeURIComponent(workspaceId())}`).then((r) => r.json()).then((d) => {
      if (d?.ok) setPlatforms([...new Set((d.accounts as { platform: string; status: string }[]).filter((a) => a.status === "connected").map((a) => a.platform))]);
    }).catch(() => {});
  }, [loadRecent]);

  // Back from paying. The payment is confirmed to us separately, usually within seconds, so
  // wait for that rather than take the address bar's word for it.
  useEffect(() => {
    const u = new URL(window.location.href);
    // Sent here by a suggestion on the dashboard, with what to film.
    const asked = u.searchParams.get("idea")?.trim();
    if (asked) { setIdea(asked.slice(0, 200)); u.searchParams.delete("idea"); window.history.replaceState({}, "", u.toString()); }
    if (!u.searchParams.has("subscribed")) { void loadVideo(); return; }
    u.searchParams.delete("subscribed");
    window.history.replaceState({}, "", u.toString());
    setPaying(true);
    let tries = 0;
    const t = setInterval(async () => {
      const d = await loadVideo();
      if (!d?.subscribed && ++tries < 10) return;
      clearInterval(t); setPaying(false);
      setNote(d?.subscribed ? `Thank you. You have ${d.left} videos to make.` : "Your payment is still being confirmed. Your videos appear here as soon as it is.");
    }, 2000);
    return () => clearInterval(t);
  }, [loadVideo]);

  // One idea a format, about their business. Kept for a week: the same site gives the same ones.
  useEffect(() => {
    if (!known || !product || !outcome || !audience || !site) return;
    const key = `cosmos.ugc.ideas.${kind}`, id = `${site}|${language}`;
    try {
      const had = JSON.parse(localStorage.getItem(key) || "null");
      if (had?.id === id && Date.now() - had.at < 7 * 86_400_000 && had.ideas?.length) { setIdeas(had.ideas); return; }
    } catch { /* Unreadable is the same as not there. */ }
    const stop = new AbortController();
    setIdeas([]); setThinking(true);
    fetch("/api/ugc", { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wsid: workspaceId(), op: "ideas", product, audience, outcome, site, language, kind }) })
      .then((r) => r.json()).then((d) => {
        if (!d?.ideas?.length) return;
        setIdeas(d.ideas);
        try { localStorage.setItem(key, JSON.stringify({ id, at: Date.now(), ideas: d.ideas })); } catch { /* They're made again next time. */ }
      }).catch(() => {}).finally(() => { if (!stop.signal.aborted) setThinking(false); });
    return () => stop.abort();
    // The brief can be edited after this. The ideas come from what the site said.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, kind, site, language]);

  // Their own pictures. A typed address is only read once they've used it.
  useEffect(() => {
    if (!known || !/^https?:\/\//i.test(site)) return;
    const stop = new AbortController();
    void sitePhotos(site, stop.signal).then((p) => { if (!stop.signal.aborted) setPhotos(p); });
    return () => stop.abort();
  }, [known, site]);

  // The short prompt bar, once the real one has scrolled away.
  useEffect(() => {
    const el = composer.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 7000); return () => clearTimeout(t); }, [note]);

  /* ---- asking ---- */
  const send = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/ugc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wsid: workspaceId(), ...body }) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || d.error) throw new Error(humanError(d, r.status));
    return d;
  }, []);
  const fail = (e: unknown) => setErr(e instanceof Error && e.message ? e.message : humanThrow(e));

  const generate = async () => {
    const typed = site.trim(), url = typed && !/^https?:\/\//i.test(typed) ? `https://${typed}` : typed;
    if (!idea.trim() && !url && !product.trim()) { setErr("Say what you want to show, or add your website."); box.current?.focus(); return; }
    const name = product.trim() || (url ? bare(url) : "");
    const brief = { kind, idea: idea.trim() || (name ? `Something worth posting about ${name}` : ""), product: name, audience, outcome, objection, creatorStyle, voiceStyle, site: url, language };
    const key = JSON.stringify([brief, format]);
    asked.current = { brief: key, times: asked.current.brief === key ? asked.current.times + 1 : 0 };
    const jobs = format === "any" ? MIX[kind].map((f) => ({ format: f, versions: 1 })) : [{ format, versions: 3 }];
    setBusy("gen"); setErr(null); setNote(null); setPkgs([]); setPicked(null); plain.current = false;
    top.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    // Each appears as it's written, so one slow answer doesn't hold up the other two.
    const got = await Promise.allSettled(jobs.map(async (j) => {
      const d = await send({ op: "generate", ...brief, ...j, attempt: asked.current.times });
      if (d.source !== "llm") plain.current = true;
      setPkgs((all) => [...all, d.package]);
      setPicked((p) => p ?? d.package.versions[0]?.id ?? null);
    }));
    if (got.every((g) => g.status === "rejected")) fail((got[0] as PromiseRejectedResult).reason);
    if (plain.current) setErr("Our writer is busy, so some of these are plain templates. Try again in a minute for ones about your business.");
    setBusy(null); setPlaying(true); void loadRecent();
  };

  const use = (f: UgcFormat, i?: Idea) => {
    setFormat(f); if (i) setIdea(i.idea);
    composer.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
    box.current?.focus({ preventScroll: true });
  };

  /* ---- footage ---- */
  const addFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try { setMedia(f.type.startsWith("video/") ? await loadClip(URL.createObjectURL(f)) : await loadPhoto(f)); if (take) setChosen((c) => ({ ...c, [take.v.id]: "yours" })); } catch (e) { fail(e); }
  };
  const record = async () => {
    if (stopRec) { stopRec(); return; }
    setErr(null);
    try {
      const stop = await recordScreen((clip) => { setStopRec(null); loadClip(URL.createObjectURL(clip)).then(setMedia).catch(fail); });
      setStopRec(() => stop);
    } catch (e) { if ((e as DOMException)?.name !== "NotAllowedError") setErr("Your screen can't be recorded in this browser. Record it another way and add the file."); }
  };

  /* ---- the posts ---- */
  // What can go behind the words, best first: theirs, then their site's, then the free ones that
  // suit the trade.
  const { ids: stock, fit } = useMemo(() => stockFor(`${product} ${outcome} ${audience}`, kind), [product, outcome, audience, kind]);
  const behinds: Behind[] = useMemo(() => [
    ...(media ? [{ key: "yours", from: "yours" as const, media, back: stockSrc(stock[0]) }] : []),
    ...photos.map((m, i) => ({ key: `site-${i}`, from: "site" as const, media: m, back: stockSrc(stock[i % stock.length]) })),
    ...stock.map((id) => ({ key: id, from: "stock" as const, media: null, back: stockSrc(id) })),
  ], [media, photos, stock]);
  // A wide picture on a site is nearly always a banner with words on it, and words over words
  // can't be read. Those are there to choose, but never put in on their own.
  const auto = useMemo(() => {
    if (behinds[0].from === "yours") return behinds.slice(0, 1);
    const clean = behinds.filter((b) => b.media && b.media.w <= b.media.h * 1.4 && Math.min(b.media.w, b.media.h) >= 500);
    return clean.length ? clean : behinds.filter((b) => b.from === "stock").slice(0, fit);
  }, [behinds, fit]);
  const behind = useCallback((i: number, key?: string) => behinds.find((b) => b.key === key) ?? auto[i % auto.length], [behinds, auto]);

  const takes: Take[] = useMemo(() => pkgs.flatMap((p) => p.versions.map((v) => ({ pkg: p, v }))).map(({ pkg, v }, i) => {
    const b = behind(i, chosen[v.id]), r = reelFor(v, pkg.brief.format, pkg.brief.product);
    const d = b.media?.kind === "video" ? (b.media.el as HTMLVideoElement).duration : 0;
    return { pkg, v, behind: b, reel: r.look === "talk" && d > 1 ? fitTo(r, Math.min(90, d)) : r };
  }), [pkgs, chosen, behind]);
  const take = takes.find((t) => t.v.id === picked) ?? takes[0] ?? null;
  const swap = (p: UgcPackage) => setPkgs((all) => all.map((x) => (x.id === p.id ? p : x)));
  const change = (patch: Partial<UgcVersion>) => { if (take) swap({ ...take.pkg, versions: take.pkg.versions.map((v) => (v.id === take.v.id ? { ...v, ...patch } : v)) }); };
  const save = async (body: Record<string, unknown>) => { if (take) try { await send({ op: "edit", id: take.pkg.id, versionId: take.v.id, ...body }); } catch (e) { fail(e); } };

  const talk = take?.reel.look === "talk", footage = take?.behind.media?.kind === "video", agentish = (take?.pkg.brief.kind ?? kind) === "agent";
  const gaps = take ? gapsIn(take.reel) : [];

  const download = async () => {
    if (!take) return;
    if (gaps.length) { setErr(`Fill in the marked part first: ${gaps[0].slice(1, -1)}`); return; }
    const stop = new AbortController(); stopMaking.current = stop;
    setMaking(0); setErr(null);
    try {
      const made = await makeFile(take.reel, { back: backImage(take.behind.back), media: take.behind.media, frame: agentish, font: getComputedStyle(document.querySelector(".ug")!).fontFamily, guides: false }, setMaking, stop.signal);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(made.blob);
      a.download = `${take.v.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "video"}.${made.ext}`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      setNote(made.ext === "webm" ? "Saved as a WebM file. If an app won't take it, make it again in Chrome or Safari for an MP4." : "Saved to your downloads.");
    } catch (e) { if ((e as DOMException)?.name !== "AbortError") fail(e); }
    finally { setMaking(null); }
  };

  const toDrafts = async () => {
    if (!take) return;
    setBusy("draft"); setErr(null);
    try {
      if (take.v.status !== "approved") swap((await send({ op: "approve", id: take.pkg.id, versionId: take.v.id })).package);
      const d = await send({ op: "to_draft", id: take.pkg.id, versionId: take.v.id, platforms, withAiVideo: !!take.v.videoJobId });
      setNote(d.message ?? "Sent to drafts.");
    } catch (e) { fail(e); } finally { setBusy(null); }
  };
  const copyScript = async () => {
    if (!take) return;
    const text = [take.v.hook.text, "", ...take.v.scenes.map((s, i) => `${i + 1}. ${s.line}\n   On screen: ${s.visual}`)].join("\n");
    try { await navigator.clipboard.writeText(text); setNote("Script copied."); } catch { setErr("Your browser blocked copying."); }
  };

  /* ---- cards ---- */
  const name = product || (site ? bare(site) : kind === "agent" ? "Your agent" : "Your business");
  const cards = useMemo(() => (kind === "agent" ? AGENT_ORDER : ORDER).map((f) => {
    const i = ideas.find((x) => x.format === f);
    return { f, meta: metaFor(f, kind), idea: i, reel: fromIdea(i ?? SAMPLES[f], f, name) };
  }), [ideas, kind, name]);
  const slide = (d: number) => rail.current?.scrollBy({ left: d * rail.current.clientWidth * 0.7, behavior: calm ? "auto" : "smooth" });

  return (
    <section className="ug">
      <div className="ug-glow" aria-hidden="true" />
      <header className="ug-top" ref={top}>
        <h1>UGC studio</h1>
        <div className="ug-topacts">
          {video?.on && video.signedIn && typeof video.left === "number" && Boolean(video.limit) && <span className="ug-left">{video.left} AI video{video.left === 1 ? "" : "s"} left</span>}
          <a className="ug-pill" href="/studio/creators">{icon(<><circle cx="9" cy="8" r="3.4" /><path d="M3 20c0-3.300 2.700-5.500 6-5.500s6 2.200 6 5.500" /><path d="M16 5.200a3.200 3.200 0 0 1 0 5.900M18 14.900c1.900.800 3 2.500 3 5.100" /></>)}Find creators</a>
        </div>
      </header>

      {paying && <p className="ug-toast" role="status">Confirming your payment…</p>}

      {busy === "gen" && !takes.length && (
        <div className="ug-writing" role="status">
          {[0, 1, 2].map((i) => <div key={i} className="ug-ghost" />)}
          <p>Reading {site ? bare(site) : "your idea"} and writing.</p>
        </div>
      )}

      {take && (
        <div className="ug-desk">
          <div className="ug-screen">
            <div className="ug-phone">
              <ReelView key={take.v.id} reel={take.reel} back={take.behind.back} media={take.behind.media} frame={agentish} play={playing && making === null} guides at={at} onTime={setClock} label={`${take.v.label}: ${take.reel.beats.map((b) => b.text).join(" ")}`} />
            </div>
            {!take.reel.still && (
              <div className="ug-ctl">
                <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>{playing ? icon(<path d="M8 5v14M16 5v14" />) : PLAY}</button>
                <input type="range" min={0} max={take.reel.seconds - 0.05} step={0.05} value={Math.min(clock, take.reel.seconds)} aria-label="Position" onChange={(e) => { setPlaying(false); setClock(+e.target.value); setAt({ t: +e.target.value }); }} />
                <span>{Math.round(take.reel.seconds)}s</span>
              </div>
            )}
          </div>

          <div className="ug-edit">
            {takes.length > 1 && (
              <div className="ug-takes" role="group" aria-label="Versions">
                {takes.map((t) => (
                  <button key={t.v.id} type="button" className={t.v.id === take.v.id ? "on" : ""} aria-pressed={t.v.id === take.v.id} onClick={() => { setPicked(t.v.id); setAt(null); setClock(0); setPlaying(true); }}>
                    <ReelView reel={t.reel} back={t.behind.back} media={t.behind.media} frame={agentish} play={false} label="" />
                    <span>{pkgs.length > 1 ? metaFor(t.pkg.brief.format, t.pkg.brief.kind).label : t.v.label}</span>
                  </button>
                ))}
                {busy === "gen" && <span className="ug-ghost" />}
              </div>
            )}

            {take.v.checks && <p className="ug-warn"><b>Check this is right:</b> {take.v.checks.join(", ")}. We couldn&apos;t find {take.v.checks.length === 1 ? "it" : "them"} on your site.</p>}

            <div className="ug-lines">
              {take.reel.title && ["poster", "reply", "headline", "split"].includes(take.reel.look) && (
                <label><span>{take.reel.look === "reply" ? "Question" : "Headline"}</span>
                  <textarea rows={1} value={take.v.hook.text} maxLength={200} onChange={(e) => change({ hook: { ...take.v.hook, text: e.target.value } })} onBlur={(e) => save({ hook: e.target.value })} /></label>
              )}
              {take.v.scenes.map((s, i) => (
                <label key={`${take.v.id}-${s.index}`} className={/\[/.test(s.line) ? "gap" : ""}>
                  <span>{talk ? `Shot ${i + 1}` : take.reel.look === "chat" ? (i % 2 ? name.split(" ")[0] : "Them") : i + 1}</span>
                  <textarea rows={1} value={s.line} maxLength={400}
                    onFocus={() => { const b = take.reel.beats.find((x) => x.text === s.line); if (b) { setPlaying(false); setAt({ t: b.at + b.sec * 0.5 }); setClock(b.at + b.sec * 0.5); } }}
                    onChange={(e) => change({ scenes: take.v.scenes.map((x) => (x.index === s.index ? { ...x, line: e.target.value } : x)) })}
                    onBlur={(e) => save({ scenes: [{ index: s.index, line: e.target.value }] })} />
                  {talk && s.visual && <em>{s.visual}</em>}
                </label>
              ))}
            </div>
            {gaps.length > 0 && <p className="ug-hint">The parts in brackets are for whoever is on camera to say in their own words. They have to be true. Type what they said and the captions will match.</p>}
            {take.reel.look === "chat" && !take.pkg.brief.kind && <p className="ug-hint">Post this as questions you get. It isn&apos;t a real customer&apos;s conversation, so don&apos;t say it is.</p>}

            <label className="ug-cap"><span>Caption</span>
              <textarea rows={3} value={take.v.caption} maxLength={3000} onChange={(e) => change({ caption: e.target.value })} onBlur={(e) => save({ caption: e.target.value })} />
              <em>{take.v.hashtags.join(" ")}</em></label>

            {take.reel.look !== "chat" && (
              <div className="ug-behind" role="group" aria-label="Behind the words">
                <span>Behind the words</span>
                <div>
                  <button type="button" className="ug-add" onClick={() => photoInput.current?.click()} aria-label="Add your own photo or clip">{icon(<path d="M12 5v14M5 12h14" />)}</button>
                  {behinds.slice(0, 14).map((b, i) => (
                    <button key={b.key} type="button" aria-pressed={b.key === take.behind.key} aria-label={`${b.from === "yours" ? "Yours" : b.from === "site" ? "From your site" : "Free photo"} ${i + 1}`} onClick={() => setChosen((c) => ({ ...c, [take.v.id]: b.key }))}
                      style={{ backgroundImage: b.media?.kind === "video" ? undefined : `url("${b.media ? (b.media.el as HTMLImageElement).src : stockSrc(b.key, true)}")` }}>{b.media?.kind === "video" ? PLAY : null}</button>
                  ))}
                </div>
                {take.behind.from === "stock" && <p className="ug-hint">This is a free stock photo. A real one of your {agentish ? "agent at work" : "place"} will do better.</p>}
              </div>
            )}

            <div className="ug-acts">
              {talk && !footage
                ? <button type="button" className="ug-go" onClick={() => photoInput.current?.click()}>Add the clip you filmed</button>
                : making === null
                  ? <button type="button" className="ug-go" onClick={download}>{take.reel.still ? "Download the picture" : "Download the video"}</button>
                  : <button type="button" className="ug-go" onClick={() => stopMaking.current?.abort()}><i style={{ width: `${making * 100}%` }} />Making it, {Math.round(making * 100)}%. Stop</button>}
              <button type="button" className="ug-pill" disabled={busy === "draft"} onClick={toDrafts}>{busy === "draft" ? "Sending…" : "Send to drafts"}</button>
              {talk && <button type="button" className="ug-pill" onClick={copyScript}>Copy script</button>}
              {talk && <a className="ug-pill" href="/studio/creators">Find someone to film it</a>}
            </div>
            {making !== null && !take.reel.still && <p className="ug-hint">It&apos;s recorded as it plays, so it takes {Math.round(take.reel.seconds)} seconds. Keep this tab open.</p>}
            {talk && !footage && <p className="ug-hint">{kind === "agent" ? "Record your screen below, or add a clip." : "Film it on your phone and add the file."} The captions go on for you.</p>}

            {take.pkg.brief.kind !== "agent" && (
              <details className="ug-ai">
                <summary>Make the footage with AI</summary>
                <ClipMaker key={take.v.id} pkgId={take.pkg.id} version={take.v} video={video} onPackage={swap} onMade={loadVideo} onUse={(src) => { loadClip(src).then((m) => { setMedia(m); setChosen((c) => ({ ...c, [take.v.id]: "yours" })); }).catch(fail); }} />
              </details>
            )}
          </div>
        </div>
      )}

      {!take && busy !== "gen" && (
        <div className="ug-stagewrap">
          <button type="button" className="ug-arrow" data-side="l" onClick={() => slide(-1)} aria-label="Earlier formats">{icon(<path d="M14.500 5.500 8 12l6.500 6.500" />)}</button>
          <div className="ug-rail" ref={rail}>
            {cards.slice(0, 8).map((c, i) => (
              <button key={c.f} type="button" className="ug-card" onClick={() => use(c.f, c.idea)} aria-label={`Use ${c.meta.label}`}>
                <ReelView reel={c.reel} back={small(behind(i).back)} media={behind(i).media} frame={kind === "agent"} play={!calm} label={c.meta.blurb} />
                <b>{c.meta.label}</b>
              </button>
            ))}
          </div>
          <button type="button" className="ug-arrow" data-side="r" onClick={() => slide(1)} aria-label="More formats">{icon(<path d="m9.500 5.500 6.500 6.500-6.500 6.500" />)}</button>
        </div>
      )}

      {!take && busy !== "gen" && <h2 className="ug-say">{kind === "agent" ? "Show what your agent does" : "Say it once"}{" "}<span>{kind === "agent" ? "in videos people can follow" : "and get posts you can put up today"}</span></h2>}

      <div className="ug-compose" ref={composer}>
        <div className="ug-kind" role="group" aria-label="What you're marketing">
          <button type="button" aria-pressed={kind === "business"} onClick={() => setKind("business")}>A business</button>
          <button type="button" aria-pressed={kind === "agent"} onClick={() => setKind("agent")}>An AI agent</button>
        </div>
        <div className="ug-ask">
          <textarea ref={box} value={idea} maxLength={600} aria-label="What do you want to make?" rows={3}
            placeholder={kind === "agent" ? "Show it sorting a messy inbox, from the first prompt to the last reply" : "Show the first reminder going out, from late invoice to paid"}
            onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void generate(); } }} />
          <div className="ug-tiles">
            {kind === "agent" && (
              <button type="button" className={"ug-tile" + (stopRec ? " rec" : "")} onClick={record}>{icon(stopRec ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <><rect x="3" y="5" width="18" height="12" rx="2.500" /><path d="M9 21h6" /></>)}{stopRec ? "Stop" : "Record screen"}</button>
            )}
            <button type="button" className={"ug-tile" + (media ? " has" : "")} onClick={() => photoInput.current?.click()}
              style={media?.kind === "image" ? { backgroundImage: `linear-gradient(rgba(8,11,9,.35),rgba(8,11,9,.6)),url(${(media.el as HTMLImageElement).src})` } : undefined}>
              {icon(media ? <path d="M5 12.500 10 17l9-10" /> : <path d="M12 5v14M5 12h14" />)}{media ? (media.kind === "video" ? "Your clip" : "Your photo") : "Photo or clip"}
            </button>
            {media && <button type="button" className="ug-x" onClick={() => { if (media.kind === "image") forgetPhoto(); setMedia(null); }}>Remove</button>}
            <input ref={photoInput} type="file" accept="image/*,video/*" hidden onChange={(e) => { void addFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>

        {known === false && (
          <label className="ug-site"><span>{kind === "agent" ? "Your agent's page" : "Your website"}</span>
            <input value={site} onChange={(e) => setSite(e.target.value)} placeholder={kind === "agent" ? "youragent.ai" : "yourcompany.com"} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
        )}

        {more && (
          <div className="ug-more">
            <label><span>What it is</span><input value={product} maxLength={120} onChange={(e) => setProduct(e.target.value)} placeholder="Latewren, invoice reminders" /></label>
            <label><span>Who it&apos;s for</span><input value={audience} maxLength={120} onChange={(e) => setAudience(e.target.value)} placeholder="Freelancers and small agencies" /></label>
            <label><span>What they get</span><input value={outcome} maxLength={200} onChange={(e) => setOutcome(e.target.value)} placeholder="Paid without chasing" /></label>
            <label><span>Why they hesitate</span><input value={objection} maxLength={200} onChange={(e) => setObjection(e.target.value)} placeholder="A reminder feels rude to send" /></label>
            <label><span>Who&apos;s on camera</span><select value={creatorStyle} onChange={(e) => setCreatorStyle(e.target.value as CreatorStyle)}>{CREATOR_STYLES.map((c) => <option key={c} value={c}>{CREATOR_STYLE_META[c].label}</option>)}</select></label>
            <label><span>How it sounds</span><select value={voiceStyle} onChange={(e) => setVoiceStyle(e.target.value as VoiceStyle)}>{VOICE_STYLES.map((v) => <option key={v} value={v}>{VOICE_STYLE_META[v].label}</option>)}</select></label>
          </div>
        )}

        {err && <p className="ug-err" role="alert">{err}</p>}

        <div className="ug-bar">
          <label className="ug-sel">{icon(<><path d="m12 4 8.500 4.500L12 13 3.500 8.500z" /><path d="m4 13 8 4.300 8-4.300" /></>)}<span className="sr-only">Format</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as UgcFormat | "any")}><option value="any">Any format</option>{UGC_FORMATS.map((f) => <option key={f} value={f}>{metaFor(f, kind).label}</option>)}</select></label>
          <label className="ug-sel"><span className="sr-only">Language</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)}>{LANGUAGE_CODES.map((c) => <option key={c} value={c}>{localeLabel(c)}</option>)}</select></label>
          <button type="button" className="ug-pill" aria-expanded={more} onClick={() => setMore((m) => !m)}>{more ? "Less" : "Details"}</button>
          <button type="button" className="ug-go" disabled={busy === "gen"} onClick={generate}>{busy === "gen" ? "Writing…" : take ? "Make more" : "Generate"}</button>
        </div>
      </div>
      {known && site && <p className="ug-from">{thinking ? `Reading ${bare(site)} for ideas…` : `Written from what ${bare(site)} says. Your photos and clips stay on this device.`}</p>}

      {recent.length > 0 && (
        <div className="ug-sec">
          <h2>Your posts</h2>
          <div className="ug-row">
            {recent.slice(0, 8).map((p, i) => p.versions[0] && (
              <button key={p.id} type="button" className="ug-card" onClick={() => { setPkgs([p]); setPicked(p.versions[0].id); setAt(null); setPlaying(true); top.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth" }); }}>
                <ReelView reel={reelFor(p.versions[0], p.brief.format, p.brief.product)} back={small(behind(i).back)} media={behind(i).media} frame={p.brief.kind === "agent"} play={false} label="" />
                <b>{metaFor(p.brief.format, p.brief.kind).label}</b>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="ug-sec">
        <div className="ug-sechead">
          <h2>{ideas.length ? `Ideas for ${name}` : "Formats"}</h2>
          <div className="ug-chips" role="group" aria-label="Kind of post">{GROUPS.map(([g, l]) => <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>{l}</button>)}</div>
        </div>
        <div className="ug-grid">
          {cards.filter((c) => group === "all" || c.meta.group === group).map((c, i) => <GridCard key={c.f} label={c.meta.label} text={c.idea?.idea ?? c.meta.blurb} reel={c.reel} back={small(behind(i).back)} media={behind(i).media} frame={kind === "agent"} calm={calm} onUse={() => use(c.f, c.idea)} />)}
        </div>
      </div>

      {away && (
        <button type="button" className="ug-dock" onClick={() => { composer.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" }); box.current?.focus({ preventScroll: true }); }}>
          <span>{idea || "What do you want to make?"}</span><i>{icon(<path d="m6 14 6-6 6 6" />)}</i>
        </button>
      )}
      {note && <p className="ug-toast" role="status">{note}</p>}
    </section>
  );
}

function GridCard({ label, text, reel, back, media, frame, calm, onUse }: { label: string; text: string; reel: Reel; back: string; media: Media | null; frame: boolean; calm: boolean; onUse: () => void }) {
  const [on, setOn] = useState(false);
  return (
    <button type="button" className="ug-card ug-gcard" onClick={onUse} onPointerEnter={() => setOn(true)} onPointerLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={() => setOn(false)}>
      <ReelView reel={reel} back={back} media={media} frame={frame} play={on && !calm} label="" />
      <b>{label}</b>
      <span className="ug-idea">{text}</span>
    </button>
  );
}
