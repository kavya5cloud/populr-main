import { draw, H, W, type Media, type Stage } from "./draw";
import type { Reel } from "@/lib/ugc/reel";

// Their photo, their clip, their screen, and the finished file.
//
// All of it happens in the browser. Nothing here is uploaded: a photo of someone's kitchen or a
// recording of their screen stays on their computer until they post it themselves.

const PHOTO_KEY = "cosmos.ugc.photo";
const MAX_SIDE = 1280;

const image = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const el = new Image(); el.onload = () => ok(el); el.onerror = () => no(new Error("image")); el.src = src; });

export async function loadPhoto(file: Blob): Promise<Media> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error("That photo can't be opened here. Try a JPG or PNG."); }
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const url = c.toDataURL("image/jpeg", 0.86);
  try { localStorage.setItem(PHOTO_KEY, url); } catch { /* No room. It still works until the page is closed. */ }
  return { kind: "image", el: await image(url), w: c.width, h: c.height };
}

export async function savedPhoto(): Promise<Media | null> {
  try {
    const url = localStorage.getItem(PHOTO_KEY);
    if (!url?.startsWith("data:image/")) return null;
    const el = await image(url);
    return { kind: "image", el, w: el.naturalWidth, h: el.naturalHeight };
  } catch { return null; }
}
export const forgetPhoto = () => { try { localStorage.removeItem(PHOTO_KEY); } catch { /* Nothing stored. */ } };

const once = (el: HTMLVideoElement, ev: string, ms = 8000) => new Promise<void>((ok, no) => {
  const t = setTimeout(() => no(new Error("That clip can't be opened here. Try an MP4.")), ms);
  el.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true });
  el.addEventListener("error", () => { clearTimeout(t); no(new Error("That clip can't be opened here. Try an MP4.")); }, { once: true });
});

async function open(src: string, muted: boolean): Promise<HTMLVideoElement> {
  const el = document.createElement("video");
  el.muted = muted; el.playsInline = true; el.loop = true; el.preload = "auto"; el.src = src;
  if (el.readyState < 2) await once(el, "loadeddata");
  // A browser's own recording doesn't say how long it is until someone looks at the end.
  if (!Number.isFinite(el.duration)) { const d = once(el, "seeked"); el.currentTime = 1e7; await d; const b = once(el, "seeked"); el.currentTime = 0; await b; }
  return el;
}

/** The photos on their own site, sent as data so they can be drawn and downloaded. */
export async function sitePhotos(site: string, signal: AbortSignal): Promise<Media[]> {
  const d = await fetch("/api/ugc/photos", { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ site }) }).then((r) => r.json()).catch(() => null);
  const all = await Promise.allSettled(((d?.photos ?? []) as string[]).filter((p) => p.startsWith("data:image/")).map(image));
  return all.flatMap((a) => (a.status === "fulfilled" ? [{ kind: "image" as const, el: a.value, w: a.value.naturalWidth, h: a.value.naturalHeight }] : []));
}

/** A clip from a file, a recording or the AI maker, by its address in this browser. */
export async function loadClip(src: string): Promise<Media> {
  const el = await open(src, true);
  void el.play().catch(() => undefined);
  return { kind: "video", el, w: el.videoWidth, h: el.videoHeight };
}

/** Records a window or tab. Resolves with a function that stops and hands back the clip. */
export async function recordScreen(onEnd: (clip: Blob) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
  const type = ["video/webm;codecs=vp9", "video/webm", "video/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 }), parts: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); if (parts.length) onEnd(new Blob(parts, { type: rec.mimeType })); };
  const stop = () => { if (rec.state !== "inactive") rec.stop(); };
  stream.getVideoTracks()[0].addEventListener("ended", stop);
  rec.start(500);
  return stop;
}

export type Made = { blob: Blob; ext: "mp4" | "webm" | "png" };

/** Draws the post at full size and records it. A video takes as long to make as it runs. */
export async function makeFile(reel: Reel, stage: Stage, onProgress: (k: number) => void, signal: AbortSignal): Promise<Made> {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d", { alpha: false })!;
  const clean: Stage = { ...stage, guides: false };
  if (reel.still) {
    draw(ctx, reel, 3, clean, 1);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
    if (!blob) throw new Error("The picture couldn't be saved. Try again.");
    return { blob, ext: "png" };
  }
  const type = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.4d0028", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error("This browser can't make videos. Try Chrome or Safari on a computer.");

  // Its own copy of the clip, from the start and with its sound, while the preview plays on.
  let clip: HTMLVideoElement | null = null, audio: AudioContext | null = null;
  const stream = c.captureStream(30);
  if (stage.media?.kind === "video") {
    clip = await open((stage.media.el as HTMLVideoElement).currentSrc, false);
    clean.media = { ...stage.media, el: clip };
    try {
      audio = new AudioContext();
      const out = audio.createMediaStreamDestination();
      audio.createMediaElementSource(clip).connect(out);
      out.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch { clip.muted = true; }
  }
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 }), parts: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const stopped = new Promise<void>((ok) => { rec.onstop = () => ok(); });
  try {
    draw(ctx, reel, 0, clean, 1);
    if (clip) await clip.play();
    rec.start(500);
    const began = performance.now();
    await new Promise<void>((ok, no) => {
      const frame = () => {
        if (signal.aborted) return no(new DOMException("Stopped", "AbortError"));
        const t = (performance.now() - began) / 1000;
        draw(ctx, reel, Math.min(t, reel.seconds - 0.01), clean, 1); onProgress(Math.min(1, t / reel.seconds));
        if (t >= reel.seconds) ok(); else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  } finally {
    if (rec.state !== "inactive") { rec.stop(); await stopped; }
    clip?.pause(); void audio?.close(); stream.getTracks().forEach((t) => t.stop());
  }
  return { blob: new Blob(parts, { type }), ext: type.startsWith("video/mp4") ? "mp4" : "webm" };
}
