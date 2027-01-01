import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// One business must never see another's work.
//
// Thirty-odd routes used to answer a visitor they couldn't place with
// `(await workspaceKey(wsid)) ?? "default"`. Everyone they couldn't place got the same
// "default", so a signed-out visitor who saved a draft on Cross-Post, or typed their mission
// on the Launch page, left it there for the next one to read and change. Two more routes went
// further and, given no id, listed every business's rows.
//
// These run the real routes, signed out, against the in-memory stores.

vi.mock("@/lib/auth", () => ({ getSession: async () => null }));

const ANN = "11111111-1111-4111-8111-111111111111";
const BEA = "22222222-2222-4222-8222-222222222222";
/** Appears in everything Ann saves, and nowhere else. */
const SECRET = "latewren";

// Every request from its own address, so the per-visitor limits never decide a result here.
let n = 0;
const headers = () => ({ "Content-Type": "application/json", "x-forwarded-for": `198.51.${n >> 8}.${n++ & 255}` });

type Handler = (req: NextRequest, ctx?: unknown) => Promise<Response>;
const route = async (path: string) => {
  const file = join(process.cwd(), "app/api", path, "route.ts");
  return (await import(/* @vite-ignore */ file)) as Record<string, Handler>;
};

async function read(path: string, wsid: string | null, query = ""): Promise<{ status: number; text: string; json: () => any }> {
  const q = new URLSearchParams(query);
  if (wsid !== null) q.set("wsid", wsid);
  const res = await (await route(path)).GET(new NextRequest(`http://x/api/${path}?${q}`, { headers: headers() }));
  // Some of it is stored in lower case, so everything is compared that way.
  const body = await res.text();
  return { status: res.status, text: body.toLowerCase(), json: () => JSON.parse(body) };
}
async function write(path: string, wsid: unknown, body: Record<string, unknown>) {
  const res = await (await route(path)).POST(new NextRequest(`http://x/api/${path}`, {
    method: "POST", headers: headers(), body: JSON.stringify(wsid === null ? body : { ...body, wsid }),
  }));
  return { status: res.status, json: await res.json() };
}

/** Every write a signed-out visitor can make, with something of theirs in it. */
const WRITES: [path: string, body: Record<string, unknown>][] = [
  ["social/drafts", { title: SECRET, platforms: ["linkedin"], content: { text: `${SECRET} draft` } }],
  ["social/accounts/connect", { platform: "linkedin", code: SECRET, handle: `@${SECRET}` }],
  ["social/schedule", { platform: "linkedin", accountId: "acc", at: Date.now() + 3_600_000, content: { text: `${SECRET} scheduled` } }],
  ["social/publish", { platform: "linkedin", accountId: `acc_linkedin_linkedin_${SECRET}`, content: { text: `${SECRET} published` } }],
  ["social/assets", { uri: `https://x.test/${SECRET}.png`, mime: "image/png" }],
  ["content/compose", { prompt: `${SECRET} opens its beta`, format: "post", platforms: ["linkedin"], publish: "draft" }],
  ["launch/workspace", { op: "mission", mission: { mission: `Grow ${SECRET}` } }],
  ["launch/command", { text: "pause everything" }],
  ["agents/control", { op: "pause", agent: "research" }],
  ["execution/control", { op: "emergency_stop" }],
  ["execution/notifications", { id: SECRET }],
  ["execution/adaptive", { decision: "approved", proposal: { id: SECRET, title: SECRET, type: "x", campaignId: null } }],
  ["learning/events", { events: [{ assetKey: `${SECRET}:post`, kind: "linkedin_post", platform: "linkedin", audience: SECRET, metrics: { conversions: 180, revenue: 4200, watch_time: 95, shares: 60 } }] }],
  ["market/research", { terms: [SECRET], industry: "saas" }],
  ["connectors/sync", { connector: "stripe" }],
  ["characters", { name: SECRET, persona: { audience: SECRET } }],
  ["creative-memory", { kind: "hook", label: SECRET, value: `${SECRET} hook`, performance: 1 }],
];

/** Every read that answers for a workspace. */
const READS: [path: string, query?: string][] = [
  ["social/drafts"], ["social/accounts"], ["social/dashboard"], ["social/history"], ["social/assets"],
  ["launch/workspace"], ["agents/state"], ["execution/state"], ["execution/notifications"], ["execution/adaptive"],
  ["learning/patterns"], ["learning/brand"], ["learning/dashboard"], ["learning/insights"],
  ["market/memory"], ["market/trends", "terms=x"], ["market/keywords", "terms=x"], ["market/competitors", "terms=x"],
  ["market/opportunities", "terms=x"], ["market/graph", "terms=x"],
  ["connectors/events", "limit=200"], ["characters"], ["assistant"], ["live/autopilot"], ["tomorrow"], ["intelligence"], ["brief"],
  ["learning/memory"], ["creative-memory"], ["jobs"],
];

// What a browser can send when it has no usable id.
const NO_ID: [name: string, wsid: unknown][] = [
  ["no id", null], ["an empty id", ""], ["a blank id", "   "], ["an id that's too long", "x".repeat(101)], ["an id that isn't text", 123],
];

describe("two signed-out visitors", () => {
  beforeAll(async () => {
    // Ann saves everything she can. Then someone the server can't place tries the same.
    for (const [path, body] of WRITES) await write(path, ANN, body);
    for (const [path, body] of WRITES) for (const [, wsid] of NO_ID) await write(path, wsid, body).catch(() => {});
  }, 60_000);

  // Without this the rest could pass because nothing was ever saved.
  it("each keep their own work", async () => {
    for (const path of ["social/drafts", "social/accounts", "social/dashboard", "social/history", "social/assets", "launch/workspace", "learning/patterns", "learning/dashboard", "market/memory", "characters", "brief"]) {
      expect((await read(path, ANN)).text, path).toContain(SECRET);
    }
    expect((await read("connectors/events", ANN)).text).toContain(`anon:${ANN}`);
    expect((await read("execution/state", ANN)).json().emergencyStopped).toBe(true);
    expect((await read("learning/brand", ANN)).json().versionCount).toBeGreaterThan(0);
    expect((await read("agents/state", ANN)).text).toContain(`"status":"paused"`);
  });

  it.each(READS)("never see each other's: %s", async (path, query) => {
    for (const visitor of [BEA, null, "", "   ", "x".repeat(101)]) {
      const { status, text } = await read(path, visitor, query);
      expect(status, `${path} for ${visitor}`).toBe(200);
      expect(text, `${path} for ${visitor}`).not.toContain(SECRET);
      expect(text, `${path} for ${visitor}`).not.toContain(ANN);
    }
  });

  // The things that carry no words of Ann's, so the check above couldn't notice them.
  it("can't stop each other's launch, pause each other's team or teach each other's brand", async () => {
    for (const visitor of [BEA, null]) {
      expect((await read("execution/state", visitor)).json().emergencyStopped).toBe(false);
      expect((await read("agents/state", visitor)).text).not.toContain(`"status":"paused"`);
      expect((await read("learning/brand", visitor)).json()).toMatchObject({ brand: null, versionCount: 0 });
    }
  });

  // Kept for a quarter of an hour, one per workspace, with the visitor's company name in it.
  it("don't get each other's company name in the brief", async () => {
    await read("brief", null, `company=${SECRET}`);
    expect((await read("brief", null, "company=Other")).text).not.toContain(SECRET);
  });
});

describe("a visitor we can't place", () => {
  it.each(WRITES)("is told no, and nothing is saved: %s", async (path, body) => {
    for (const [name, wsid] of NO_ID) {
      const { status, json } = await write(path, wsid, body);
      expect(status, `${path} with ${name}`).toBe(400);
      expect(json.error, `${path} with ${name}`).toBe("no_key");
      expect(json.hint, `${path} with ${name}`).toMatch(/nothing was saved/i);
    }
  });
});

// ---- What stops it coming back ----

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
});
const root = process.cwd();
/** Comments can say "default" all they like. */
const code = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Why this source would put strangers in one workspace, or null if it wouldn't. */
function sharedWorkspace(src: string): string | null {
  const named = src.match(/(?:\?\?|\|\|)\s*(["'`])default\1/);
  if (named) return `falls back to a shared name: ${named[0]}`;

  // workspaceKey(...) swapped on the spot for anything at all.
  const call = "(?:workspaceKey|callerWorkspace)\\s*\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\)";
  const inline = src.match(new RegExp(`${call}\\s*(?:\\)\\s*)*(?:\\.catch\\([^;]*?\\)\\s*\\)*\\s*)?(?:\\?\\?|\\|\\|)`));
  if (inline) return `swaps a missing workspace for something else: ${inline[0]}`;

  // Or kept in a variable first, then swapped. `?? undefined` counts: to a store it means
  // everyone's. Answering with a refusal is the one thing it may be swapped for.
  for (const [, name] of src.matchAll(new RegExp(`(?:const|let)\\s+(\\w+)\\s*=\\s*await\\s+${call}`, "g"))) {
    const later = src.match(new RegExp(`\\b${name}\\s*(?:\\?\\?|\\|\\|)\\s*(?!NextResponse\\.|noWorkspace\\()[^\\s|]+`));
    if (later) return `swaps a missing workspace for something else: ${later[0]}`;
  }
  return null;
}

describe("no route falls back to a shared workspace", () => {
  it("notices every way this has been written", () => {
    for (const bad of [
      `const t = (await workspaceKey(req.nextUrl.searchParams.get("wsid"))) ?? "default";`,
      `const t = (await workspaceKey((body.wsid as string) ?? null)) ?? 'default';`,
      `const t = (await workspaceKey(v)) || "public";`,
      `const t = (await workspaceKey(v)) ?? SHARED;`,
      `const t = (await callerWorkspace(req))\n    ?? "everyone";`,
      `const key = await workspaceKey(v);\n  store.list(key ?? undefined);`,
      `const key = await workspaceKey(v);\n  save(key || "guest");`,
      `const tenant = given ?? "default";`,
    ]) expect(sharedWorkspace(bad), bad).not.toBeNull();

    for (const fine of [
      `const key = await workspaceKey((body.wsid as string) ?? null);\n  if (!key) return noWorkspace();`,
      `const key = await workspaceKey(typeof body.wsid === "string" ? body.wsid : null);`,
      `const tenant = await workspaceToRead(p.get("wsid"));`,
      `const key = await workspaceKey(v);\n  return key ?? NextResponse.json({ error: "no_key" }, { status: 400 });`,
    ]) expect(sharedWorkspace(fine), fine).toBeNull();
  });

  it("in any route or library", () => {
    const allowed: Record<string, string> = {
      "lib/workspace-access.ts": "the one place that answers for a missing workspace",
      "lib/creative/pipeline.ts": `goal || "default" is a campaign goal, not a workspace`,
    };
    const found = [...files(join(root, "app")), ...files(join(root, "lib"))]
      .map((p) => [relative(root, p), sharedWorkspace(code(p))] as const)
      .filter(([p, why]) => why && !allowed[p]);
    expect(found).toEqual([]);
  });

  // The empty workspace is only empty while nothing can be saved to it.
  it("the empty workspace is for reading only", () => {
    for (const p of files(join(root, "app")).filter((f) => f.endsWith("route.ts"))) {
      const [, ...handlers] = code(p).split(/(?=^export async function )/m);
      for (const h of handlers) {
        if (!/^export async function GET\b/.test(h)) expect(h, relative(root, p)).not.toMatch(/workspaceToRead|NOBODY/);
      }
      expect(code(p).split(/^export async function /m)[0].replace(/^import .*$/gm, ""), relative(root, p)).not.toMatch(/workspaceToRead|NOBODY/);
    }
  });

  it("and every route that reads or refuses this way is tried above", () => {
    const using = (name: string) => files(join(root, "app/api"))
      .filter((p) => p.endsWith("route.ts") && new RegExp(`\\b${name}\\(`).test(code(p)))
      .map((p) => relative(join(root, "app/api"), p).replace(/\/route\.ts$/, "")).sort();
    // These only ever answer someone signed in, who always has a workspace.
    const signedInOnly = ["assistant", "live/autopilot", "live/post", "tomorrow"];
    expect(using("workspaceToRead")).toEqual(READS.map(([p]) => p).sort());
    expect(using("noWorkspace").filter((p) => !signedInOnly.includes(p))).toEqual(WRITES.map(([p]) => p).sort());
  });
});
