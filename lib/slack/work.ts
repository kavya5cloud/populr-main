import { randomUUID } from "node:crypto";
import { standAside } from "@/lib/assistant/start";
import { automationRepo } from "@/lib/automation/shared";
import { accessForUser, accessMessage } from "@/lib/billing/gate";
import { checkAccount, refund, type Counted } from "@/lib/billing/meter";
import { drawnBack, drawOne } from "@/lib/billing/pictures";
import { PICTURES_A_MONTH } from "@/lib/billing/plans";
import { costOf, needsSite, runChat } from "@/lib/chat/run";
import type { Ask, Card, ChatEvent, Turn } from "@/lib/chat/types";
import { wantOf } from "@/lib/chat/want";
import { safeZone, sayWhen, whenIn } from "@/lib/chat/when";
import { siteFrom } from "@/lib/check/checks";
import { db, ensureSchema } from "@/lib/db";
import { REGIONS } from "@/lib/i18n/regions";
import { latestWebsite } from "@/lib/intel";
import { canPost, openApps } from "@/lib/live/accounts";
import { canDraw, drawPicture } from "@/lib/live/ai-picture";
import { cardLine, wordsCard } from "@/lib/live/card";
import { PLATFORM, type App, type Picture, type PostingApp } from "@/lib/live/types";
import { logId } from "@/lib/log-id";
import { SITE_URL } from "@/lib/seo";
import { keepPicture, loadPicture, readPicture } from "@/lib/social/pictures";
import { publicPicture } from "@/lib/social/public-picture";
import { socialEngine } from "@/lib/social/shared";
import type { PublishRequest } from "@/lib/social/types";
import { isSafePublicUrl, rateLimit } from "@/lib/throttle";
import { slack, whisper } from "./app";
import { button, inWords, NAME, pieceBlocks, row, safe, small, words, type Block, type Can } from "./blocks";
import { slackRepo, type Link, type SlackPiece } from "./store";

// Populr in Slack. Somebody writes to it, the same agents as in the chat do the work, and what
// they make comes back with buttons under it. Nothing is posted from here until the person who
// asked presses one, and nobody else in that Slack can press it for them.

const SETTINGS = `${SITE_URL}/studio/integrations`;
/** How long a picture can still be seen when somebody scrolls back. */
const MONTH = 30 * 86_400_000;

type Business = { url: string; brand?: string; lang?: string; tz: string; email: string | null };
/** What the dashboard already knows, so nobody has to tell it twice. */
async function businessOf(l: Link): Promise<Business> {
  const sql = db();
  if (!sql) return { url: l.url, tz: safeZone(l.tz), email: null };
  await ensureSchema(sql);
  const [site, rows, who] = await Promise.all([
    l.url ? l.url : latestWebsite(sql, l.ws).catch(() => null),
    sql`SELECT state -> 'profile' ->> 'name' AS name, state -> 'profile' ->> 'language' AS language, state -> 'profile' ->> 'location' AS location FROM workspaces WHERE wsid = ${l.ws}`.catch(() => []) as Promise<{ name: string | null; language: string | null; location: string | null }[]>,
    sql`SELECT email FROM users WHERE id = ${l.userId}`.catch(() => []) as Promise<{ email: string }[]>,
  ]);
  const p = rows[0], where = p?.location ? (REGIONS as Record<string, { timezone: string }>)[p.location]?.timezone : undefined;
  // A name that belongs to the other website is the wrong name.
  return { url: site ?? "", brand: l.url ? undefined : p?.name ?? undefined, lang: p?.language ?? undefined, tz: safeZone(l.tz || where), email: who[0]?.email ?? null };
}

const canDo = async (l: Link, p: Pick<SlackPiece, "app" | "at">, b: Pick<Business, "tz" | "email">, now = Date.now()): Promise<Can> => {
  const at = p.at && p.at > now ? p.at : whenIn("tomorrow at 9am", now, b.tz)!;
  return { connected: (await canPost(l.ws)).some((a) => a.platform === p.app), open: (openApps(b.email) as App[]).includes(p.app), settings: SETTINGS, later: { at, said: sayWhen(at, now, b.tz) } };
};

export type Heard = { team: string; who: string; channel: string; text: string; ts: string; thread: string; /** Just the two of them. */ alone: boolean };
/** What they typed, without Slack's own marks around names and links. */
export const plainly = (text: string) => text.replace(/<@[A-Z0-9]+(?:\|[^>]*)?>/g, " ").replace(/<(?:https?:\/\/|mailto:)[^|>]*\|([^>]+)>/g, "$1").replace(/<((?:https?:\/\/)[^>]+)>/g, "$1").replace(/<[#!][^|>]*\|?([^>]*)>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").trim();

/** The last few things said, when it's only the two of them. Read when needed and never kept. */
async function turnsOf(l: Link, m: Heard): Promise<Turn[]> {
  if (!m.alone) return [];
  const d = await slack("conversations.history", l.token, { channel: m.channel, latest: m.ts, inclusive: false, limit: 8 });
  const all = Array.isArray(d.messages) ? (d.messages as { text?: string; bot_id?: string; user?: string }[]) : [];
  return all.reverse().flatMap((x) => { const text = plainly(x.text ?? "").slice(0, 1_200); return text ? [{ who: x.user === m.who && !x.bot_id ? "you" as const : "populr" as const, text }] : []; });
}

export async function hear(m: Heard, signal: AbortSignal): Promise<void> {
  const repo = slackRepo(), link = await repo.link(m.team, m.who), thread = m.thread || (m.alone ? "" : m.ts);
  const post = (token: string, text: string, blocks?: Block[]) => slack("chat.postMessage", token, { channel: m.channel, text, ...(blocks ? { blocks } : {}), ...(thread ? { thread_ts: thread } : {}), unfurl_links: false, unfurl_media: false });
  if (!link) {
    const any = await repo.anyLink(m.team);
    if (any) await post(any.token, "Connect your own Populr account first, so what you ask for is about your business.", [words("I don't know which business is yours yet. Connect your own Populr account, and only you will see and send what you ask for."), row(button("Connect my account", { action: "open", url: SETTINGS, main: true }))]);
    return;
  }
  const told = plainly(m.text).slice(0, 2_000);
  if (!told) { await post(link.token, `Tell me what you'd like done, like "write a LinkedIn post about our new price".`); return; }
  if (!rateLimit(`slack:${link.userId}`, 10, 60_000).allowed) { await post(link.token, "One moment, I'm still on the last few. Ask again in a minute."); return; }

  const b = await businessOf(link), now = Date.now();
  // Only an address, and nothing else: that is which business this is about.
  const typed = /^\S+\.\S+$/.test(told) ? siteFrom(told)?.url : undefined;
  if (typed && isSafePublicUrl(typed)) {
    await repo.setUrl(m.team, m.who, typed);
    await post(link.token, `Got it. From now on I read ${new URL(typed).hostname.replace(/^www\./, "")} before I write. What should we get done first?`);
    return;
  }

  const last = await repo.last(m.team, m.who, m.channel, m.thread), connected = await canPost(link.ws);
  const ask: Ask = {
    message: told, url: b.url || undefined, brand: b.brand, lang: b.lang, turns: await turnsOf(link, m), tz: b.tz, now, slack: false,
    focus: last ? { app: last.app, title: last.title, text: last.text, ...(last.quote ? { quote: last.quote } : {}), picture: !!last.picture } : undefined,
    connected: connected.map((a) => a.platform), open: openApps(b.email),
  };
  const want = await wantOf(ask, signal), cost = needsSite(want) && !ask.url ? 0 : costOf(want, ask), counted: Counted[] = [];
  const refused = cost ? await checkAccount(link.userId, { cost, siteUrl: ask.url, counted }) : null;
  if (refused) { await post(link.token, refused.hint, [words(safe(refused.hint)), row(button("See plans", { action: "open", url: `${SITE_URL}/account`, main: true }))]); return; }

  // Everything that shows up does so in order, one call at a time: Slack asks for about one a second.
  let line: Promise<unknown> = Promise.resolve();
  const then = (f: () => Promise<unknown>) => { line = line.then(f).catch((e) => console.warn(JSON.stringify({ event: "slack_show_failed", workspace: logId(link.ws), error: String(e).slice(0, 120) }))); };
  const at = new Map<App, { ts: string; said: string }>(), pictures = new Map<App, Picture>(), made = new Map<App, string>();
  let remade = false;
  const status = (app: App, text: string) => then(async () => {
    const was = at.get(app), said = `*${NAME[app]} agent*  ${text}`;
    if (was?.said === said) return;
    const d = was ? await slack("chat.update", link.token, { channel: m.channel, ts: was.ts, text: `${NAME[app]} agent: ${text}`, blocks: [small(said)] }) : await post(link.token, `${NAME[app]} agent: ${text}`, [small(said)]);
    at.set(app, { ts: was?.ts ?? String(d.ts ?? ""), said });
  });

  const say = (e: ChatEvent) => {
    if (e.t === "say") { const text = e.text; then(() => post(link.token, text, [words(safe(text))])); return; }
    if (e.t === "error") { const text = e.message; then(() => post(link.token, text)); return; }
    if (e.t === "start") { remade = !!e.change; for (const app of e.apps) status(app, e.change ? "is writing it again" : "is reading your website"); return; }
    if (e.t === "card") { const c = e.card; then(() => showCard(c)); return; }
    const w = e.e;
    if (w.t === "pick") status(w.app, `found something to say: _${safe(w.title)}_`);
    else if (w.t === "draft") status(w.app, "is writing");
    else if (w.t === "strike") status(w.app, `took out ${w.said.length} ${w.said.length === 1 ? "line" : "lines"} your website doesn't back up`);
    else if (w.t === "pictures") { if (w.pictures[0]) pictures.set(w.app, w.pictures[0]); }
    else if (w.t === "pass") status(w.app, safe(w.why));
    else if (w.t === "fail") status(w.app, safe(w.message));
    else if (w.t === "done") {
      const { app, made: x } = w;
      then(async () => {
        const id = randomUUID(), pic = pictures.get(app), held = pic ? await hold(link, pic) : remade && last?.picture ? { picture: last.picture, shown: last.shown } : null;
        const p: SlackPiece = { id, ws: link.ws, team: m.team, who: m.who, channel: m.channel, thread, ts: at.get(app)?.ts ?? "", app, title: x.title, text: x.work.paste ?? x.work.text, quote: x.quote ?? null, picture: held?.picture ?? null, shown: held?.shown ?? "", state: "ready", at: null, tries: 0, made: Date.now() };
        // Kept before it is shown, so a button never points at nothing.
        await repo.add(p); made.set(app, id);
        await show(link, p, b, [x.work.confirm.length ? `Check before it goes: ${x.work.confirm.map(safe).join(" ")}` : "", x.work.cut?.length ? `Taken out because your website doesn't say it: ${x.work.cut.map((c) => `"${safe(c.said)}"`).join(", ")}` : ""].filter(Boolean).join("\n"));
        if (remade && last) { const old = await repo.change(last.id, ["ready"], { state: "off" }); if (old?.ts) await show(link, old, b, "There's a newer one below."); }
      });
    } else if (w.t === "error") { const text = w.message; then(() => post(link.token, text)); }
  };

  async function showCard(c: Card): Promise<unknown> {
    if (c.kind === "send") {
      const id = made.get(c.app) ?? (last?.app === c.app ? last.id : null), p = id ? await repo.change(id, ["ready"], { at: c.at }) : null;
      if (!p) return post(link!.token, "That one has already gone. Ask me for a new one.");
      if (made.has(c.app)) return show(link!, p, b);
      // From earlier in the conversation, so it comes down to where they are reading.
      const d = await post(link!.token, inWords(p), pieceBlocks(p, await canDo(link!, p, b)));
      return repo.change(p.id, ["ready"], { ts: String(d.ts ?? p.ts) });
    }
    if (c.kind === "picture") {
      const r = await draw(link!, { app: c.app, title: last?.title ?? "", post: last?.text ?? "", show: c.show, line: c.line, brand: b.brand ?? "", url: b.url }, signal);
      if ("no" in r) return post(link!.token, r.no);
      if (last && last.state === "ready" && last.app in PLATFORM) {
        const p = await repo.change(last.id, ["ready"], { picture: r.picture, shown: r.shown });
        if (p) { const d = await post(link!.token, inWords(p), pieceBlocks(p, await canDo(link!, p, b))); return repo.change(p.id, ["ready"], { ts: String(d.ts ?? p.ts) }); }
      }
      return post(link!.token, r.picture.altText || "Here's the picture.", [{ type: "image", image_url: r.shown, alt_text: r.picture.altText || "The picture you asked for" }]);
    }
    if (c.kind === "connect") return post(link!.token, "Connect it in Populr", [row(button(`Connect ${c.apps.map((a) => NAME[a]).join(", ")}`, { action: "open", url: SETTINGS, main: true }))]);
    if (c.kind === "find") return post(link!.token, "Open Cold email", [row(button("Find them and write to them", { action: "open", url: `${SITE_URL}/studio/outreach?find=${encodeURIComponent(c.search)}`, main: true }))]);
    if (c.kind === "news") return post(link!.token, "Ask that one in Populr, where the research agents can show you their sources.", [words("The research agents answer that one, with their sources. Ask it in Populr."), row(button("Open Populr", { action: "open", url: `${SITE_URL}/app/chat` }))]);
    if (c.kind === "link") return post(link!.token, c.label, [row(button(c.label, { action: "open", url: new URL(c.href, SITE_URL).href }))]);
    if (c.kind === "posts") {
      const jobs = (await socialEngine().listJobs(link!.ws)).sort((x, y) => (y.scheduledAt ?? y.createdAt) - (x.scheduledAt ?? x.createdAt)).slice(0, 6);
      if (!jobs.length) return post(link!.token, "Nothing yet. Ask me for a post, and press the button when you like it.");
      const list = jobs.map((j) => `• *${NAME[(Object.keys(PLATFORM) as PostingApp[]).find((a) => PLATFORM[a] === j.platform) ?? "linkedin"]}* ${j.state === "published" ? (j.result?.permalink ? `<${j.result.permalink}|went out>` : "went out") : j.scheduledAt && j.scheduledAt > now ? `goes ${sayWhen(j.scheduledAt, now, b.tz)}` : j.state === "failed" || j.state === "dead_letter" ? "didn't go" : safe(j.state.replace(/_/g, " "))}: ${safe((j.content.text ?? "").replace(/\s+/g, " ").slice(0, 90))}`).join("\n");
      return post(link!.token, "Your posts", [words(list)]);
    }
    return null;   // the sentence before it already asked for the website
  }

  let worked = false;
  try { worked = await runChat(ask, want, say, { signal, open: async () => null }); }
  catch (e) {
    console.warn(JSON.stringify({ event: "slack_work_failed", does: want.does, workspace: logId(link.ws), error: String(e).slice(0, 160) }));
    then(() => post(link.token, "That didn't work on our side. Ask me again in a moment."));
  }
  await line;
  if (!worked) await refund(counted);
}

/** Puts a picture where a post can use it, and where Slack can show it. */
async function hold(l: Link, p: Picture): Promise<{ picture: NonNullable<SlackPiece["picture"]>; shown: string } | null> {
  const bytes = readPicture(p.image);
  if (!bytes) return null;
  const picture = await keepPicture(l.ws, bytes, p.alt.slice(0, 300), p.kind === "ai");
  return { picture, shown: await publicPicture(l.ws, bytes.bytes, { shape: false, life: MONTH }) };
}

type Wish = { app: App | null; title: string; post: string; show: string; line: string; brand: string; url: string };
/** A picture: the words they gave on a card, or one drawn. The same limits as on the website. */
async function draw(l: Link, w: Wish, signal: AbortSignal): Promise<{ picture: NonNullable<SlackPiece["picture"]>; shown: string } | { no: string }> {
  const square = w.app === "instagram", domain = w.url ? new URL(w.url).hostname.replace(/^www\./, "") : "", failed = "The picture didn't come out. Try again in a minute.";
  const card = async (line: string) => { const image = await wordsCard(line, { brand: w.brand || domain || "Your business", domain, look: null, square }).catch(() => null), h = image ? await hold(l, { kind: "words", image, alt: line }) : null; return h ?? { no: failed }; };
  if (w.line) return card(w.line.slice(0, 140));
  if (!canDraw()) { const line = cardLine(w.title); return line ? card(line) : { no: `Drawing pictures isn't switched on yet. I can set words on one though. Say: make a picture that says "your words".` }; }
  const counted: Counted[] = [], refused = await checkAccount(l.userId, { paidOnly: true, counted });
  if (refused) return { no: refused.hint };
  const may = await drawOne(l.userId);
  if (may !== "ok") { await refund(counted); return { no: may === "busy" ? "That didn't work on our side. Try again in a moment." : `You've had this month's ${PICTURES_A_MONTH} drawn pictures. They start again next month.` }; }
  const p = await drawPicture({ title: w.title || w.show, post: w.post, brand: w.brand || domain, show: w.show, square }, signal).catch(() => null), h = p ? await hold(l, p).catch(() => null) : null;
  if (!h) { await Promise.all([refund(counted), drawnBack(l.userId)]); return { no: failed }; }
  return h;
}

/** The message as it stands now. */
async function show(l: Link, p: SlackPiece, b: Pick<Business, "tz" | "email">, note = "") {
  const blocks = pieceBlocks(p, await canDo(l, p, b), note), body = { channel: p.channel, text: inWords(p), blocks };
  if (p.ts) return slack("chat.update", l.token, { ...body, ts: p.ts });
  const d = await slack("chat.postMessage", l.token, { ...body, ...(p.thread ? { thread_ts: p.thread } : {}), unfurl_links: false, unfurl_media: false });
  if (d.ts) await slackRepo().change(p.id, [p.state], { ts: String(d.ts) });
  return d;
}

export type Pressed = { team: string; who: string; action: string; id: string; respond: string };
export async function press(x: Pressed, signal: AbortSignal): Promise<void> {
  if (x.action === "open") return;
  const repo = slackRepo(), [link, piece] = await Promise.all([repo.link(x.team, x.who), repo.piece(x.id)]);
  // The button carries only a number. Whose it is, and what it says, is looked up here.
  if (!link || !piece || piece.ws !== link.ws || piece.team !== x.team || piece.who !== x.who) return whisper(x.respond, piece ? "Only the person who asked for this can send it." : "That one is too old to send. Ask me for a new one.");
  const b = await businessOf(link), name = NAME[piece.app], now = Date.now();

  if (x.action === "pic") {
    if (piece.state !== "ready") return;
    await show(link, piece, b, "Making a picture.");
    const r = await draw(link, { app: piece.app, title: piece.title, post: piece.text, show: "", line: "", brand: b.brand ?? "", url: b.url }, signal), p = "no" in r ? piece : await repo.change(piece.id, ["ready"], { picture: r.picture, shown: r.shown });
    if (p) await show(link, p, b, "no" in r ? r.no : "");
    return;
  }
  if (x.action !== "post" && x.action !== "set") return;

  const access = await accessForUser(link.userId, now);
  if (!access.allowed) return whisper(x.respond, `${accessMessage(access)} ${SITE_URL}/account`);
  const account = (await canPost(link.ws)).find((a) => a.platform === piece.app);
  if (!account) return whisper(x.respond, `Connect ${name} in Populr first: ${SETTINGS}`);
  if (piece.app === "instagram" && !piece.picture) return whisper(x.respond, "Instagram needs a picture with every post. Press Add a picture first.");
  if (piece.picture && !await loadPicture(link.ws, piece.picture).catch(() => null)) return whisper(x.respond, "The picture for this one is gone, so nothing was posted. Press Another picture, then try again.");

  const going = await repo.change(piece.id, ["ready"], { state: "going" });
  if (!going) return;   // pressed twice
  const app = piece.app as PostingApp, assets = piece.picture ? [piece.picture] : [], later = x.action === "set" ? (await canDo(link, piece, b, now)).later : null;
  const post: PublishRequest = { tenant: link.ws, accountId: account.id, platform: PLATFORM[app], assets, content: { text: piece.text, assetIds: assets.map((a) => a.id) }, idempotencyKey: `slack:${piece.id}:${piece.tries}` };
  await show(link, going, b, later ? "Setting it up." : `Posting it to ${name}.`);
  try {
    if (later) {
      await socialEngine().schedule(post, later.at, b.tz);
      const p = await repo.change(piece.id, ["going"], { state: "set", at: later.at });
      if (p) await show(link, p, b, `:white_check_mark: Set. It goes to ${name} ${later.said}. <${SITE_URL}/studio/publishing|Change or cancel it>`);
      return;
    }
    const job = await socialEngine().publishNow(post);
    if (["published", "queued", "scheduled", "publishing"].includes(job.state)) {
      await standAside(automationRepo(), link.ws, PLATFORM[app], now).catch(() => 0);
      const p = await repo.change(piece.id, ["going"], { state: "sent" });
      if (p) await show(link, p, b, job.state === "published" ? `:white_check_mark: It's on ${name}.${job.result?.permalink ? ` <${job.result.permalink}|See it>` : ""}` : `${name} is busy. Populr tries again by itself in a few minutes.`);
      return;
    }
    const p = await repo.change(piece.id, ["going"], { state: "ready", tries: piece.tries + 1 });
    if (p) await show(link, p, b, `It didn't go out. ${safe(job.error ?? `${name} didn't say why.`)}`);
  } catch (e) {
    console.warn(JSON.stringify({ event: "slack_post_unsure", workspace: logId(link.ws), platform: PLATFORM[app], error: String(e).slice(0, 120) }));
    // Not known whether it went, so the next press is the same try and not a new post.
    const p = await repo.change(piece.id, ["going"], { state: "ready" });
    if (p) await show(link, p, b, `${name} didn't answer. Look there before you press it again.`);
  }
}

/** The first thing it says, right after it's added. */
export async function hello(l: Link): Promise<void> {
  const d = await slack("conversations.open", l.token, { users: l.who }), channel = (d.channel as { id?: string } | undefined)?.id;
  if (!channel) return;
  const b = await businessOf(l), host = b.url ? new URL(b.url).hostname.replace(/^www\./, "") : "";
  const text = host ? `Hello. I write for ${host}, and I read it before every post. Nothing goes out until you press a button.` : "Hello. Send me your website, like example.com, and I'll write for it. Nothing goes out until you press a button.";
  await slack("chat.postMessage", l.token, { channel, text, blocks: [words(text), words("Try one of these:\n• Write a LinkedIn post about what we do best\n• Make a picture that says we're hiring\n• What should I post this week?")], unfurl_links: false });
}
