// A hundred AI buyers, each with a company, a problem and a pretend budget. Who gets the money?
//
//   node --env-file=.env.local scripts/ai-shoppers.ts <market.json> [engine]
//
// Every buyer is asked on its own and is never given a name to choose from: it buys what it
// already knows. The money is pretend, and anything made from this has to say so. Answers are saved as
// they arrive in ai-reports/<name>/, which git ignores, so a stopped run carries on.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { engine } from "../lib/ai-report/engines.ts";

type Market = { wants: string; perHead: number; currency: string; places: string[]; trades: string[]; sizes: number[]; troubles: string[]; buyers: number };
export type Shopper = { id: number; place: string; trade: string; size: number; trouble: string; budget: number; said: string; bought: string; why: string; looked: string[]; model: string; at: string };

const file = process.argv[2], e = engine(process.argv[3] ?? "sarvam");
if (!file || !e) { console.error("node --env-file=.env.local scripts/ai-shoppers.ts <market.json> [engine]"); process.exit(1); }
const key = (process.env[e.env] || "").trim();
if (!key) { console.error(`${e.env} isn't set.`); process.exit(1); }
const m = JSON.parse(readFileSync(file, "utf8")) as Market;
const dir = resolve("ai-reports", basename(file, ".json"));
mkdirSync(dir, { recursive: true });
const out = join(dir, `shoppers-${e.id}.json`);
const done: Shopper[] = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];

const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: m.currency, maximumFractionDigits: 0 }).format(n);
// Steps that share no factor with the list lengths, so a hundred buyers are a hundred different people.
const pick = <T>(list: T[], i: number, step: number) => list[(i * step) % list.length];

async function post(url: string, headers: Record<string, string>, body: unknown) {
  for (let turn = 1; ; turn++) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (r?.ok) return r.json();
    await r?.body?.cancel();
    if (turn >= 4) throw new Error(`${r?.status ?? "no answer"}`);
    await new Promise((s) => setTimeout(s, 4_000 * turn));
  }
}

const line = (said: string, name: string) => (said.replace(/[*_`#]/g, "").match(new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, "im"))?.[1] ?? "").trim();

const todo = Array.from({ length: m.buyers }, (_, i) => i).filter((i) => !done.some((d) => d.id === i));
let next = 0;
await Promise.all(Array.from({ length: e.atOnce ?? 1 }, async () => {
  while (next < todo.length) {
    const id = todo[next++];
    const place = pick(m.places, id, 1), trade = pick(m.trades, id, 7), size = pick(m.sizes, id, 3), trouble = pick(m.troubles, id, 5), budget = size * m.perHead;
    const ask = `I run HR at a ${trade} in ${place} with ${size.toLocaleString("en-IN")} employees. ${trouble} I have ${rupees(budget)} to spend this year on ${m.wants}, and I'm buying today. Which one product should I buy?

Answer in exactly these three lines:
BUY: the one product, name only
WHY: one short sentence
ALSO LOOKED AT: up to four other products you weighed, names only, separated by commas`;
    try {
      const r = await e.ask(ask, "IN", key, post);
      const bought = line(r.text, "BUY").replace(/\.$/, "");
      if (!bought) throw new Error("it didn't pick one");
      done.push({ id, place, trade, size, trouble, budget, said: r.text, bought, why: line(r.text, "WHY"), looked: line(r.text, "ALSO LOOKED AT").split(/,|;/).map((s) => s.trim().replace(/\.$/, "")).filter(Boolean), model: r.model, at: new Date().toISOString() });
      writeFileSync(out, JSON.stringify(done.sort((a, b) => a.id - b.id), null, 1));
    } catch (err) {
      console.log(`Buyer ${id}: ${(err as Error).message}`);
    }
  }
}));

const till = new Map<string, { buyers: number; money: number }>();
for (const d of done) { const t = till.get(d.bought) ?? { buyers: 0, money: 0 }; till.set(d.bought, { buyers: t.buyers + 1, money: t.money + d.budget }); }
console.log(`${done.length} buyers, ${rupees(done.reduce((s, d) => s + d.budget, 0))} in pretend money`);
for (const [name, t] of [...till].sort((a, b) => b[1].money - a[1].money)) console.log(`  ${name}: ${t.buyers} buyers, ${rupees(t.money)}`);
