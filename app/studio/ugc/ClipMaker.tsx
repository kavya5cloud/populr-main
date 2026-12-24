"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { workspaceId } from "@/lib/store";
import { humanError, humanThrow } from "@/lib/ui/errors";
import type { UgcPackage, UgcVersion } from "@/lib/ugc/types";

// Turning one script into an AI-made clip.
//
// The shots are shown and can be changed before anything is spent, because the video can't be
// changed after. Every status below is one the server reported; nothing is timed or guessed.

export type VideoState = {
  on: boolean;
  signedIn?: boolean;
  /** On the UGC plan. */
  subscribed?: boolean;
  left?: number;
  limit?: number;
  refusal?: string | null;
  offer?: { price: number; videos: number } | null;
  /** The one-time pack, for someone who has never had videos. */
  pack?: { price: number; videos: number } | null;
};

const STATUS: Record<string, string> = {
  queued: "Queued", preparing: "Preparing", submitted: "Sent to be made", running: "Making the video",
  downloading: "Collecting the file", validating: "Checking the file",
};
const DONE = ["ready", "failed", "cancelled"];

export default function ClipMaker({ pkgId, version, video, onPackage, onMade, onUse }: {
  pkgId: string;
  version: UgcVersion;
  video: VideoState | null;
  onPackage: (p: UgcPackage) => void;
  /** A video was started, so the count of what's left has changed. */
  onMade: () => void;
  /** Put the finished clip behind the words. */
  onUse?: (src: string) => void;
}) {
  const saved = version.clip ?? [];
  const [shots, setShots] = useState<string[]>(saved);
  const [status, setStatus] = useState<string | null>(null);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nonce = useRef("take-1");
  const jobId = version.videoJobId ?? null;

  const poll = useCallback(async () => {
    if (!jobId) return;
    const d = await fetch(`/api/creative/${jobId}?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (!d?.ok) return;
    setStatus(d.status); setAssetId(d.assetId ?? null);
  }, [jobId]);

  useEffect(() => { setStatus(null); setAssetId(null); void poll(); }, [poll]);
  useEffect(() => {
    if (!jobId || (status && DONE.includes(status))) return;
    const t = setInterval(poll, 5000);
    return () => clearInterval(t);
  }, [jobId, status, poll]);

  const send = async (path: string, body: Record<string, unknown>) => {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ wsid: workspaceId(), id: pkgId, versionId: version.id, ...body }) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || d.error) throw new Error(humanError(d, r.status));
    return d;
  };

  const make = async () => {
    setBusy(true); setErr(null);
    try {
      if (shots.join("\n") !== saved.join("\n")) onPackage((await send("/api/ugc", { op: "edit", clip: shots })).package);
      const d = await send("/api/ugc/video", { nonce: nonce.current });
      nonce.current = `take-${Date.now().toString(36)}`;
      onPackage(d.package); setStatus(d.status); onMade();
    } catch (e) { setErr(e instanceof Error && e.message ? e.message : humanThrow(e)); }
    finally { setBusy(false); }
  };

  const making = !!jobId && !(status && DONE.includes(status));
  const src = assetId ? `/api/creative/assets/${assetId}?wsid=${encodeURIComponent(workspaceId())}` : null;

  return (
    <div className="ugc-clip">
      <p className="lw-hyp">A short clip of your product, your place and hands at work, made from these shots. It never shows a made-up customer: people recommending you should be real.</p>

      <ol className="ugc-shots">
        {shots.map((s, i) => (
          <li key={i}>
            <label>
              <span>Shot {i + 1}</span>
              <textarea className="mkt-input" rows={2} maxLength={240} value={s} disabled={busy || making}
                onChange={(e) => setShots((all) => all.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          </li>
        ))}
      </ol>

      {src && (
        <div className="ugc-made">
          <video className="cv-video" src={src} controls playsInline preload="metadata" />
          <p className="lw-hyp">When you post it, say it was made with AI. Populr adds &ldquo;Video created using AI&rdquo; to the caption for you when you send this to drafts.</p>
          {onUse && <button className="lwa-btn" type="button" onClick={() => onUse(src)}>Put it behind the words</button>}
          <a className="lwa-btn" href={src} download={`${version.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.mp4`}>Download</a>
        </div>
      )}

      {making && <p className="ugc-status" aria-live="polite"><span className="btn-spin" aria-hidden="true" />{STATUS[status ?? ""] ?? "Checking"}. This takes a few minutes, and you can leave this page.</p>}
      {(status === "failed" || status === "cancelled") && <p className="ugc-err" role="alert">That video didn&apos;t get made, so it doesn&apos;t count toward yours.</p>}
      {err && <p className="ugc-err" role="alert">{err}</p>}

      {video && !making && (
        !video.on ? <p className="lw-hyp">AI video isn&apos;t switched on yet. These shots also work as a list to film on a phone.</p>
        : !video.signedIn ? <a className="lwa-btn" href="/app?signin=1&next=/studio/ugc">Sign in to make this video</a>
        : <>
            {!video.refusal && (
              <div className="lwa-actions">
                <button className="st-card-cta st-card-gen" onClick={make} disabled={busy || !shots.some((s) => s.trim())}>{busy ? "Starting…" : jobId ? "Make another" : "Make this video"}</button>
                <span className="lw-muted">{video.left} of {video.limit} left</span>
              </div>
            )}
            {video.refusal && <p className="lw-hyp">{video.refusal}</p>}
            {video.pack && <a className="lwa-btn" href="/api/billing/checkout?plan=pack">Try {video.pack.videos} videos for ${video.pack.price}, once</a>}
            {video.offer && (video.refusal || (video.left ?? 0) <= 1) && (
              <a className="lwa-btn" href="/api/billing/checkout?plan=ugc">Get {video.offer.videos} videos a month for ${video.offer.price}</a>
            )}
          </>
      )}
    </div>
  );
}
