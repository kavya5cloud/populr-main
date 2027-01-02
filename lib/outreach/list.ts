import { searchBusinesses } from "./find";
import { readBusiness } from "./read";
import type { OutreachRepo } from "./store";
import type { Plan } from "./types";

// Filling the list: look, open each site, keep the ones that can be written to.

/** Someone is watching, and the request ends at 60 seconds. No new site is opened after this; one can take 24. */
const WITHIN_MS = 28_000;
const AT_ONCE = 6;

/** Each website as it is opened, and what came of it, for someone watching. */
export type Seen = { t: "open"; host: string } | { t: "got"; host: string; name: string; email: string } | { t: "left"; host: string; why: string };
type Watch = (e: Seen) => void;

export type Filled = { added: number; looked: number; refused: { host: string; why: string }[]; problem?: "off" | "busy" | "failed"; dry?: boolean };

/** Reads these sites a few at a time, and stops once enough can be written to. */
async function readAll(ws: string, repo: OutreachRepo, hosts: { host: string; email: string }[], opts: { want: number; pasted: boolean; until: number; emails: Set<string>; now: number; read: typeof readBusiness; watch?: Watch }): Promise<Filled> {
  const see = (e: Seen) => opts.watch?.(e);
  const out: Filled = { added: 0, looked: 0, refused: [] }, queue = [...hosts];
  const one = async (h: { host: string; email: string }) => {
    // An address on its own, at a mailbox anyone can have: there is no site to read.
    if (h.host.includes("@")) {
      if (await repo.add(ws, { host: h.host, stage: "found", name: "", url: "", email: h.email, why: "", pasted: true }, opts.now)) { out.added++; see({ t: "got", host: h.host, name: "", email: h.email }); }
      return;
    }
    see({ t: "open", host: h.host });
    const r = await opts.read(h.host);
    out.looked++;
    // The owner's own address for them stands in for one we couldn't find, but not for "don't write to us".
    const email = h.email || (r.ok ? r.email : ""), theirs = !r.ok && !!h.email && !/programs|sales email/.test(r.why);
    if ((!r.ok && !theirs) || !email) {
      const why = r.ok ? "" : r.why;
      out.refused.push({ host: h.host, why }); see({ t: "left", host: h.host, why });
      // A site that was down today may be up tomorrow, so that isn't held against it.
      if (!opts.pasted && !/didn't open/.test(why)) await repo.add(ws, { host: h.host, stage: "unfit", name: "", url: "", email: "", why, pasted: false }, opts.now);
      return;
    }
    if (opts.emails.has(email)) { const why = "That address is already on your list."; out.refused.push({ host: h.host, why }); see({ t: "left", host: h.host, why }); return; }
    opts.emails.add(email);
    if (out.added >= opts.want) return;
    out.added++;
    // Trimmed: the line is written from the first few thousand characters.
    let left = 6_000;
    const pages = r.ok ? r.pages.map((p) => { const text = p.text.slice(0, Math.max(0, left)); left -= text.length; return { ...p, text }; }) : [];
    if (!(await repo.add(ws, { host: h.host, stage: "found", name: r.ok ? r.name : "", url: r.ok ? r.url : `https://${h.host}/`, email, why: "", pasted: opts.pasted, pages }, opts.now))) out.added--;
    else see({ t: "got", host: h.host, name: r.ok ? r.name : "", email });
  };
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let h = queue.shift(); h && out.added < opts.want && Date.now() < opts.until; h = queue.shift()) await one(h).catch(() => undefined);
  }));
  return out;
}

/** Looks for new businesses until there are enough, or the search has nothing left. */
export async function findMore(ws: string, repo: OutreachRepo, plan: Plan, want: number, opts: { signal?: AbortSignal; now?: number; search?: typeof searchBusinesses; read?: typeof readBusiness; watch?: Watch } = {}): Promise<Filled & { page: number }> {
  const started = Date.now(), now = opts.now ?? started, until = started + WITHIN_MS;
  const { hosts: tried, emails } = await repo.known(ws), own = plan.site.replace(/^www\./, "");
  const total: Filled & { page: number } = { added: 0, looked: 0, refused: [], page: plan.page };
  // Two searches at most. Each one costs money.
  for (let searches = 0; searches < 2 && total.added < want && Date.now() < until; searches++) {
    const s = await (opts.search ?? searchBusinesses)({ kind: plan.kind, place: plan.place, page: total.page }, opts.signal);
    if (!s.ok) { if (!searches) total.problem = s.reason; break; }
    const fresh = s.hosts.filter((h) => !tried.has(h) && h !== own && !h.endsWith(`.${own}`));
    const r = await readAll(ws, repo, fresh.map((host) => ({ host, email: "" })), { want: want - total.added, pasted: false, until, emails, now, read: opts.read ?? readBusiness, watch: opts.watch });
    fresh.forEach((h) => tried.add(h));
    total.added += r.added; total.looked += r.looked; total.refused.push(...r.refused);
    // The next page only once this one is used up: a search for places brings a hundred.
    if (r.looked >= fresh.length || !fresh.length) {
      if (!s.more) { total.dry = total.added < want; break; }
      total.page++;
    } else break;
  }
  return total;
}

/** A list the owner pasted. All of it is read, and each one that can't be used says why. */
export async function addList(ws: string, repo: OutreachRepo, list: { host: string; email: string }[], opts: { now?: number; read?: typeof readBusiness; watch?: Watch } = {}): Promise<Filled> {
  const { hosts, emails } = await repo.known(ws);
  const already = list.filter((l) => hosts.has(l.host) || (l.email && emails.has(l.email)));
  const r = await readAll(ws, repo, list.filter((l) => !already.includes(l)), { want: list.length, pasted: true, until: Date.now() + WITHIN_MS, emails, now: opts.now ?? Date.now(), read: opts.read ?? readBusiness, watch: opts.watch });
  return { ...r, refused: [...already.map((l) => ({ host: l.host, why: "Already tried or on your list." })), ...r.refused] };
}

