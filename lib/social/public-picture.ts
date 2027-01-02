import { createHmac, timingSafeEqual } from "node:crypto";
import { assetKey, isValidKey, storage } from "@/lib/creative/storage";
import { SITE_URL, CANONICAL_HOST } from "@/lib/seo";

// A picture Instagram and Threads can fetch.
//
// They don't take a file. They take an address and come for the picture themselves, so it has to
// be reachable by somebody who isn't signed in. Our storage is private, and stays that way: this
// makes an address for one picture that stops working after an hour and can't be changed into the
// address of another.

const HOUR = 3_600_000;

function sign(part: string): string {
  const secret = process.env.SOCIAL_TOKEN_KEY || process.env.AUTH_SECRET || (process.env.NODE_ENV === "production" ? "" : "populr-dev");
  if (!secret) throw new Error("no key to sign picture addresses with");
  return createHmac("sha256", secret).update(`public-picture:${part}`).digest("base64url");
}

/** Where the other side will come from: the address that answers without sending it somewhere else. */
const origin = () => {
  const base = (process.env.SOCIAL_REDIRECT_BASE || SITE_URL).replace(/\/+$/, "");
  return base === "https://trypopulr.in" ? CANONICAL_HOST : base;
};

export function pictureToken(key: string, now = Date.now(), life = HOUR): string {
  const part = Buffer.from(JSON.stringify([key, now + life])).toString("base64url");
  return `${part}.${sign(part)}`;
}

/** The key inside, or null for anything we didn't sign or that is too old. */
export function readPictureToken(token: string, now = Date.now()): string | null {
  const [part, mac, ...more] = token.split(".");
  if (!part || !mac || more.length) return null;
  const want = Buffer.from(sign(part)), got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const [key, until] = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as [unknown, unknown];
    return typeof key === "string" && isValidKey(key) && typeof until === "number" && until > now ? key : null;
  } catch { return null; }
}

/** What Instagram takes: a JPEG between 4:5 and 1.91:1, no wider than 1440. */
const TALLEST = 4 / 5, WIDEST = 1.91, MAX_WIDTH = 1440;

/**
 * The same picture as a JPEG. One that is too tall or too wide gets a border in its own corner's
 * colour instead of being cut: the words on a card go right up to the edge.
 */
export async function asJpeg(bytes: Uint8Array, opts: { shape?: boolean } = {}): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp");
  const flat = await sharp(bytes).rotate().flatten({ background: "#ffffff" }).resize({ width: MAX_WIDTH, withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
  let img = sharp(flat.data);
  const { width, height } = flat.info, shape = width / height;
  if (opts.shape && (shape < TALLEST || shape > WIDEST)) {
    const [r, g, b] = await sharp(flat.data).extract({ left: 0, top: 0, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    const wide = shape < TALLEST ? Math.ceil(height * TALLEST) : width, high = shape > WIDEST ? Math.ceil(width / WIDEST) : height;
    const x = wide - width, y = high - height;
    img = sharp(await img.extend({ left: x >> 1, right: x - (x >> 1), top: y >> 1, bottom: y - (y >> 1), background: { r, g, b } }).toBuffer()).resize({ width: MAX_WIDTH, withoutEnlargement: true });
  }
  return new Uint8Array(await img.jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer());
}

/**
 * Puts a JPEG copy in our storage and gives the address it can be fetched from, for the next hour
 * unless told otherwise. A chat shows its pictures again whenever somebody scrolls back.
 */
export async function publicPicture(tenant: string, bytes: Uint8Array, o: { shape?: boolean; life?: number } = {}): Promise<string> {
  const key = assetKey(tenant, "post-picture", "jpg");
  await storage().upload({ key, body: await asJpeg(bytes, { shape: o.shape ?? true }), contentType: "image/jpeg" });
  return `${origin()}/api/social/picture/${pictureToken(key, Date.now(), o.life)}`;
}
