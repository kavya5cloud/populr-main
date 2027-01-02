import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { requirePlan } from "@/lib/billing/gate";
import { aiGate, giveBack } from "@/lib/billing/meter";
import { isLanguageCode, languageCode } from "@/lib/i18n/languages";
import { searchConfigured } from "@/lib/outreach/find";
import { writeLine } from "@/lib/outreach/line";
import { addList, findMore, type Seen } from "@/lib/outreach/list";
import { checkLogin, doors, sendMail, whoRuns } from "@/lib/outreach/mailbox";
import { mailboxRepo, shownMailbox } from "@/lib/outreach/mailbox-store";
import { PROVIDER_IDS, PROVIDERS } from "@/lib/outreach/providers";
import { outreachRepo } from "@/lib/outreach/store";
import { A_DAY, again, EMAIL, fill, GAP_MS, gapsIn, hostOf, INBOXES, isDue, letterOf, letterText, MOST_A_DAY, MOST_SENT_A_DAY, NEXT, readList, STAGES, type Plan, type Stage } from "@/lib/outreach/types";
import { isSafePublicUrl, rateLimit } from "@/lib/throttle";
import { readSite, SiteUnreadable } from "@/lib/work/site";
import { writeJob } from "@/lib/work/write";

export const runtime = "nodejs";
export const maxDuration = 60;

// Cold email: the plan, the list, and each email on it.
//
// Signed in only. The searches cost money, and a tool that writes to strangers should belong to
// somebody. "send" sends one email to one person, from the mailbox they connected, and is asked
// for by name each time. "stage" is the owner telling us they sent one themselves.

const NO_STORE = { "Cache-Control": "no-store" };
const DAY = 86_400_000;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Keeps the line breaks: this one is an email. */
const letter = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[^\S\n]+\n/g, "\n").trim().slice(0, max) : "");
const say = (status: number, error: string, hint: string) => NextResponse.json({ error, hint }, { status, headers: NO_STORE });
const pick = <T extends string | number>(v: unknown, from: readonly T[], or: T): T => from.find((x) => x === v) ?? or;

async function view(ws: string, more: Record<string, unknown> = {}) {
  const repo = outreachRepo();
  const since = Date.now() - DAY;
  const [plan, people, written, sent, mailbox] = await Promise.all([repo.plan(ws), repo.people(ws), repo.writtenSince(ws, since), repo.sentSince(ws, since), mailboxRepo().get(ws)]);
  return NextResponse.json({ ok: true, signedIn: true, search: searchConfigured(), plan, people, mailbox: shownMailbox(mailbox), left: Math.max(0, MOST_A_DAY - written), canSend: Math.max(0, Math.min(MOST_A_DAY - sent.first, MOST_SENT_A_DAY - sent.first - sent.second)), ...more }, { headers: NO_STORE });
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  // The dashboard only wants to know whether there's something to do here.
  if (req.nextUrl.searchParams.has("count")) {
    const people = session ? await outreachRepo().people(`user:${session.userId}`).catch(() => []) : [], now = Date.now();
    return NextResponse.json({ ok: true, due: people.filter((p) => isDue(p, now)).length, ready: people.filter((p) => p.stage === "ready").length }, { headers: NO_STORE });
  }
  if (!session) return NextResponse.json({ ok: true, signedIn: false, search: searchConfigured(), plan: null, people: [], mailbox: null, left: 0, canSend: 0 }, { headers: NO_STORE });
  try { return await view(`user:${session.userId}`); }
  catch { return say(503, "state_unavailable", "Your list didn't load. Try again in a moment."); }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return say(401, "sign_in_required", "Create a free account first, so your list is saved and only you can see it.");
  const limit = rateLimit(`outreach:${session.userId}`, 60);
  if (!limit.allowed) return say(429, "rate_limited", "That's a lot at once. Try again in a minute.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return say(400, "bad_request", "Reload the page and try again.");
  if (body.watch !== true || (body.op !== "fill" && body.op !== "add")) return work(req, session, body);

  // Someone is watching: each website as it's opened, a line at a time, then the list as usual.
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(c) {
      const put = (e: unknown) => { try { c.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)); } catch { /* they left; what was found is saved */ } };
      const r = await work(req, session, body, put);
      put({ t: "end", status: r.status, d: await r.json() });
      try { c.close(); } catch { /* they left */ }
    },
  }), { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}

async function work(req: NextRequest, session: { userId: string }, body: Record<string, unknown>, watch?: (e: Seen) => void): Promise<NextResponse> {
  const ws = `user:${session.userId}`, repo = outreachRepo(), now = Date.now();
  try {
    if (body.op === "plan") {
      const had = await repo.plan(ws);
      const kind = text(body.kind, 60), place = text(body.place, 60), about = text(body.about, 140), sender = text(body.sender, 60), site = text(body.site, 300);
      if (kind.length < 3) return say(422, "missing", "Say what kind of business to write to, for example design studios.");
      if (about.length < 3) return say(422, "missing", "Say what problem you solve for them.");
      if (!sender) return say(422, "missing", "Add your name. Every email is signed with it.");
      const url = /^https?:\/\//i.test(site) ? site : `https://${site}`;
      if (!site || !isSafePublicUrl(url)) return say(422, "missing", "Add your website first, so the email is about your business.");
      const language = isLanguageCode(body.language) ? body.language : had?.language ?? languageCode(null);
      const brought = letter(body.text, 6_000), host = hostOf(url);
      // The wording belongs to what it was written about.
      const same = had && had.about === about && had.kind === kind && had.site === host && had.language === language;
      const plan: Plan = {
        kind, place, about, sender, site: host, language,
        brand: text(body.brand, 80) || had?.brand || host,
        address: text(body.address, 200),
        inbox: pick(body.inbox, INBOXES, "gmail"), aDay: pick(body.aDay, A_DAY, 5),
        text: /^Subject:/m.test(brought) ? brought : same ? had.text : "",
        confirm: same ? had.confirm : [],
        page: had && had.kind === kind && had.place === place ? had.page : 0,
        filledOn: had?.filledOn ?? "",
      };
      await repo.savePlan(ws, plan);
      return await view(ws);
    }

    if (body.op === "whose" || body.op === "mailbox") {
      const email = text(body.email, 200).toLowerCase();
      if (!EMAIL.test(email)) return say(422, "bad_email", "That doesn't look like an email address.");
      const ran = await whoRuns(email);
      if (body.op === "whose") return NextResponse.json({ ok: true, provider: ran.provider }, { headers: NO_STORE });

      const tries = rateLimit(`outreach-mailbox:${session.userId}`, 8, 600_000);
      if (!tries.allowed) return say(429, "rate_limited", "That's a few tries in a row, and your email company may lock the mailbox. Wait ten minutes.");
      const provider = pick(body.provider, PROVIDER_IDS, ran.provider), p = PROVIDERS[provider];
      if (p.not) return say(422, "not_there", p.not);
      const typed = typeof body.password === "string" ? body.password.trim().slice(0, 200) : "", password = p.password === "app" ? typed.replace(/\s+/g, "") : typed;
      if (!password) return say(422, "missing", p.password === "app" ? "Paste the app password." : "Type the password of this mailbox.");
      const where = doors(provider, ran.region, { host: text(body.host, 120), port: Number(body.port) });
      if (!where.length) return say(422, "missing", "Add the name of the outgoing mail server, like smtp.example.com.");
      const c = await checkLogin(email, password, where);
      if (!c.ok) return c.why === "password"
        ? say(422, "bad_login", p.password === "app" ? `${p.name} didn't accept that. It has to be an app password, and not the one you log in with.` : `${provider === "other" ? "The mail server" : p.name} didn't accept that password for ${email}.`)
        : say(422, "unreachable", "The mail server didn't answer. Check its name, or try again in a minute.");
      await mailboxRepo().save(ws, { ...c.login, provider, since: now });
      return await view(ws);
    }
    if (body.op === "unmailbox") { await mailboxRepo().drop(ws); return await view(ws); }

    const plan = await repo.plan(ws);
    if (!plan) return say(409, "no_plan", "Say who to write to first.");

    if (body.op === "wording") {
      const denied = await aiGate(req, { siteUrl: `https://${plan.site}` });
      if (denied) return denied;
      try {
        const title = /^email\b/i.test(plan.about) ? plan.about : `Email ${plan.kind} about ${plan.about}`;
        const work = await writeJob(await readSite(`https://${plan.site}`), { id: "outreach", agent: "outreach", title, why: "" }, {
          brand: plan.brand, lang: plan.language, salt: String(now), signal: AbortSignal.any([req.signal, AbortSignal.timeout(50_000)]),
        });
        if (!work) { await giveBack(req); return say(503, "ai_temporarily_unavailable", "The writer is busy right now. Try again in a minute."); }
        await repo.savePlan(ws, { ...plan, text: work.text, confirm: work.confirm });
      } catch (e) {
        await giveBack(req);
        if (e instanceof SiteUnreadable) return say(422, "page_unreadable", "Your site didn't open just now, so there was nothing to write from. Try again in a minute.");
        throw e;
      }
      return await view(ws);
    }

    if (body.op === "words") {
      const t = letter(body.text, 6_000), l = letterOf(t);
      if (!l.subject || l.first.length < 20) return say(422, "missing", 'Keep the first line as "Subject:" and the email under it.');
      await repo.savePlan(ws, { ...plan, text: t, confirm: plan.confirm.filter((c) => t.includes(c)) });
      return await view(ws);
    }

    if (body.op === "fill") {
      if (!plan.text) return say(409, "no_wording", "Write the email first, then find people to send it to.");
      if (!searchConfigured()) return say(503, "search_off", "Searching isn't on yet. Paste the websites you have in mind and Populr does the rest.");
      const today = typeof body.today === "string" && /^\d{4}-\d\d-\d\d$/.test(body.today) ? body.today : new Date(now).toISOString().slice(0, 10);
      const often = rateLimit(`outreach-find:${session.userId}`, 12, 3_600_000);
      if (!often.allowed) return say(429, "rate_limited", "That's a lot of searches for one hour. Try again later.");
      const left = MOST_A_DAY - (await repo.writtenSince(ws, now - DAY));
      if (left <= 0) return say(429, "enough_today", `That's ${MOST_A_DAY} emails written today, and more than that starts to look like spam. Come back tomorrow.`);
      // A search costs us about what an AI action does, so it's counted as one.
      const denied = await aiGate(req, { siteUrl: `https://${plan.site}` });
      if (denied) return denied;
      const found = await findMore(ws, repo, plan, Math.min(plan.aDay, left), { signal: req.signal, now, watch });
      if (found.problem) {
        await giveBack(req);
        return found.problem === "off" ? say(503, "search_off", "Searching isn't working right now. Paste the websites you have in mind and Populr does the rest.") : say(503, "search_busy", "The search didn't answer. Try again in a minute.");
      }
      await repo.savePlan(ws, { ...plan, page: found.page, filledOn: today });
      return await view(ws, { added: found.added, looked: found.looked, dry: !!found.dry });
    }

    if (body.op === "add") {
      if (!plan.text) return say(409, "no_wording", "Write the email first, then add people to send it to.");
      const list = readList(typeof body.list === "string" ? body.list : "").filter((l) => l.host.includes("@") || isSafePublicUrl(`https://${l.host}`));
      if (!list.length) return say(422, "missing", "Paste websites or email addresses, one on each line.");
      const r = await addList(ws, repo, list, { now, watch });
      return await view(ws, { added: r.added, refused: r.refused });
    }

    const id = text(body.id, 60), person = id ? await repo.person(ws, id) : null;
    if (!person) return say(404, "not_found", "That business isn't on your list any more. Reload the page.");

    if (body.op === "line") {
      if (person.stage !== "found") return await view(ws);
      if ((await repo.writtenSince(ws, now - DAY)) >= MOST_A_DAY) return say(429, "enough_today", `That's ${MOST_A_DAY} emails written today, and more than that starts to look like spam. The rest wait here for tomorrow.`);
      const pages = await repo.pagesOf(ws, id);
      if (!pages.some((p) => p.text)) {
        await repo.change(ws, id, ["found"], { stage: "ready", writtenAt: now, pages: null });
        return await view(ws);
      }
      const denied = await aiGate(req, { siteUrl: `https://${plan.site}` });
      if (denied) return denied;
      const l = await writeLine(plan, person.host, pages, AbortSignal.any([req.signal, AbortSignal.timeout(40_000)]));
      if (!l) { await giveBack(req); return say(503, "ai_temporarily_unavailable", "The writer is busy right now. Try again in a minute."); }
      await repo.change(ws, id, ["found"], l.fits || person.pasted
        ? { stage: "ready", line: l.line, quote: l.quote, quoteUrl: l.quoteUrl, writtenAt: now, pages: null }
        : { stage: "skipped", why: l.why ? `Not a match: ${l.why}` : "Not the kind of business you asked for.", writtenAt: now, pages: null });
      return await view(ws);
    }

    if (body.op === "edit") {
      const change: { email?: string; own?: string } = {};
      if (body.email !== undefined) {
        const email = text(body.email, 200).toLowerCase();
        if (!EMAIL.test(email)) return say(422, "bad_email", "That doesn't look like an email address.");
        if (email !== person.email && (await repo.known(ws)).emails.has(email)) return say(422, "known_email", "That address is already on your list, or they asked you not to write.");
        change.email = email;
      }
      if (body.text !== undefined) {
        const t = letter(body.text, 6_000), l = letterOf(t);
        if (!l.subject || l.first.length < 20) return say(422, "missing", 'Keep the first line as "Subject:" and the email under it.');
        // Unchanged words keep following the plan's.
        change.own = t === fill(plan, person) ? "" : t;
      }
      if (!(await repo.change(ws, id, ["ready", "sent"], change))) return say(409, "moved_on", "That email has already gone.");
      return await view(ws);
    }

    if (body.op === "send") {
      const denied = await requirePlan(session.userId);
      if (denied) return denied;
      const box = await mailboxRepo().get(ws);
      if (!box) return say(409, "no_mailbox", "Connect the mailbox you send from first.");
      const second = person.stage === "sent";
      if (person.stage !== "ready" && !second) return say(409, "moved_on", "That one has already gone. Reload the page to see where it is.");
      if (second && !isDue(person, now)) return say(409, "too_soon", "It's too soon to write to them again. Give them four days.");
      const whole = letterText(plan, person), l = letterOf(whole), gap = gapsIn(whole)[0];
      if (!EMAIL.test(person.email)) return say(422, "missing", "Add an address first.");
      if (gap) return say(422, "gaps", `Fill in ${gap} first.`);
      if (!l.subject || !(second ? l.second : l.first)) return say(422, "missing", second ? "There's no second email in your wording." : "This one has no words in it yet.");
      const today = await repo.sentSince(ws, now - DAY);
      if ((!second && today.first >= MOST_A_DAY) || today.first + today.second >= MOST_SENT_A_DAY) return say(429, "enough_today", "That's enough for one day from one mailbox. More than this starts to look like spam, and then nobody sees any of them. Carry on tomorrow.");
      if (!(await mailboxRepo().turn(ws, now, GAP_MS))) return say(429, "too_fast", "One is going out right now. The next can go in a few seconds.");

      // Marked first and sent second. If this is asked twice, only one of them finds it waiting.
      const claimed = second ? await repo.change(ws, id, ["sent"], { stage: "followed", followedAt: now }) : await repo.change(ws, id, ["ready"], { stage: "sent", sentAt: now, own: whole });
      if (!claimed) return say(409, "moved_on", "That one has already gone.");
      const went = await sendMail(box, { from: plan.sender, to: person.email, subject: second ? again(l.subject) : l.subject, text: second ? l.second : l.first, ...(second && person.mid ? { after: person.mid } : {}) });
      if (went.ok) {
        if (!second) await repo.change(ws, id, ["sent"], { mid: went.id });
        return await view(ws, { sent: id, ...(went.unsure ? { unsure: true } : {}) });
      }
      console.info(JSON.stringify({ event: "outreach_not_sent", why: went.why, provider: box.provider }));
      if (went.why === "nobody") {
        await repo.change(ws, id, [claimed.stage], { stage: "skipped", sentAt: null, followedAt: null, own: person.own, why: "Their mail server says this address doesn't exist." });
        return await view(ws, { gone: id });
      }
      await repo.change(ws, id, [claimed.stage], second ? { stage: "sent", followedAt: null } : { stage: "ready", sentAt: null, own: person.own });
      if (went.why === "password") return say(409, "bad_login", "Your mailbox didn't accept the password any more, so nothing went. Connect it again.");
      return went.why === "busy" ? say(503, "mail_busy", "Your mail server asked us to wait, so this one hasn't gone. Try again in a few minutes.")
        : say(422, "mail_refused", `The mail server wouldn't take this one${went.said ? `. It said: "${went.said}"` : ""}`);
    }

    if (body.op === "stage") {
      const to = STAGES.find((s) => s === body.stage);
      if (!to || !NEXT[person.stage].includes(to)) return say(409, "moved_on", "That one has already moved on. Reload the page to see where it is.");
      const whole = letterText(plan, person), from: Stage[] = [person.stage];
      if (to === "sent" && person.stage === "ready") {
        if (!person.email) return say(422, "missing", "Add an address first.");
        if (gapsIn(whole).length) return say(422, "gaps", `Fill in ${gapsIn(whole)[0]} first.`);
        // Kept as it went, so changing the wording later doesn't rewrite what they were sent.
        await repo.change(ws, id, from, { stage: "sent", sentAt: now, own: whole });
      } else if (to === "followed") await repo.change(ws, id, from, { stage: "followed", followedAt: now });
      else if (to === "sent") await repo.change(ws, id, from, { stage: "sent", followedAt: null });
      else if (to === "ready") await repo.change(ws, id, from, { stage: "ready", sentAt: null, own: whole === fill(plan, person) ? "" : whole });
      else await repo.change(ws, id, from, { stage: to });
      return await view(ws);
    }
    return say(400, "bad_request", "Reload the page and try again.");
  } catch (e) {
    console.error(JSON.stringify({ event: "outreach_failed", op: String(body.op).slice(0, 12), error: e instanceof Error ? e.name : "unknown" }));
    return say(503, "save_failed", "That didn't go through on our side. Try again in a moment.");
  }
}
