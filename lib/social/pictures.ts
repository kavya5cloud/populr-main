import { assetKey, ownsKey, PICTURE_MAX_BYTES, PICTURE_MIMES, storage } from "@/lib/creative/storage";
import type { Asset } from "./types";

// A picture on its way to a post. The bytes live in our own storage and the post carries only the
// key, so a job can be saved, retried and read in the database without a megabyte inside it.

export type PictureBytes = { bytes: Uint8Array; mime: string; width: number; height: number };
export type LoadPicture = (tenant: string, asset: Asset) => Promise<{ bytes: Uint8Array; mime: string } | null>;

/** LinkedIn's own limit. */
const MAX_PIXELS = 36_152_320;

/** What the file really is, from its first bytes. What the sender calls it is not evidence. */
export function measure(b: Uint8Array): { mime: (typeof PICTURE_MIMES)[number]; width: number; height: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) return { mime: "image/png", width: v.getUint32(16), height: v.getUint32(20) };
  if (b.length < 12 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const kind = b[i + 1];
    if (kind === 0xff) { i++; continue; }
    // The start-of-frame markers hold the size. C4, C8 and CC sit among them and don't.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { mime: "image/jpeg", height: v.getUint16(i + 5), width: v.getUint16(i + 7) };
    i += 2 + v.getUint16(i + 2);
  }
  return null;
}

/** A picture sent from the page as text. Null unless it really is a PNG or a JPEG of a sane size. */
export function readPicture(dataUrl: unknown): PictureBytes | null {
  const m = typeof dataUrl === "string" ? dataUrl.match(/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+=*)$/) : null;
  if (!m || m[1].length > PICTURE_MAX_BYTES * 1.4) return null;
  const bytes = new Uint8Array(Buffer.from(m[1], "base64")), is = measure(bytes);
  return is && is.width >= 100 && is.height >= 100 && is.width * is.height < MAX_PIXELS && bytes.length <= PICTURE_MAX_BYTES ? { bytes, ...is } : null;
}

/** Puts it in our storage, and gives back what a post needs to find it. */
export async function keepPicture(tenant: string, p: PictureBytes, altText: string, madeByAi = false): Promise<Asset> {
  const key = assetKey(tenant, "post-picture", p.mime === "image/png" ? "png" : "jpg");
  await storage().upload({ key, body: p.bytes, contentType: p.mime });
  return { id: key.split("/").pop()!, kind: "image", uri: key, mime: p.mime, altText, width: p.width, height: p.height, ...(madeByAi ? { madeByAi } : {}) };
}

/** The bytes for a post, or null. Never another workspace's, whatever key it was sent. */
export const loadPicture: LoadPicture = async (tenant, asset) => {
  if (!ownsKey(tenant, asset.uri)) return null;
  const stream = await storage().open(asset.uri);
  if (!stream) return null;
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer()), is = measure(bytes);
  return is ? { bytes, mime: is.mime } : null;
};
