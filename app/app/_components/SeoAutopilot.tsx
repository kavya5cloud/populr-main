"use client";

import { useCallback, useEffect, useState } from "react";
import { workspaceId } from "@/lib/store";

// SEO autopilot, in the dashboard's SEO tab.
//
// The audit above lists what's wrong; this is where it gets fixed without touching code.
// The first step is one button, "Fix my site": automatic mode, where Populr fixes broken
// titles and descriptions itself and each fix is listed here with an undo. Clicking it is
// the approval, as turning Populr on from a code editor is. Then one line goes on the site,
// with the steps for the platform it's built on, and this card says when the line is live.
// Setting it up step by step — every fix approved first — is still there for those who
// want it.

type Fix = { title?: string; description?: string; status: "suggested" | "approved" | "declined"; by?: "auto"; before?: { title: string | null; description: string | null } };
type Business = {
  type: string; name: string; description?: string; telephone?: string; email?: string; logo?: string;
  address?: { street?: string; locality?: string; region?: string; postalCode?: string; country?: string };
  openingHours?: string[]; sameAs?: string[];
};
type Cfg = {
  configured: true; site: string; enabled: boolean; auto?: boolean; business: Business | null; faq: { q: string; a: string }[];
  pages: Record<string, Fix>; seen: { count: number; lastAt: number | null; paths: string[] }; tag: string;
};

const TYPES: [string, string][] = [["LocalBusiness", "Local business"], ["Store", "Shop"], ["Restaurant", "Restaurant / café"], ["ProfessionalService", "Professional service"], ["Organization", "Company / online brand"]];
const emptyBiz: Business = { type: "LocalBusiness", name: "", address: {} };

function ago(t: number | null) {
  if (!t) return "never";
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

const hostOf = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

// Where the one line goes on the platforms small businesses actually use. "My developer"
// gives them a message to forward instead.
const PLATFORMS: { id: string; label: string; steps: string[] }[] = [
  { id: "wordpress", label: "WordPress", steps: ["Install the free WPCode plugin: Plugins → Add New, search “WPCode”.", "Open Code Snippets → Header & Footer.", "Paste the line into Header, then click Save Changes."] },
  { id: "shopify", label: "Shopify", steps: ["Go to Online Store → Themes.", "Next to your current theme, click ⋯ → Edit code.", "Open theme.liquid, paste the line just above </head>, then Save."] },
  { id: "wix", label: "Wix", steps: ["Go to Settings → Custom code. Wix needs a Premium plan and your own domain for this.", "Click + Add Custom Code and paste the line.", "Choose All pages and Head, then click Apply."] },
  { id: "squarespace", label: "Squarespace", steps: ["Go to Settings → Developer tools (Advanced on older sites) → Code injection.", "Paste the line into Header.", "Click Save."] },
  { id: "webflow", label: "Webflow", steps: ["Open Site settings → Custom code.", "Paste the line into Head code and save.", "Publish the site."] },
  { id: "code", label: "Own code", steps: ["Add the line inside the <head> of every page: app/layout.tsx in Next.js, index.html in most other setups.", "Deploy."] },
  { id: "developer", label: "My developer", steps: [] },
];

const developerNote = (host: string, tag: string) => `Hi, could you add this line to the <head> of every page on ${host}?

${tag}

It's Populr's SEO script. It adds structured data about the business and fixes broken page titles and descriptions. Nothing else on the site needs to change. Thanks!`;

type Checked = { path: string; outcome: "fixed" | "fine" | "skipped" | "failed"; reasons?: string[]; reason?: string };

/** What turning on did, in one sentence. */
function turnedOnNote(checked: Checked[]): string {
  const fixed = checked.filter((c) => c.outcome === "fixed").map((c) => c.path);
  const fine = checked.filter((c) => c.outcome === "fine").length;
  const parts = [
    fixed.length ? `Fixed ${fixed.length} page${fixed.length === 1 ? "" : "s"}: ${fixed.join(", ")}.` : "No page needed a new title or description.",
    fine ? `${fine} already had good ones.` : "",
  ];
  return `${parts.filter(Boolean).join(" ")} Add the line below to your site and they go live.`;
}

export default function SeoAutopilot({ url, prefill }: { url: string; prefill?: { name?: string; description?: string } }) {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [platform, setPlatform] = useState("wordpress");
  const [start, setStart] = useState<Business>(() => ({ ...emptyBiz, name: prefill?.name?.trim() ?? "", description: prefill?.description?.trim() || undefined }));
  const [loaded, setLoaded] = useState(false);
  const [biz, setBiz] = useState<Business>(emptyBiz);
  const [faq, setFaq] = useState<{ q: string; a: string }[]>([]);
  const [path, setPath] = useState("/");
  const [edits, setEdits] = useState<Record<string, { title: string; description: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const take = useCallback((d: Cfg | { configured: false }) => {
    if (!d.configured) { setCfg(null); return; }
    setCfg(d);
    setBiz(d.business ?? { ...emptyBiz, name: "" });
    setFaq(d.faq.length ? d.faq : []);
    setEdits(Object.fromEntries(Object.entries(d.pages).map(([p, f]) => [p, { title: f.title ?? "", description: f.description ?? "" }])));
  }, []);

  useEffect(() => {
    fetch(`/api/seo/autopilot?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" })
      .then((r) => r.json()).then((d) => { if (d?.ok) take(d); }).catch(() => {}).finally(() => setLoaded(true));
  }, [take]);

  // Waiting for the line to go live: look again every 10 seconds while this tab is visible,
  // for up to ten minutes, so the card turns green by itself.
  const waiting = !!cfg && cfg.enabled && cfg.seen.count === 0;
  useEffect(() => {
    if (!waiting) return;
    const until = Date.now() + 10 * 60_000;
    const t = setInterval(() => {
      if (Date.now() > until) return clearInterval(t);
      if (document.visibilityState !== "visible") return;
      fetch(`/api/seo/autopilot?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" })
        .then((r) => r.json()).then((d) => { if (d?.ok && d.configured && d.seen?.count > 0) take(d); }).catch(() => {});
    }, 10_000);
    return () => clearInterval(t);
  }, [waiting, take]);

  const turnOn = async () => {
    setBusy("turnon"); setNote(null);
    try {
      const r = await fetch("/api/seo/autopilot/turn-on", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wsid: workspaceId(), site: url, ...(start.name.trim() ? { business: { ...start, name: start.name.trim() } } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setNote(d.hint || d.detail || "That didn't go through. Try again."); return; }
      take(d);
      setNote(turnedOnNote(d.checked ?? []));
    } catch {
      setNote("That didn't go through. Check your connection and try again.");
    } finally { setBusy(null); }
  };

  const call = async (label: string, method: string, body?: object, query = "") => {
    setBusy(label); setNote(null);
    try {
      const r = await fetch(`/api/seo/autopilot${query}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify({ wsid: workspaceId(), ...body }) : undefined });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setNote(d.detail || "That didn't go through. Try again."); return false; }
      take(d);
      return true;
    } finally { setBusy(null); }
  };

  if (!loaded) return null;

  if (!cfg) {
    return (
      <section className="ap-card ap-start" id="fix-my-site">
        <div className="ap-head"><h3>Fix {hostOf(url)} automatically</h3><span className="ap-pill">Not set up</span></div>
        <p className="ap-lede">Populr checks your main pages, fixes broken titles and descriptions from what each page says, and tells Google who you are. It keeps fixing new pages as your site grows. Clicking the button approves these fixes; each one shows here with an undo.</p>
        <div className="ap-grid">
          <label>Business name<input value={start.name} onChange={(e) => setStart({ ...start, name: e.target.value })} placeholder="Rao's Bakery" /></label>
          <label>Type<select value={start.type} onChange={(e) => setStart({ ...start, type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="wide">What you do, in a sentence<textarea rows={2} value={start.description ?? ""} onChange={(e) => setStart({ ...start, description: e.target.value })} placeholder="Fresh bread and celebration cakes in Jayanagar, Bengaluru." /></label>
        </div>
        <p className="ap-fine">Check these. Google shows them about your business, so Populr uses only what you confirm here.</p>
        <div className="ap-row">
          <button className="ap-primary" disabled={!!busy} onClick={turnOn}>{busy === "turnon" ? "Checking your pages… up to a minute" : "Fix my site"}</button>
          <button className="ap-link" disabled={!!busy} onClick={() => call("start", "PUT", { site: url })}>Or set it up step by step, approving each fix</button>
        </div>
        {note && <p className="ap-note" role="status">{note}</p>}
      </section>
    );
  }

  const installed = cfg.seen.count > 0;
  const setAddr = (k: keyof NonNullable<Business["address"]>, v: string) => setBiz({ ...biz, address: { ...biz.address, [k]: v } });

  return (
    <section className="ap-card" id="fix-my-site">
      <div className="ap-head">
        <h3>SEO autopilot</h3>
        <span className={"ap-pill " + (cfg.enabled ? (installed ? "on" : "wait") : "")}>
          {!cfg.enabled ? "Off" : installed ? `Active on ${cfg.seen.paths.length} page${cfg.seen.paths.length === 1 ? "" : "s"}` : "Waiting for install"}
        </span>
        <label className="ap-switch">
          <input type="checkbox" checked={cfg.enabled} disabled={!!busy || (!cfg.enabled && !cfg.business)} onChange={(e) => call("toggle", "PUT", { enabled: e.target.checked })} />
          <span>{cfg.enabled ? "On" : "Off"}</span>
        </label>
      </div>
      <div className={"ap-auto" + (cfg.auto ? " on" : "")}>
        <p>
          {cfg.auto
            ? <><b>Automatic fixes are on.</b> Populr fixes broken page titles and descriptions itself — new pages too, as your site grows. Every fix is listed under step 3; undo any you don&apos;t want and Populr leaves that page alone.</>
            : <><b>Automatic fixes are off.</b> Fixes wait for your approval. Switch them on — or turn Populr on from VS Code or Cursor — and Populr fixes broken titles and descriptions itself.</>}
        </p>
        <label className="ap-switch">
          <input type="checkbox" checked={!!cfg.auto} disabled={!!busy} onChange={(e) => call("auto", "PUT", { auto: e.target.checked })} />
          <span>{cfg.auto ? "Automatic" : "Manual"}</span>
        </label>
      </div>
      {cfg.enabled && (installed ? (
        <p className="ap-live" role="status"><b>Live on your site.</b> Seen {ago(cfg.seen.lastAt)}, on {cfg.seen.paths.length} page{cfg.seen.paths.length === 1 ? "" : "s"}. Populr applies every fix through it from here.</p>
      ) : (
        <div className="ap-install">
          <h4>Add one line to your site</h4>
          <p className="ap-hint">The fixes go live the moment this line is on your pages. Where does your site live?</p>
          <div className="ap-platforms" role="tablist" aria-label="Your website platform">
            {PLATFORMS.map((pl) => (
              <button key={pl.id} role="tab" aria-selected={platform === pl.id} className={platform === pl.id ? "on" : ""} onClick={() => setPlatform(pl.id)}>{pl.label}</button>
            ))}
          </div>
          {platform === "developer" ? (
            <>
              <p className="ap-hint">Send them this. It has everything they need.</p>
              <pre className="ap-msg">{developerNote(hostOf(cfg.site), cfg.tag)}</pre>
              <button className="ap-secondary" onClick={() => navigator.clipboard?.writeText(developerNote(hostOf(cfg.site), cfg.tag)).then(() => setNote("Message copied."), () => setNote("Couldn't copy. Select the message and copy it."))}>Copy message</button>
            </>
          ) : (
            <>
              <div className="ap-tag"><code>{cfg.tag}</code><button className="ap-secondary" onClick={() => navigator.clipboard?.writeText(cfg.tag).then(() => setNote("Copied."), () => setNote("Couldn't copy. Select the line and copy it."))}>Copy</button></div>
              <ol className="ap-steps">{PLATFORMS.find((pl) => pl.id === platform)!.steps.map((st) => <li key={st}>{st}</li>)}</ol>
            </>
          )}
          <p className="ap-wait"><span className="ap-dot" aria-hidden="true" />Waiting for your site. This turns green the first time someone opens a page with the line.</p>
        </div>
      ))}
      {!cfg.business && <p className="ap-hint">Add your business details first — that&apos;s what it will tell Google.</p>}

      <details className="ap-step" open={!cfg.business}>
        <summary><b>1</b> Your business, as Google should know it</summary>
        <div className="ap-grid">
          <label>Type<select value={biz.type} onChange={(e) => setBiz({ ...biz, type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>Name<input value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} /></label>
          <label className="wide">What you do, in one or two sentences<textarea rows={2} value={biz.description ?? ""} onChange={(e) => setBiz({ ...biz, description: e.target.value })} /></label>
          <label>Phone<input value={biz.telephone ?? ""} onChange={(e) => setBiz({ ...biz, telephone: e.target.value })} placeholder="+91 98765 43210" /></label>
          <label>Email<input value={biz.email ?? ""} onChange={(e) => setBiz({ ...biz, email: e.target.value })} /></label>
          <label className="wide">Street address<input value={biz.address?.street ?? ""} onChange={(e) => setAddr("street", e.target.value)} /></label>
          <label>City<input value={biz.address?.locality ?? ""} onChange={(e) => setAddr("locality", e.target.value)} /></label>
          <label>State<input value={biz.address?.region ?? ""} onChange={(e) => setAddr("region", e.target.value)} /></label>
          <label>PIN code<input value={biz.address?.postalCode ?? ""} onChange={(e) => setAddr("postalCode", e.target.value)} /></label>
          <label>Country<input value={biz.address?.country ?? ""} onChange={(e) => setAddr("country", e.target.value)} placeholder="IN" /></label>
          <label className="wide">Opening hours, one per line<textarea rows={2} value={(biz.openingHours ?? []).join("\n")} onChange={(e) => setBiz({ ...biz, openingHours: e.target.value.split("\n") })} placeholder={"Mo-Sa 09:00-21:00\nSu 10:00-14:00"} /></label>
          <label className="wide">Your profiles elsewhere, one link per line<textarea rows={2} value={(biz.sameAs ?? []).join("\n")} onChange={(e) => setBiz({ ...biz, sameAs: e.target.value.split("\n") })} placeholder={"https://instagram.com/yourshop\nhttps://maps.google.com/…"} /></label>
        </div>
        <button className="ap-secondary" disabled={!!busy || !biz.name.trim()} onClick={() => call("biz", "PUT", { business: { ...biz, openingHours: biz.openingHours?.map((s) => s.trim()).filter(Boolean), sameAs: biz.sameAs?.map((s) => s.trim()).filter(Boolean) } })}>{busy === "biz" ? "Saving…" : "Save details"}</button>
      </details>

      <details className="ap-step">
        <summary><b>2</b> Questions customers ask <em>(optional)</em></summary>
        <p className="ap-hint">These can show under your homepage in search results. Answer them as you would in person.</p>
        {faq.map((f, i) => (
          <div key={i} className="ap-faq">
            <input placeholder="Question" value={f.q} onChange={(e) => setFaq(faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
            <textarea rows={2} placeholder="Answer" value={f.a} onChange={(e) => setFaq(faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
            <button className="ap-link" onClick={() => setFaq(faq.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <div className="ap-row">
          {faq.length < 10 && <button className="ap-link" onClick={() => setFaq([...faq, { q: "", a: "" }])}>+ Add a question</button>}
          <button className="ap-secondary" disabled={!!busy} onClick={() => call("faq", "PUT", { faq })}>{busy === "faq" ? "Saving…" : "Save questions"}</button>
        </div>
      </details>

      <details className="ap-step">
        <summary><b>3</b> Page titles and descriptions</summary>
        <p className="ap-hint">{cfg.auto
          ? "Populr reads each page and fixes a broken title or description from what's on it. Edit any fix, or undo it."
          : "Populr reads the page and drafts a title and description from what's on it. Edit freely; nothing changes on your site until you approve."}</p>
        <div className="ap-row">
          <input className="ap-path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/about" aria-label="Page path" />
          <button className="ap-secondary" disabled={!!busy} onClick={() => call("suggest", "POST", { path })}>{busy === "suggest" ? "Reading the page…" : "Draft a fix"}</button>
        </div>
        {Object.entries(cfg.pages).map(([p, f]) => f.status === "declined" ? (
          <div key={p} className="ap-page declined">
            <div className="ap-page-head"><code>{p}</code><span className="ap-pill">Undone</span></div>
            <p className="ap-hint">You undid Populr&apos;s fix here, so it leaves this page exactly as your site has it.</p>
          </div>
        ) : (
          <div key={p} className={"ap-page " + f.status}>
            <div className="ap-page-head"><code>{p}</code><span className={"ap-pill " + (f.status === "approved" ? "on" : "wait")}>{f.status !== "approved" ? "Waiting for you" : f.by === "auto" ? "Fixed automatically" : "Live"}</span></div>
            {f.before && <p className="ap-before">Was: <s>{f.before.title ?? "no title"}</s></p>}
            <label>Title <small>{(edits[p]?.title ?? "").length}/60</small><input value={edits[p]?.title ?? ""} onChange={(e) => setEdits({ ...edits, [p]: { ...edits[p], title: e.target.value } })} placeholder={f.by === "auto" && !f.title ? "Kept as your site has it" : undefined} /></label>
            <label>Description <small>{(edits[p]?.description ?? "").length}/158</small><textarea rows={2} value={edits[p]?.description ?? ""} onChange={(e) => setEdits({ ...edits, [p]: { ...edits[p], description: e.target.value } })} placeholder={f.by === "auto" && !f.description ? "Kept as your site has it" : undefined} /></label>
            <div className="ap-row">
              <button className="ap-primary" disabled={!!busy} onClick={() => call("approve", "PATCH", { path: p, ...edits[p] })}>{f.status === "approved" ? "Update" : "Approve"}</button>
              <button className="ap-link" disabled={!!busy} onClick={() => call("drop", "DELETE", undefined, `?wsid=${encodeURIComponent(workspaceId())}&path=${encodeURIComponent(p)}`)}>{cfg.auto ? "Undo" : "Remove"}</button>
            </div>
          </div>
        ))}
      </details>

      <details className="ap-step" open={!cfg.enabled && !!cfg.business && !installed}>
        <summary><b>4</b> The line on your site</summary>
        <div className="ap-tag"><code>{cfg.tag}</code><button className="ap-secondary" onClick={() => navigator.clipboard?.writeText(cfg.tag).then(() => setNote("Copied."))}>Copy</button></div>
        <p className="ap-hint">Put it in the &lt;head&gt; of every page. On Wix, Shopify, WordPress or Squarespace it goes in Settings → Custom code (or “header scripts”).</p>
        <p className="ap-hint">{installed ? `Seen running ${ago(cfg.seen.lastAt)}, on ${cfg.seen.paths.slice(0, 5).join(", ")}${cfg.seen.paths.length > 5 ? "…" : ""}.` : "Not seen yet — it shows here the first time someone opens a page with it."}</p>
        <p className="ap-fine">Google reads everything this applies. Some other search engines and link previews only read the page as first served, so they may still show the old title.</p>
      </details>

      {note && <p className="ap-note" role="status">{note}</p>}
    </section>
  );
}

/**
 * The pointer to "Fix my site": the autopilot sits in the SEO tab, where nobody found it.
 * Shows until the line is live on the site, then gets out of the way. On a phone the app
 * opens on the Company tab, so it's there too (phoneOnly).
 */
export function AutopilotNudge({ url, onOpen, phoneOnly = false }: { url: string; onOpen: () => void; phoneOnly?: boolean }) {
  const [state, setState] = useState<"none" | "start" | "install">("none");
  useEffect(() => {
    fetch(`/api/seo/autopilot?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setState(!d?.ok ? "none" : !d.configured ? "start" : d.enabled && d.seen?.count === 0 ? "install" : "none"))
      .catch(() => {});
  }, []);
  if (state === "none") return null;
  const open = () => {
    onOpen();
    setTimeout(() => document.getElementById("fix-my-site")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  return (
    <div className={"ap-nudge" + (phoneOnly ? " phone-only" : "")}>
      <div>
        <b>{state === "start" ? `Populr can fix ${hostOf(url)} for you` : "One step left: add one line to your site"}</b>
        <span>{state === "start" ? "Broken page titles and descriptions, fixed from what each page says. One click, and you can undo any fix." : "Your fixes are ready. They go live as soon as the line is on your pages."}</span>
      </div>
      <button className="ap-primary" onClick={open}>{state === "start" ? "Fix my site" : "Show me how"}</button>
    </div>
  );
}
