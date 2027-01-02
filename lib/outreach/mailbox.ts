import { randomUUID } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import nodemailer from "nodemailer";
import { publicAddress } from "@/lib/net/safe-fetch";
import { PROVIDERS, runBy, type ProviderId } from "./providers";

// Sending one email from the owner's own mailbox.
//
// One person, one email, in plain text. No picture that reports back when it's opened, no links
// that count clicks: it is a letter. What matters most here is knowing whether it went, because
// "try again" after one that did go means a stranger gets it twice.

export type Login = { email: string; password: string; host: string; port: number };
export type Mail = { from: string; to: string; subject: string; text: string; /** The one this follows, so it lands under it. */ after?: string };
export type Went =
  | { ok: true; id: string; /** The line dropped after the whole letter was handed over. It probably went. */ unsure?: boolean }
  /** password: theirs isn't accepted any more. nobody: that address doesn't exist. refused: the mail server won't take it. busy: try later. */
  | { ok: false; why: "password" | "nobody" | "refused" | "busy"; said: string };

type Opts = NonNullable<Parameters<typeof nodemailer.createTransport>[0]> & Record<string, unknown>;
/** How the server is reached. Swapped in the tests for one on this machine. */
export type Dial = (l: Login) => Promise<Record<string, unknown>>;

/** To the address we looked up and checked, so the name can't lead somewhere private on the second look. */
const dial: Dial = async ({ host, port }) => ({
  host: await publicAddress(host), port, secure: port === 465, requireTLS: port !== 465, tls: { servername: host, minVersion: "TLSv1.2" },
});

async function line(l: Login, heard: (said: string) => void, d: Dial) {
  const quiet = (_: unknown, said?: unknown) => { if (typeof said === "string") heard(said); };
  return nodemailer.createTransport({
    ...(await d(l)), name: l.email.split("@")[1], auth: { user: l.email, pass: l.password },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 25_000, disableFileAccess: true, disableUrlAccess: true,
    // Nothing is logged. This only listens for the moment the letter is handed over.
    debug: true, logger: { level: () => undefined, trace: quiet, debug: quiet, info: () => undefined, warn: () => undefined, error: () => undefined, fatal: () => undefined },
  } as Opts);
}

type Failed = { code?: string; responseCode?: number; response?: string; command?: string };
const said = (e: Failed) => String(e.response ?? "").replace(/^\d{3}[ -]?(?:\d\.\d\.\d+)?\s*/, "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 140);

export async function sendMail(l: Login, m: Mail, d: Dial = dial): Promise<Went> {
  const domain = l.email.split("@")[1], id = `<${randomUUID()}@${domain}>`;
  let handed = false, t: Awaited<ReturnType<typeof line>> | null = null;
  try {
    t = await line(l, (s) => { if (s === "DATA") handed = true; }, d);
    await t.sendMail({
      from: { name: m.from, address: l.email }, to: m.to, subject: m.subject, text: m.text, messageId: id,
      ...(m.after ? { inReplyTo: m.after, references: [m.after] } : {}),
      // The button mail apps show next to a sender. It writes to the owner, like a reply would.
      headers: { "List-Unsubscribe": `<mailto:${l.email}?subject=unsubscribe>` },
    });
    return { ok: true, id };
  } catch (err) {
    const e = err as Failed, code = e.responseCode ?? 0;
    if (e.code === "EAUTH" || code === 535 || code === 534) return { ok: false, why: "password", said: said(e) };
    if (!code) return handed ? { ok: true, id, unsure: true } : { ok: false, why: "busy", said: "" };
    if (code < 500) return { ok: false, why: "busy", said: said(e) };
    const nobody = /5\.1\.[0-36]\b|no such|unknown|not exist|does ?n.t exist|not found|invalid (?:recipient|mailbox|address)|unavailable|user/i.test(String(e.response)) && e.command === "RCPT TO";
    return { ok: false, why: nobody ? "nobody" : "refused", said: said(e) };
  } finally { t?.close(); }
}

export type Checked = { ok: true; login: Login } | { ok: false; why: "password" | "unreachable" };
/** Logs in once, without sending anything. Some companies have more than one door, and only one is theirs. */
export async function checkLogin(email: string, password: string, where: { host: string; port: number }[], d: Dial = dial): Promise<Checked> {
  let refused = false;
  for (const w of where) {
    const login: Login = { email, password, ...w };
    let t: Awaited<ReturnType<typeof line>> | null = null;
    try { t = await line(login, () => undefined, d); await t.verify(); return { ok: true, login }; }
    catch (e) { if ((e as Failed).code === "EAUTH" || (e as Failed).responseCode === 535) refused = true; }
    finally { t?.close(); }
  }
  return { ok: false, why: refused ? "password" : "unreachable" };
}

export async function whoRuns(email: string, mx: typeof resolveMx = resolveMx): Promise<{ provider: ProviderId; region: string }> {
  const found = await mx(email.split("@")[1]).catch(() => []);
  return runBy([...found].sort((a, b) => a.priority - b.priority).map((x) => x.exchange));
}

const HOST = /^(?=.{4,120}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
/** The doors to try. For a company we don't know, the one they typed, and only on the two ports mail is handed in at. */
export function doors(provider: ProviderId, region: string, typed: { host?: string; port?: number }): { host: string; port: number }[] {
  if (provider !== "other") return PROVIDERS[provider].hosts.map((h) => ({ host: h.replace("{r}", region || "com"), port: PROVIDERS[provider].port }));
  const host = (typed.host ?? "").trim().toLowerCase();
  return HOST.test(host) && /[a-z]/i.test(host.split(".").at(-1)!) ? [{ host, port: typed.port === 587 ? 587 : 465 }] : [];
}
