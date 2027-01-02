import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { checkLogin, doors, sendMail, whoRuns, type Login } from "@/lib/outreach/mailbox";
import { InMemoryMailboxRepo, NeonMailboxRepo, shownMailbox, type Kept, type MailboxRepo } from "@/lib/outreach/mailbox-store";
import { runBy } from "@/lib/outreach/providers";
import { InMemoryOutreachRepo, type OutreachRepo } from "@/lib/outreach/store";
import type { Plan } from "@/lib/outreach/types";

// Sending a cold email from the owner's own mailbox: once each, a few a day, and never twice
// because something broke halfway. The mail server here is a real one, small, on this machine.

/** How the server behaves for the next conversation, and what it was told. */
const srv = { mode: "ok" as "ok" | "badlogin" | "nobody" | "greylist" | "spam" | "drop-before" | "drop-after", got: [] as string[], logins: 0 };
let server: Server, port = 0;
beforeAll(async () => {
  server = createServer((s: Socket) => {
    let data = false, buf = "", mail = "";
    const say = (l: string) => s.write(`${l}\r\n`);
    s.on("error", () => undefined);
    say("220 test ready");
    s.on("data", (d) => {
      buf += d.toString("utf8");
      for (let i = buf.indexOf("\r\n"); i >= 0; i = buf.indexOf("\r\n")) {
        const l = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) {
          if (l !== ".") { mail += `${l}\n`; continue; }
          data = false;
          if (srv.mode === "drop-after") { srv.got.push(mail); s.destroy(); return; }
          if (srv.mode === "spam") { say("550 5.7.1 Message looks like spam"); continue; }
          srv.got.push(mail); say("250 2.0.0 queued");
        } else if (/^EHLO/i.test(l)) s.write("250-test\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (/^AUTH/i.test(l)) { srv.logins++; say(srv.mode === "badlogin" ? "535 5.7.8 Username and Password not accepted" : "235 ok"); }
        else if (/^MAIL/i.test(l)) { if (srv.mode === "drop-before") { s.destroy(); return; } say("250 ok"); }
        else if (/^RCPT/i.test(l)) say(srv.mode === "nobody" ? "550 5.1.1 No such user here" : srv.mode === "greylist" ? "451 4.7.1 Try again later" : "250 ok");
        else if (/^DATA/i.test(l)) { data = true; mail = ""; say("354 go on"); }
        else if (/^QUIT/i.test(l)) { say("221 bye"); s.end(); }
        else say("250 ok");
      }
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((ok) => { server.close(() => ok()); }));

const here = async () => ({ host: "127.0.0.1", port, secure: false, ignoreTLS: true });
const LOGIN: Login = { email: "asha@latewren.test", password: "abcd efgh", host: "smtp.latewren.test", port: 465 };
const MAIL = { from: "Asha", to: "hello@bluebell.test", subject: "Losing cash on late invoices?", text: "Hello,\n\nDo clients pay you late?\n\nAsha" };

const st = vi.hoisted(() => ({ session: { userId: "u1", email: "a@b.test" } as { userId: string; email: string } | null, repo: null as unknown, box: null as unknown, denied: null as unknown, mx: [] as string[], went: null as unknown, sent: [] as unknown[], real: true }));
vi.mock("@/lib/auth", () => ({ getSession: async () => st.session }));
vi.mock("@/lib/billing/gate", async (load) => ({ ...(await load<typeof import("@/lib/billing/gate")>()), requirePlan: async () => st.denied }));
vi.mock("@/lib/outreach/store", async (load) => ({ ...(await load<typeof import("@/lib/outreach/store")>()), outreachRepo: () => st.repo }));
vi.mock("@/lib/outreach/mailbox-store", async (load) => ({ ...(await load<typeof import("@/lib/outreach/mailbox-store")>()), mailboxRepo: () => st.box }));
vi.mock("@/lib/outreach/mailbox", async (load) => {
  const real = await load<typeof import("@/lib/outreach/mailbox")>();
  return { ...real,
    sendMail: (l: Login, m: never, d?: never) => { if (st.real) return real.sendMail(l, m, d); st.sent.push(m); return Promise.resolve(st.went); },
    checkLogin: (e: string, p: string, w: never, d?: never) => (st.real ? real.checkLogin(e, p, w, d) : Promise.resolve(st.went)),
    whoRuns: (e: string, mx?: never) => (st.real ? real.whoRuns(e, mx) : Promise.resolve(runBy(st.mx))) };
});
const route = await import("@/app/api/outreach/route");

beforeEach(() => { Object.assign(srv, { mode: "ok", got: [], logins: 0 }); Object.assign(st, { session: { userId: "u1", email: "a@b.test" }, repo: new InMemoryOutreachRepo(), box: new InMemoryMailboxRepo(), denied: null, mx: [], went: { ok: true, id: "<1@latewren.test>" }, sent: [], real: true }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("one email, to a real mail server", () => {
  it("arrives as a plain letter, with a way out of it, and nothing that watches the reader", async () => {
    const r = await sendMail(LOGIN, MAIL, here);
    expect(r).toMatchObject({ ok: true }); expect(r).not.toHaveProperty("unsure");
    const [m] = srv.got;
    expect(m).toMatch(/^From: Asha <asha@latewren\.test>$/m); expect(m).toMatch(/^To: hello@bluebell\.test$/m);
    expect(m).toMatch(/^List-Unsubscribe: <mailto:asha@latewren\.test\?subject=unsubscribe>$/m);
    expect(m).toMatch(/^Content-Type: text\/plain/m); expect(m).not.toMatch(/text\/html|<img|nodemailer/i);
    expect(m).toContain(`Message-ID: ${(r as { id: string }).id}`);
  });
  it("puts the second under the first", async () => {
    await sendMail(LOGIN, { ...MAIL, after: "<first@latewren.test>" }, here);
    expect(srv.got[0]).toMatch(/^In-Reply-To: <first@latewren\.test>$/m); expect(srv.got[0]).toMatch(/^References: <first@latewren\.test>$/m);
  });
  it("can't be made to write to somebody else by what is in the subject", async () => {
    await sendMail(LOGIN, { ...MAIL, subject: "Hi\r\nBcc: everyone@else.test" }, here);
    expect(srv.got[0]).not.toMatch(/^Bcc:/m);
  });
  it("says what went wrong, in the kinds that matter", async () => {
    for (const [mode, why] of [["badlogin", "password"], ["nobody", "nobody"], ["greylist", "busy"], ["spam", "refused"], ["drop-before", "busy"]] as const) {
      srv.mode = mode;
      expect(await sendMail(LOGIN, MAIL, here), mode).toMatchObject({ ok: false, why });
    }
    expect(srv.got).toEqual([]);
  });
  it("counts one as gone when the line drops after the letter was handed over", async () => {
    srv.mode = "drop-after";
    expect(await sendMail(LOGIN, MAIL, here)).toMatchObject({ ok: true, unsure: true });
  });
  it("won't connect to a server on a private network", async () => {
    expect(await sendMail({ ...LOGIN, host: "localhost" }, MAIL)).toMatchObject({ ok: false, why: "busy" });
    expect(await checkLogin(LOGIN.email, "x", [{ host: "127.0.0.1", port: 465 }, { host: "169.254.169.254", port: 587 }])).toEqual({ ok: false, why: "unreachable" });
    expect(srv.logins).toBe(0);
  });
});

describe("connecting a mailbox", () => {
  it("knows who runs it from where its mail arrives", async () => {
    for (const [x, provider] of [["aspmx.l.google.com", "google"], ["smtp.google.com.", "google"], ["mx.zoho.in", "zoho"], ["mx1.titan.email", "titan"], ["latewren-com.mail.protection.outlook.com", "microsoft"], ["mx1.hostinger.com", "hostinger"], ["mail.unknown.test", "other"], ["notgoogle.com", "other"]] as const)
      expect(runBy([x]).provider, x).toBe(provider);
    expect(await whoRuns("a@latewren.test", (async () => [{ priority: 20, exchange: "mail.old.test" }, { priority: 10, exchange: "mx.zoho.in" }]) as never)).toEqual({ provider: "zoho", region: "in" });
    expect(doors("zoho", "in", {})).toEqual([{ host: "smtppro.zoho.in", port: 465 }, { host: "smtp.zoho.in", port: 465 }]);
  });
  it("takes a typed server only by name, and only on the two ports for sending", () => {
    expect(doors("other", "", { host: "Mail.Latewren.test", port: 587 })).toEqual([{ host: "mail.latewren.test", port: 587 }]);
    expect(doors("other", "", { host: "mail.latewren.test", port: 22 })).toEqual([{ host: "mail.latewren.test", port: 465 }]);
    for (const host of ["", "localhost", "10.0.0.1", "a b.test", "http://x.test", "[::1]"]) expect(doors("other", "", { host }), host).toEqual([]);
  });
  it("logs in once without sending, and tells a wrong password from a wrong server", async () => {
    expect(await checkLogin(LOGIN.email, "right", [{ host: "x.test", port: 465 }], here)).toMatchObject({ ok: true, login: { host: "x.test", password: "right" } });
    srv.mode = "badlogin";
    expect(await checkLogin(LOGIN.email, "wrong", [{ host: "x.test", port: 465 }], here)).toEqual({ ok: false, why: "password" });
    expect(await checkLogin(LOGIN.email, "x", [{ host: "x.test", port: 465 }], async () => ({ host: "127.0.0.1", port: 1, secure: false }))).toEqual({ ok: false, why: "unreachable" });
    expect(srv.got).toEqual([]);
  });
});

const KEPT: Kept = { ...LOGIN, provider: "zoho", since: 5 };
for (const [name, make] of [["in memory", async () => ({ repo: new InMemoryMailboxRepo(), raw: async () => "" })], ["on a real Postgres", async () => {
  const pg = new PGlite();
  const sql = (async (s: TemplateStringsArray, ...v: unknown[]) => (await pg.query(s.reduce((q, part, i) => q + (i ? `$${i}` : "") + part, ""), v)).rows) as never;
  return { repo: new NeonMailboxRepo(sql), raw: async () => JSON.stringify((await pg.query("SELECT * FROM outreach_mailboxes")).rows) };
}]] as [string, () => Promise<{ repo: MailboxRepo; raw: () => Promise<string> }>][]) {
  it(`is kept for one account, locked, with one turn at a time, ${name}`, async () => {
    const { repo, raw } = await make();
    await repo.save("user:1", KEPT);
    expect(await repo.get("user:1")).toEqual(KEPT); expect(await repo.get("user:2")).toBeNull();
    expect(await raw()).not.toContain("abcd");
    expect(shownMailbox(KEPT)).toEqual({ email: KEPT.email, provider: "zoho", since: 5 });
    expect([await repo.turn("user:1", 100_000, 15_000), await repo.turn("user:1", 110_000, 15_000), await repo.turn("user:1", 115_000, 15_000), await repo.turn("user:2", 999_999, 1)]).toEqual([true, false, true, false]);
    await repo.drop("user:1"); expect(await repo.get("user:1")).toBeNull();
  });
}

const PLAN: Plan = { kind: "design studios", place: "", about: "late invoices", site: "latewren.test", brand: "Latewren", sender: "Asha", address: "", inbox: "gmail", aDay: 5, language: "en-IN", confirm: [], page: 0, filledOn: "",
  text: "Subject: Losing cash on late invoices?\n\nHi [first name],\n\n[One true thing you saw on their site.]\n\nDo clients pay you late? Latewren reminds them for you.\n\n[Your name]\n\nIf they don't answer in four days, send this:\n\nHi [first name],\n\nIs one late invoice worth more than $12?\n\n[Your name]" };
const DAY = 86_400_000;

describe("sending the list", () => {
  const post = async (body: unknown) => { const r = await route.POST(new NextRequest("https://x.test/api/outreach", { method: "POST", body: JSON.stringify(body) })); return { status: r.status, d: await r.json() }; };
  const repo = () => st.repo as OutreachRepo;
  const start = async (n = 1) => {
    st.real = false;
    await repo().savePlan("user:u1", PLAN); await (st.box as MailboxRepo).save("user:u1", KEPT);
    for (let i = 0; i < n; i++) await repo().add("user:u1", { host: `s${i}.test`, stage: "ready", name: `Studio ${i}`, url: "", email: `hello@s${i}.test`, why: "", pasted: false }, i);
    return (await repo().people("user:u1")).map((p) => p.id).reverse();
  };
  const at = async (id: string) => repo().person("user:u1", id);

  it("sends one to one person, as it reads on the screen, and keeps it as it went", async () => {
    const [id] = await start();
    const { status, d } = await post({ op: "send", id });
    expect(status).toBe(200); expect(d).toMatchObject({ sent: id, canSend: 19, mailbox: { email: "asha@latewren.test", provider: "zoho" } });
    expect(JSON.stringify(d)).not.toContain("abcd");
    expect(st.sent).toEqual([{ from: "Asha", to: "hello@s0.test", subject: "Losing cash on late invoices?", text: expect.stringMatching(/^Hi Studio 0 team,[\s\S]*I won't write again\.\n\nAsha$/) }]);
    expect(await at(id)).toMatchObject({ stage: "sent", mid: "<1@latewren.test>", own: expect.stringContaining("Studio 0") });
  });
  it("never sends the same one twice, however it is asked", async () => {
    const [id] = await start();
    vi.spyOn(st.box as MailboxRepo, "turn").mockResolvedValue(true);
    const all = await Promise.all([post({ op: "send", id }), post({ op: "send", id }), post({ op: "send", id })]);
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409]); expect(st.sent).toHaveLength(1);
    expect((await post({ op: "send", id })).d.error).toBe("too_soon");
  });
  it("leaves a gap between two", async () => {
    const [a, b] = await start(2);
    await post({ op: "send", id: a });
    expect((await post({ op: "send", id: b })).d.error).toBe("too_fast");
    expect(await at(b)).toMatchObject({ stage: "ready" }); expect(st.sent).toHaveLength(1);
  });
  it("stops at twenty new people in a day", async () => {
    const ids = await start(21);
    vi.spyOn(st.box as MailboxRepo, "turn").mockResolvedValue(true);
    for (const id of ids.slice(0, 20)) expect((await post({ op: "send", id })).status).toBe(200);
    expect(await post({ op: "send", id: ids[20] })).toMatchObject({ status: 429, d: { error: "enough_today" } });
    expect(st.sent).toHaveLength(20);
  });
  it("puts one back when it didn't go, and says why", async () => {
    const [id] = await start();
    vi.spyOn(st.box as MailboxRepo, "turn").mockResolvedValue(true);
    for (const [why, status, error] of [["password", 409, "bad_login"], ["busy", 503, "mail_busy"], ["refused", 422, "mail_refused"]] as const) {
      st.went = { ok: false, why, said: "Nope" };
      expect(await post({ op: "send", id }), why).toMatchObject({ status, d: { error } });
      expect(await at(id), why).toMatchObject({ stage: "ready", sentAt: null, own: "" });
    }
  });
  it("takes an address that doesn't exist off the list and carries on", async () => {
    const [id] = await start();
    st.went = { ok: false, why: "nobody", said: "No such user" };
    expect(await post({ op: "send", id })).toMatchObject({ status: 200, d: { gone: id, canSend: 20 } });
    expect(await at(id)).toMatchObject({ stage: "skipped", why: "Their mail server says this address doesn't exist." });
  });
  it("sends the second after four days, under the first, and then no more", async () => {
    const [id] = await start();
    await repo().change("user:u1", id, ["ready"], { stage: "sent", sentAt: Date.now() - 5 * DAY, mid: "<first@latewren.test>" });
    expect((await post({ op: "send", id })).status).toBe(200);
    expect(st.sent[0]).toMatchObject({ subject: "Re: Losing cash on late invoices?", after: "<first@latewren.test>", text: expect.stringContaining("worth more than $12") });
    expect(await at(id)).toMatchObject({ stage: "followed" });
    expect((await post({ op: "send", id })).d.error).toBe("moved_on"); expect(st.sent).toHaveLength(1);
  });
  it("never writes to one that said no, or one on somebody else's list", async () => {
    const [id] = await start();
    await repo().change("user:u1", id, ["ready"], { stage: "no" });
    expect((await post({ op: "send", id })).status).toBe(409);
    st.session = { userId: "u2", email: "c@d.test" }; await repo().savePlan("user:u2", PLAN); await (st.box as MailboxRepo).save("user:u2", KEPT);
    expect((await post({ op: "send", id })).status).toBe(404);
    expect(st.sent).toEqual([]);
  });
  it("needs an account, a plan that covers it, and a mailbox", async () => {
    const [id] = await start();
    await (st.box as MailboxRepo).drop("user:u1");
    expect((await post({ op: "send", id })).d.error).toBe("no_mailbox");
    st.denied = new Response(JSON.stringify({ error: "trial_ended" }), { status: 402 });
    expect((await post({ op: "send", id })).status).toBe(402);
    st.session = null;
    expect((await post({ op: "send", id })).status).toBe(401);
    expect(st.sent).toEqual([]);
  });
  it("connects, answers without the password, and disconnects", async () => {
    await start(); await (st.box as MailboxRepo).drop("user:u1");
    st.mx = ["mx.zoho.in"];
    expect((await post({ op: "whose", email: "asha@latewren.test" })).d).toEqual({ ok: true, provider: "zoho" });
    st.went = { ok: false, why: "password" };
    expect((await post({ op: "mailbox", email: "asha@latewren.test", password: "nope" })).d).toMatchObject({ error: "bad_login", hint: expect.stringContaining("app password") });
    st.went = { ok: true, login: LOGIN };
    const { d } = await post({ op: "mailbox", email: "asha@latewren.test", password: "abcd efgh" });
    expect(d.mailbox).toMatchObject({ email: "asha@latewren.test", provider: "zoho" }); expect(JSON.stringify(d)).not.toContain("abcd");
    expect((await post({ op: "unmailbox" })).d.mailbox).toBeNull();
    st.mx = ["x.mail.protection.outlook.com"];
    expect((await post({ op: "mailbox", email: "asha@latewren.test", password: "x" })).d.error).toBe("not_there");
  });
});
