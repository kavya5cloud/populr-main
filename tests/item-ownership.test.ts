import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { JobEngine } from "@/lib/jobs/engine";
import { SocialPublishingEngine } from "@/lib/social/engine";
import { InMemoryAccountStore } from "@/lib/social/store";
import { InMemoryCredentialStore } from "@/lib/social/oauth";
import { socialEngine } from "@/lib/social/shared";
import { jobEngine } from "@/lib/jobs/shared";

// Knowing a thing's id must not be enough to use it.
//
// The posting routes took an account, draft or post id and acted on it, whoever asked. For X
// the account id is built from a public number, so a stranger who wasn't even signed in could
// have posted as a customer, or disconnected them. These hold the right id and the wrong
// workspace.

vi.mock("@/lib/auth", () => ({ getSession: async () => null }));

const ANN = "33333333-3333-4333-8333-333333333333", BEA = "44444444-4444-4444-8444-444444444444";
const ann = `anon:${ANN}`;
const STRANGERS: [who: string, wsid: string | null][] = [["another visitor", BEA], ["someone with no id", null]];

let n = 0;
type Handler = (req: NextRequest, ctx?: unknown) => Promise<Response>;
async function call(method: string, path: string, wsid: string | null, body?: Record<string, unknown>, id?: string) {
  const mod = (await import(/* @vite-ignore */ join(process.cwd(), "app/api", path, "route.ts"))) as Record<string, Handler>;
  const url = new URL(`http://x/api/${path.replace("[id]", id ?? "")}`);
  if (wsid && !body) url.searchParams.set("wsid", wsid);
  if (id && !path.includes("[id]")) url.searchParams.set("id", id);
  const res = await mod[method](new NextRequest(url, {
    method, headers: { "Content-Type": "application/json", "x-forwarded-for": `203.0.${n >> 8}.${n++ & 255}` },
    ...(body ? { body: JSON.stringify(wsid ? { ...body, wsid } : body) } : {}),
  }), { params: Promise.resolve({ id }) });
  return { status: res.status, json: await res.json() };
}
const connect = async (code: string) => (await call("POST", "social/accounts/connect", ANN, { platform: "x", code, handle: "@ann" })).json.account as { id: string };
const statusOf = async (id: string) => (await socialEngine().listAccounts(ann)).find((a) => a.id === id)?.status;

describe.each(STRANGERS)("%s who knows the id", (_, wsid) => {
  it("can't post through your account", async () => {
    const acc = await connect(`pub${n}`);
    const post = { platform: "x", accountId: acc.id, content: { text: "Not from Ann." } };
    const r = await call("POST", "social/publish", wsid, post);
    expect(r.json.ok ?? false).toBe(false);
    if (wsid) expect(r.json.job).toMatchObject({ error: "account_not_connected", result: null });
    // The same request from Ann goes out, so it was the owner that decided it.
    expect((await call("POST", "social/publish", ANN, post)).json).toMatchObject({ ok: true });
  });

  it("can't schedule something to go out through it later", async () => {
    const acc = await connect(`sch${n}`), at = Date.now() + 60_000;
    await call("POST", "social/schedule", wsid, { platform: "x", accountId: acc.id, at, content: { text: "Later, not from Ann." } });
    const sent = (await socialEngine().dispatchDue(at + 1_000)).filter((j) => j.accountId === acc.id);
    expect(sent).toHaveLength(wsid ? 1 : 0);
    for (const j of sent) expect(j).toMatchObject({ error: "account_not_connected", result: null });
  });

  it("can't disconnect it, and is told the same as for one that isn't there", async () => {
    const acc = await connect(`dis${n}`);
    const theirs = await call("POST", "social/accounts/disconnect", wsid, { accountId: acc.id });
    expect(theirs).toEqual(await call("POST", "social/accounts/disconnect", wsid, { accountId: "acc_x_nobody" }));
    expect(theirs.status).toBe(404);
    expect(await statusOf(acc.id)).toBe("connected");
    expect((await call("POST", "social/accounts/disconnect", ANN, { accountId: acc.id })).json.ok).toBe(true);
    expect(await statusOf(acc.id)).toBe("disconnected");
  });

  it("can't read, change or delete your draft", async () => {
    const { id } = (await call("POST", "social/drafts", ANN, { title: "Ann's", platforms: ["x"], content: { text: "Ours" } })).json.draft;
    expect((await call("GET", "social/drafts/[id]", wsid, undefined, id)).status).toBe(404);
    expect((await call("PATCH", "social/drafts/[id]", wsid, { title: "Theirs" }, id)).status).toBe(404);
    expect((await call("DELETE", "social/drafts/[id]", wsid, undefined, id)).status).toBe(404);
    expect((await call("GET", "social/drafts/[id]", ANN, undefined, id)).json.draft).toMatchObject({ title: "Ann's" });
    expect((await call("PATCH", "social/drafts/[id]", ANN, { title: "Ann's new" }, id)).json.draft).toMatchObject({ title: "Ann's new" });
    expect((await call("DELETE", "social/drafts/[id]", ANN, undefined, id)).status).toBe(200);
    expect((await call("GET", "social/drafts/[id]", ANN, undefined, id)).status).toBe(404);
  });

  it("can't cancel or resend your post", async () => {
    const acc = await connect(`can${n}`);
    const { id } = (await call("POST", "social/schedule", ANN, { platform: "x", accountId: acc.id, at: Date.now() + 9e6, content: { text: "Ours" } })).json.job;
    expect((await call("POST", "social/cancel", wsid, { jobId: id })).json).toEqual({ ok: false, job: null });
    expect((await call("POST", "social/retry", wsid, { jobId: id })).json).toEqual({ ok: false, job: null });
    expect((await call("POST", "social/cancel", ANN, { jobId: id })).json).toMatchObject({ ok: true, job: { state: "cancelled" } });
  });

  it("can't remove your picture", async () => {
    const { id } = (await call("POST", "social/assets", ANN, { uri: `https://x.test/${n}.png`, mime: "image/png" })).json.asset;
    const has = async () => (await call("GET", "social/assets", ANN)).json.assets.some((a: { id: string }) => a.id === id);
    await call("DELETE", "social/assets", wsid, undefined, id);
    expect(await has()).toBe(true);
    await call("DELETE", "social/assets", ANN, undefined, id);
    expect(await has()).toBe(false);
  });

  it("can't read your job's log or watch it run", async () => {
    const job = jobEngine().createJob("strategy", { workspaceKey: ann });
    for (const path of ["jobs/[id]/logs", "jobs/[id]/events"]) expect((await call("GET", path, wsid, undefined, job.id)).status, path).toBe(404);
    expect((await call("GET", "jobs/[id]/logs", ANN, undefined, job.id)).status).toBe(200);
    expect((await call("GET", "jobs", ANN)).json.jobs.map((j: { id: string }) => j.id)).toContain(job.id);
  });
});

describe("two businesses", () => {
  it("that use the same request key each get their own post and their own job", async () => {
    const social = new SocialPublishingEngine(), jobs = new JobEngine();
    const post = async (tenant: string) => {
      const acc = await social.connectAccount(tenant, "x", `code-${tenant}`);
      return social.publishNow({ tenant, accountId: acc.id, platform: "x", content: { text: `From ${tenant}`, assetIds: [] }, assets: [], idempotencyKey: "k" });
    };
    const [a, b] = [await post("t1"), await post("t2")];
    expect(b.id).not.toBe(a.id); expect(b.content.text).toBe("From t2");
    expect((await post("t1")).id).toBe(a.id); // still only sent once
    const job = (workspaceKey: string) => jobs.createJob("strategy", { workspaceKey }, { idempotencyKey: "k" });
    expect(job("t2").id).not.toBe(job("t1").id);
    expect(job("t1").id).toBe(job("t1").id);
  });

  it("that both run one page each keep their own connection to it", async () => {
    const accounts = new InMemoryAccountStore(), credentials = new InMemoryCredentialStore();
    const engine = new SocialPublishingEngine({ stores: { accounts, credentials } });
    const first = await engine.connectAccount("t1", "x", "samepage"), before = await credentials.get(first.id);
    const second = await engine.connectAccount("t2", "x", "samepage");
    expect(second.id).not.toBe(first.id);
    expect(await credentials.get(first.id)).toEqual(before);
    expect((await engine.listAccounts("t1")).map((a) => a.id)).toEqual([first.id]);
    expect((await engine.listAccounts("t2")).map((a) => a.id)).toEqual([second.id]);
    // Connecting again is the same connection, not a third.
    expect((await engine.connectAccount("t2", "x", "samepage")).id).toBe(second.id);
    await engine.disconnectAccount("t2", second.id);
    expect((await engine.listAccounts("t1"))[0].status).toBe("connected");
  });
});
