import { db, ensureSchema, RUNTIME_DDL, type Sql } from "@/lib/db";
import type { App } from "@/lib/live/types";
import { open, seal, type Sealed } from "@/lib/social/crypto";
import type { Asset } from "@/lib/social/types";

// Who is who in Slack, and what was written for them there.
//
// One person in one Slack workspace is one Populr account. Somebody else in the same Slack has
// to connect their own: they never see or send anything of the first person's.

export type Link = {
  team: string; teamName: string; /** Their id in Slack. */ who: string;
  ws: string; userId: string; token: string; bot: string;
  tz: string; /** The website they typed in Slack, when it isn't the one on their dashboard. */ url: string; since: number;
};
export type PieceState = "ready" | "going" | "sent" | "set" | "off";
export type SlackPiece = {
  id: string; ws: string; team: string; who: string; channel: string; thread: string; /** The message it is in. */ ts: string;
  app: App; title: string; text: string; quote: { text: string; url: string } | null;
  picture: Asset | null; /** Where Slack shows the picture from. */ shown: string;
  state: PieceState; /** When they asked for it to go, if they said. */ at: number | null;
  /** Goes up once we know for certain that nothing went out, so a second press is a new try and not a second post. */
  tries: number; made: number;
};
type Patch = Partial<Pick<SlackPiece, "ts" | "picture" | "shown" | "state" | "at" | "tries">>;

export interface SlackRepo {
  link(team: string, who: string): Promise<Link | null>;
  anyLink(team: string): Promise<Link | null>;
  linkOf(ws: string): Promise<Link | null>;
  save(l: Link): Promise<void>;
  setUrl(team: string, who: string, url: string): Promise<void>;
  /** Everything of this account's in Slack. */
  drop(ws: string): Promise<void>;
  dropTeam(team: string): Promise<void>;
  /** True once for each message, however often Slack sends it. */
  firstSeen(id: string, now: number): Promise<boolean>;
  add(p: SlackPiece): Promise<void>;
  piece(id: string): Promise<SlackPiece | null>;
  last(team: string, who: string, channel: string, thread: string): Promise<SlackPiece | null>;
  /** Only if it is still in one of these states. Two presses at once: one gets it. */
  change(id: string, from: PieceState[], patch: Patch): Promise<SlackPiece | null>;
}

export class InMemorySlackRepo implements SlackRepo {
  links: Link[] = []; pieces: SlackPiece[] = []; private seen = new Set<string>();
  async link(team: string, who: string) { return this.links.find((l) => l.team === team && l.who === who) ?? null; }
  async anyLink(team: string) { return this.links.find((l) => l.team === team) ?? null; }
  async linkOf(ws: string) { return this.links.findLast((l) => l.ws === ws) ?? null; }
  async save(l: Link) { this.links = [...this.links.filter((x) => x.team !== l.team || x.who !== l.who), l]; }
  async setUrl(team: string, who: string, url: string) { this.links = this.links.map((l) => (l.team === team && l.who === who ? { ...l, url } : l)); }
  async drop(ws: string) { this.links = this.links.filter((l) => l.ws !== ws); this.pieces = this.pieces.filter((p) => p.ws !== ws); }
  async dropTeam(team: string) { this.links = this.links.filter((l) => l.team !== team); this.pieces = this.pieces.filter((p) => p.team !== team); }
  async firstSeen(id: string) { if (this.seen.has(id)) return false; this.seen.add(id); return true; }
  async add(p: SlackPiece) { this.pieces.push({ ...p }); }
  async piece(id: string) { const p = this.pieces.find((x) => x.id === id); return p ? { ...p } : null; }
  async last(team: string, who: string, channel: string, thread: string) { const p = this.pieces.findLast((x) => x.team === team && x.who === who && x.channel === channel && (!thread || x.thread === thread) && x.state !== "off"); return p ? { ...p } : null; }
  async change(id: string, from: PieceState[], patch: Patch) { const p = this.pieces.find((x) => x.id === id && from.includes(x.state)); if (!p) return null; Object.assign(p, patch); return { ...p }; }
}

async function ensureTables(sql: Sql) {
  if (!RUNTIME_DDL) return;
  await sql`
    CREATE TABLE IF NOT EXISTS slack_links (
      team TEXT NOT NULL,
      who TEXT NOT NULL,
      team_name TEXT NOT NULL,
      workspace_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      token JSONB NOT NULL,
      bot TEXT NOT NULL DEFAULT '',
      tz TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      since BIGINT NOT NULL,
      PRIMARY KEY (team, who)
    )`;
  await sql`CREATE INDEX IF NOT EXISTS slack_links_workspace ON slack_links (workspace_key)`;
  await sql`CREATE TABLE IF NOT EXISTS slack_seen (id TEXT PRIMARY KEY, at BIGINT NOT NULL)`;
  await sql`
    CREATE TABLE IF NOT EXISTS slack_pieces (
      id TEXT PRIMARY KEY,
      workspace_key TEXT NOT NULL,
      team TEXT NOT NULL,
      who TEXT NOT NULL,
      channel TEXT NOT NULL,
      thread TEXT NOT NULL DEFAULT '',
      ts TEXT NOT NULL DEFAULT '',
      app TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      quote JSONB,
      picture JSONB,
      shown TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL,
      go_at BIGINT,
      tries INTEGER NOT NULL DEFAULT 0,
      made BIGINT NOT NULL
    )`;
  await sql`CREATE INDEX IF NOT EXISTS slack_pieces_latest ON slack_pieces (team, who, channel, made DESC)`;
}

type LinkRow = { team: string; who: string; team_name: string; workspace_key: string; user_id: string; token: Sealed; bot: string; tz: string; url: string; since: string | number };
type PieceRow = { id: string; workspace_key: string; team: string; who: string; channel: string; thread: string; ts: string; app: string; title: string; body: string; quote: SlackPiece["quote"]; picture: Asset | null; shown: string; state: string; go_at: string | number | null; tries: number; made: string | number };
/** A token locked with a key we no longer have can't be opened, and is as good as none. */
const toLink = (r?: LinkRow): Link | null => { if (!r) return null; try { return { team: r.team, who: r.who, teamName: r.team_name, ws: r.workspace_key, userId: r.user_id, token: open(r.token), bot: r.bot, tz: r.tz, url: r.url, since: Number(r.since) }; } catch { return null; } };
const toPiece = (r?: PieceRow): SlackPiece | null => (r ? { id: r.id, ws: r.workspace_key, team: r.team, who: r.who, channel: r.channel, thread: r.thread, ts: r.ts, app: r.app as App, title: r.title, text: r.body, quote: r.quote, picture: r.picture, shown: r.shown, state: r.state as PieceState, at: r.go_at === null ? null : Number(r.go_at), tries: Number(r.tries), made: Number(r.made) } : null);
const DAY = 86_400_000;

export class NeonSlackRepo implements SlackRepo {
  constructor(private sql: Sql) {}
  private made: Promise<void> | null = null;
  private ready() { return (this.made ??= (async () => { await ensureSchema(this.sql); await ensureTables(this.sql); })().catch((e) => { this.made = null; throw e; })); }
  async link(team: string, who: string) { await this.ready(); return toLink(((await this.sql`SELECT * FROM slack_links WHERE team = ${team} AND who = ${who}`) as LinkRow[])[0]); }
  async anyLink(team: string) { await this.ready(); return toLink(((await this.sql`SELECT * FROM slack_links WHERE team = ${team} ORDER BY since DESC LIMIT 1`) as LinkRow[])[0]); }
  async linkOf(ws: string) { await this.ready(); return toLink(((await this.sql`SELECT * FROM slack_links WHERE workspace_key = ${ws} ORDER BY since DESC LIMIT 1`) as LinkRow[])[0]); }
  async save(l: Link) {
    await this.ready();
    await this.sql`
      INSERT INTO slack_links (team, who, team_name, workspace_key, user_id, token, bot, tz, url, since)
      VALUES (${l.team}, ${l.who}, ${l.teamName}, ${l.ws}, ${l.userId}, ${JSON.stringify(seal(l.token))}::jsonb, ${l.bot}, ${l.tz}, ${l.url}, ${l.since})
      ON CONFLICT (team, who) DO UPDATE SET team_name = EXCLUDED.team_name, workspace_key = EXCLUDED.workspace_key, user_id = EXCLUDED.user_id, token = EXCLUDED.token, bot = EXCLUDED.bot, tz = EXCLUDED.tz, url = EXCLUDED.url, since = EXCLUDED.since`;
  }
  async setUrl(team: string, who: string, url: string) { await this.ready(); await this.sql`UPDATE slack_links SET url = ${url} WHERE team = ${team} AND who = ${who}`; }
  async drop(ws: string) { await this.ready(); await this.sql`DELETE FROM slack_pieces WHERE workspace_key = ${ws}`; await this.sql`DELETE FROM slack_links WHERE workspace_key = ${ws}`; }
  async dropTeam(team: string) { await this.ready(); await this.sql`DELETE FROM slack_pieces WHERE team = ${team}`; await this.sql`DELETE FROM slack_links WHERE team = ${team}`; }
  async firstSeen(id: string, now: number) {
    await this.ready();
    // Slack stops trying again within an hour, so older ids are only taking up room.
    if (Math.random() < 0.02) await this.sql`DELETE FROM slack_seen WHERE at < ${now - DAY}`;
    return ((await this.sql`INSERT INTO slack_seen (id, at) VALUES (${id}, ${now}) ON CONFLICT (id) DO NOTHING RETURNING id`) as unknown[]).length > 0;
  }
  async add(p: SlackPiece) {
    await this.ready();
    await this.sql`
      INSERT INTO slack_pieces (id, workspace_key, team, who, channel, thread, ts, app, title, body, quote, picture, shown, state, go_at, tries, made)
      VALUES (${p.id}, ${p.ws}, ${p.team}, ${p.who}, ${p.channel}, ${p.thread}, ${p.ts}, ${p.app}, ${p.title}, ${p.text}, ${p.quote && JSON.stringify(p.quote)}::jsonb, ${p.picture && JSON.stringify(p.picture)}::jsonb, ${p.shown}, ${p.state}, ${p.at}, ${p.tries}, ${p.made})`;
  }
  async piece(id: string) { await this.ready(); return toPiece(((await this.sql`SELECT * FROM slack_pieces WHERE id = ${id}`) as PieceRow[])[0]); }
  async last(team: string, who: string, channel: string, thread: string) {
    await this.ready();
    return toPiece(((await this.sql`SELECT * FROM slack_pieces WHERE team = ${team} AND who = ${who} AND channel = ${channel} AND (${thread} = '' OR thread = ${thread}) AND state <> 'off' ORDER BY made DESC LIMIT 1`) as PieceRow[])[0]);
  }
  async change(id: string, from: PieceState[], patch: Patch) {
    const was = await this.piece(id);
    if (!was) return null;
    const p = { ...was, ...patch };
    return toPiece(((await this.sql`
      UPDATE slack_pieces SET ts = ${p.ts}, picture = ${p.picture && JSON.stringify(p.picture)}::jsonb, shown = ${p.shown}, state = ${p.state}, go_at = ${p.at}, tries = ${p.tries}
      WHERE id = ${id} AND state = ANY(${from}) RETURNING *`) as PieceRow[])[0]);
  }
}

let memo: SlackRepo | null = null;
export function slackRepo(): SlackRepo {
  if (memo) return memo;
  const sql = db();
  memo = sql ? new NeonSlackRepo(sql) : new InMemorySlackRepo();
  return memo;
}
