import { MAYBE_SENT, NOT_LIVE } from "./adapters";
import { AdapterRegistry, createAdapterRegistry } from "./registry";
import { createHash } from "node:crypto";
import {
  OAuthService, InMemoryCredentialStore, sealToken, openToken, type CredentialStore,
} from "./oauth";
import { executeJob, type WorkerOutcome } from "./worker";
import { backoffMs, TOO_LATE_MS } from "./scheduler";
import { redact } from "./http";
import {
  InMemoryAccountStore, InMemoryDraftStore, InMemoryHistoryStore, InMemoryJobStore,
  type AccountStore, type DraftStore, type HistoryStore, type JobStore,
} from "./store";
import {
  type ConnectedAccount, type Draft, type OAuthToken, type PostContent, type PublishJob,
  type PublishRequest, type QueueMetrics, type SocialPlatform, type Asset, type ConnectionCheck,
} from "./types";
import { logId } from "@/lib/log-id";

// Cross-Platform Publishing Engine — the facade. Owns the queue and orchestrates accounts,
// OAuth, drafts, publishing, scheduling, retry (exponential backoff), the dead-letter queue
// and idempotency. Execution always goes THROUGH adapters (worker.ts); no platform logic
// lives here. Structured logging + monitoring throughout.
//
// Ids are not secrets: an account's is built from its public number on the platform, and a
// draft's or a post's from a counter and the time. So everything that takes an id also takes
// the workspace asking, and someone else's thing gets the same answer as one that isn't there.

let seq = 0;

/** Mid-send for longer than any server lives: whatever was sending it is gone. */
const STUCK_MS = 5 * 60_000;
/** How long the same request stays the same request. Longer than a post can be late. */
const SAME_REQUEST_MS = 2 * TOO_LATE_MS;
/** Whether an earlier job still answers for its request, or a new one may take its place. */
const stands = (j: PublishJob) => !["cancelled", "failed", "dead_letter"].includes(j.state) || !!j.error?.startsWith(MAYBE_SENT);

export type SocialStores = {
  accounts?: AccountStore; drafts?: DraftStore; jobs?: JobStore; history?: HistoryStore; credentials?: CredentialStore;
};
export type EngineOptions = { now?: () => number; maxRetries?: number; stores?: SocialStores; registry?: AdapterRegistry };

export class SocialPublishingEngine {
  private now: () => number;
  private maxRetries: number;
  readonly registry: AdapterRegistry;
  private oauth: OAuthService;
  private accounts: AccountStore;
  private drafts: DraftStore;
  private jobs: JobStore;
  private history: HistoryStore;
  private credentials: CredentialStore;
  private inFlight = new Map<string, Promise<PublishJob>>(); // the same request, twice at once
  private jobMem = new Map<string, PublishJob>(); // what this server has touched, for metrics and webhooks

  constructor(opts: EngineOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.maxRetries = opts.maxRetries ?? 3;
    this.registry = opts.registry ?? createAdapterRegistry(this.now);
    this.oauth = new OAuthService({ now: this.now });
    this.accounts = opts.stores?.accounts ?? new InMemoryAccountStore();
    this.drafts = opts.stores?.drafts ?? new InMemoryDraftStore();
    this.jobs = opts.stores?.jobs ?? new InMemoryJobStore();
    this.history = opts.stores?.history ?? new InMemoryHistoryStore();
    this.credentials = opts.stores?.credentials ?? new InMemoryCredentialStore();
  }

  // ---- Accounts + OAuth ----

  oauthBegin(platform: SocialPlatform, redirectUri: string, state: string) { return this.oauth.begin(platform, redirectUri, state); }

  async connectAccount(tenant: string, platform: SocialPlatform, code: string, handle?: string): Promise<ConnectedAccount> {
    const token = await this.oauth.complete(platform, code, handle);
    return this.saveConnection(tenant, platform, token);
  }

  /**
   * Store a token obtained elsewhere — the live OAuth flow, which already exchanged the
   * code and identified the account with the real provider.
   *
   * Kept separate from connectAccount rather than folded into it: that one owns the
   * reference exchange, and a single method doing either depending on configuration is how
   * a live connection quietly falls back to a fake one.
   */
  async connectAccountWithToken(tenant: string, platform: SocialPlatform, token: OAuthToken): Promise<ConnectedAccount> {
    return this.saveConnection(tenant, platform, token);
  }

  private async saveConnection(tenant: string, platform: SocialPlatform, token: OAuthToken): Promise<ConnectedAccount> {
    // Two workspaces can both hold the keys to one page. Each keeps its own connection: the
    // second used to overwrite the first one's token and never see the account in its list.
    const base = `acc_${platform}_${token.externalId}`, held = await this.accounts.get(base);
    const id = held && held.tenant !== tenant ? `${base}_${createHash("sha256").update(tenant).digest("hex").slice(0, 10)}` : base;
    const account: ConnectedAccount = {
      id, tenant, platform, handle: token.handle, externalId: token.externalId,
      status: "connected", scopes: token.scopes, connectedAt: this.now(), tokenExpiresAt: token.expiresAt,
    };
    await this.accounts.save(account);
    await this.credentials.save(sealToken(id, platform, token)); // token stored ENCRYPTED
    console.info(JSON.stringify({ event: "social_connect", tenant: logId(tenant), platform, account: id }));
    return account;
  }

  async disconnectAccount(tenant: string, id: string): Promise<boolean> {
    const account = await this.accounts.get(id);
    if (!account || account.tenant !== tenant) return false;
    await this.accounts.save({ ...account, status: "disconnected" });
    await this.credentials.remove(id);
    return true;
  }

  listAccounts(tenant: string) { return this.accounts.list(tenant); }

  async validateAccount(id: string): Promise<ConnectionCheck> {
    const account = await this.accounts.get(id);
    if (!account) return { ok: false, status: "disconnected", detail: "no account" };
    const token = await this.token(id);
    if (!token) return { ok: false, status: "disconnected", detail: "no credential" };
    return this.registry.get(account.platform)!.validateConnection(token);
  }

  private async token(accountId: string): Promise<OAuthToken | null> {
    const cred = await this.credentials.get(accountId);
    return cred ? openToken(cred) : null;
  }

  // ---- Drafts (CRUD) ----

  async createDraft(tenant: string, title: string, platforms: SocialPlatform[], content: PostContent): Promise<Draft> {
    const d: Draft = { id: `draft_${(seq++).toString(36)}_${this.now().toString(36)}`, tenant, title, platforms, content, createdAt: this.now(), updatedAt: this.now() };
    await this.drafts.save(d); return d;
  }
  async updateDraft(tenant: string, id: string, patch: Partial<Pick<Draft, "title" | "platforms" | "content">>): Promise<Draft | null> {
    const d = await this.getDraft(tenant, id); if (!d) return null;
    const next = { ...d, ...patch, updatedAt: this.now() }; await this.drafts.save(next); return next;
  }
  async getDraft(tenant: string, id: string): Promise<Draft | null> {
    const d = await this.drafts.get(id); return d?.tenant === tenant ? d : null;
  }
  listDrafts(tenant: string) { return this.drafts.list(tenant); }
  async deleteDraft(tenant: string, id: string): Promise<boolean> {
    if (!(await this.getDraft(tenant, id))) return false;
    await this.drafts.remove(id); return true;
  }

  // ---- Publishing ----

  private newJob(req: PublishRequest, scheduledAt: number | null, timezone: string | null): PublishJob {
    return {
      id: `pub_${(seq++).toString(36)}_${this.now().toString(36)}`,
      tenant: req.tenant, accountId: req.accountId, platform: req.platform,
      content: req.content, assets: req.assets,
      state: scheduledAt ? "scheduled" : "queued", attempts: 0, maxRetries: this.maxRetries,
      scheduledAt, timezone, nextAttemptAt: null, idempotencyKey: req.idempotencyKey ?? null,
      result: null, error: null, createdAt: this.now(), updatedAt: this.now(), logs: [],
    };
  }

  private async persist(job: PublishJob) { this.jobMem.set(job.id, job); await this.jobs.save(job); }
  private log(job: PublishJob, level: "info" | "warn" | "error", message: string) {
    job.logs.push({ at: this.now(), level, message });
    console.info(JSON.stringify({ event: "social_job", jobId: job.id, platform: job.platform, level, message }));
  }

  /**
   * The same request never makes two posts. The answer comes from the saved jobs, not from this
   * server's memory: a pass that is cut off is carried on by a different server.
   *
   * A key is only ever the same key within one workspace, or a stranger's would hand back your post.
   */
  private once(req: PublishRequest, make: () => Promise<PublishJob>): Promise<PublishJob> {
    if (!req.idempotencyKey) return make();
    const key = JSON.stringify([req.tenant, req.idempotencyKey]), going = this.inFlight.get(key);
    if (going) return going;
    const job = this.jobs.byKey(req.tenant, req.idempotencyKey, this.now() - SAME_REQUEST_MS)
      .then((had) => (had && stands(had) ? had : make()))
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, job);
    return job;
  }

  /** Publish immediately. Idempotent on idempotencyKey. */
  publishNow(req: PublishRequest): Promise<PublishJob> {
    return this.once(req, async () => {
      const job = this.newJob(req, null, null);
      await this.persist(job);
      return (await this.runJob(job.id)) ?? job;
    });
  }

  /** Schedule for a UTC epoch (compute it from a timezone via lib/social/scheduler). */
  schedule(req: PublishRequest, at: number, timezone: string): Promise<PublishJob> {
    return this.once(req, async () => {
      const job = this.newJob(req, at, timezone);
      this.log(job, "info", `Scheduled for ${new Date(at).toISOString()} (${timezone})`);
      await this.persist(job);
      return job;
    });
  }

  /** Run a single job through its adapter, handling retry/backoff/DLQ + history. */
  async runJob(id: string): Promise<PublishJob | null> {
    const job = await this.jobs.claim(id, this.now());
    return job ? this.send(job) : this.jobs.get(id);
  }

  /** Send a job this server has claimed. */
  private async send(job: PublishJob): Promise<PublishJob> {
    const account = await this.accounts.get(job.accountId);
    const token = await this.token(job.accountId).catch(() => null);
    // Checked here, where every post passes, so no route and no saved post can go around it.
    if (!account || account.tenant !== job.tenant || account.status !== "connected" || !token) {
      job.state = "failed"; job.error = "account_not_connected"; this.log(job, "error", "Account not connected");
      job.attempts += 1; await this.finalizeFailure(job); return job;
    }

    job.attempts += 1; job.updatedAt = this.now();
    this.log(job, "info", `Publishing to ${job.platform} (attempt ${job.attempts})`);
    await this.persist(job);

    // One post that throws must not take the rest of the queue down with it.
    const { result, refreshedToken } = await executeJob(job, token, { registry: this.registry, oauth: this.oauth, now: this.now })
      .catch((e): WorkerOutcome => ({ result: { ok: false, platform: job.platform, error: redact(String(e)).slice(0, 200), at: this.now() }, refreshedToken: null }));
    if (refreshedToken) { // re-persist the refreshed token (still encrypted)
      await this.credentials.save(sealToken(job.accountId, job.platform, refreshedToken));
      await this.accounts.save({ ...account, tokenExpiresAt: refreshedToken.expiresAt });
      this.log(job, "info", "Access token refreshed");
    }

    job.result = result; job.updatedAt = this.now();
    if (result.ok) {
      job.state = "published"; job.error = null;
      this.log(job, "info", `Published: ${result.permalink}`);
      await this.appendHistory(job);
    } else {
      job.error = result.error ?? "publish_failed";
      await this.finalizeFailure(job);
    }
    await this.persist(job);
    return job;
  }

  private async finalizeFailure(job: PublishJob) {
    // A platform that isn't connected to a real provider won't be by the next retry; trying
    // again five times only delays telling the founder. And one that may be up already must
    // not go up twice.
    const permanent = [NOT_LIVE, MAYBE_SENT].some((p) => job.error?.startsWith(p));
    if (!permanent && job.attempts <= job.maxRetries) {
      job.state = "queued";
      job.nextAttemptAt = this.now() + backoffMs(job.attempts);
      this.log(job, "warn", `Retry ${job.attempts}/${job.maxRetries} after backoff (${backoffMs(job.attempts)}ms): ${job.error}`);
    } else {
      job.state = "dead_letter";
      this.log(job, "error", `Dead-letter after ${job.attempts} attempts: ${job.error}`);
      await this.appendHistory(job);
    }
    await this.persist(job);
  }

  private async appendHistory(job: PublishJob) {
    await this.history.append({
      id: `hist_${job.id}`, tenant: job.tenant, jobId: job.id, accountId: job.accountId, platform: job.platform,
      state: job.state, externalId: job.result?.externalId ?? null, permalink: job.result?.permalink ?? null,
      attempts: job.attempts, publishedAt: job.state === "published" ? this.now() : null, error: job.error,
    });
  }

  /**
   * Run every job that is due: scheduled time reached, backoff elapsed.
   *
   * `until` is a wall-clock time after which no further job is STARTED. Each job is a
   * network call to a platform, one after another, so a backlog alone could outlast the 60s
   * function calling this. Jobs not started stay due and the next pass takes them.
   *
   * Two kinds are not sent but handed back to the owner, with retry left to them: a post more
   * than a day late, and one whose server vanished halfway, which may be up already.
   */
  async dispatchDue(now = this.now(), opts: { until?: number } = {}): Promise<PublishJob[]> {
    const out: PublishJob[] = [];
    for (const due of await this.jobs.due(now, now - STUCK_MS)) {
      if (opts.until !== undefined && Date.now() >= opts.until) break;
      const stuck = due.state === "publishing", late = now - (due.scheduledAt ?? due.createdAt) > TOO_LATE_MS;
      if (!stuck && !late) { const job = await this.runJob(due.id); if (job) out.push(job); continue; }
      const job = await this.jobs.claim(due.id, this.now(), [due.state]);
      if (job) out.push(await this.handBack(job, stuck
        ? `${MAYBE_SENT}: Populr was cut off while sending it. Look at the account before you press retry.`
        : "Not sent, because it was more than a day late. Press retry to post it now."));
    }
    return out;
  }

  private async handBack(job: PublishJob, why: string): Promise<PublishJob> {
    job.state = "dead_letter"; job.error = why; job.updatedAt = this.now();
    this.log(job, "error", why);
    await this.persist(job);
    return job;
  }

  async retry(tenant: string, id: string): Promise<PublishJob | null> {
    const had = await this.jobs.get(id);
    if (had?.tenant !== tenant) return null;
    // Taken straight from "failed", so pressing retry twice sends it once.
    const job = await this.jobs.claim(id, this.now(), ["failed", "dead_letter"]);
    if (!job) return this.jobs.get(id);
    // It is wanted now, whatever time it was meant for, or its own retries would be too late.
    job.error = null; job.nextAttemptAt = null; job.attempts = 0; job.scheduledAt = this.now();
    this.log(job, "info", "Manual retry");
    return this.send(job);
  }

  async cancel(tenant: string, id: string): Promise<boolean> {
    const job = await this.jobs.get(id);
    if (!job || job.tenant !== tenant || job.state === "published" || job.state === "cancelled") return false;
    job.state = "cancelled"; job.updatedAt = this.now(); this.log(job, "info", "Cancelled"); await this.persist(job);
    return true;
  }

  /**
   * Apply a normalized platform webhook (see webhooks.ts). Platform callbacks are the
   * source of truth AFTER dispatch: a provider can confirm, fail or delete a post
   * asynchronously, and a revoked token must mark the account disconnected.
   * Returns what changed so the API can report it.
   */
  async applyWebhook(e: {
    platform: SocialPlatform; type: string; externalId: string | null;
    accountExternalId: string | null; permalink: string | null; error: string | null;
  }): Promise<{ applied: boolean; jobId?: string; accountId?: string; change?: string }> {
    // Token revocation → mark the account disconnected so nothing publishes with it.
    if (e.type === "token.revoked") {
      const all = [...this.jobMem.values()];
      const accId = e.accountExternalId ? `acc_${e.platform}_${e.accountExternalId}` : all.find((j) => j.platform === e.platform)?.accountId;
      if (!accId) return { applied: false };
      const account = await this.accounts.get(accId);
      if (!account) return { applied: false };
      await this.accounts.save({ ...account, status: "disconnected" });
      await this.credentials.remove(accId);
      console.info(JSON.stringify({ event: "social_webhook", type: e.type, platform: e.platform, account: accId }));
      return { applied: true, accountId: accId, change: "account_disconnected" };
    }

    if (!e.externalId) return { applied: false };
    const job = [...this.jobMem.values()].find((j) => j.result?.externalId === e.externalId);
    if (!job) return { applied: false };

    if (e.type === "publish.confirmed") {
      job.state = "published";
      job.error = null;
      if (job.result) job.result = { ...job.result, ok: true, permalink: e.permalink ?? job.result.permalink };
      this.log(job, "info", "Platform confirmed publish");
    } else if (e.type === "publish.failed") {
      job.error = e.error ?? "platform_reported_failure";
      this.log(job, "error", `Platform reported failure: ${job.error}`);
      await this.finalizeFailure(job);
    } else if (e.type === "post.deleted") {
      job.state = "cancelled";
      this.log(job, "warn", "Post deleted on the platform");
    } else {
      return { applied: false, jobId: job.id };
    }

    job.updatedAt = this.now();
    await this.persist(job);
    await this.appendHistory(job);
    console.info(JSON.stringify({ event: "social_webhook", type: e.type, platform: e.platform, jobId: job.id }));
    return { applied: true, jobId: job.id, change: job.state };
  }

  getJob(id: string) { return this.jobs.get(id); }
  listJobs(tenant?: string) { return this.jobs.list(tenant); }
  listHistory(tenant: string) { return this.history.list(tenant); }

  /** Scheduled jobs for a calendar view. */
  scheduledJobs(tenant: string): PublishJob[] {
    return [...this.jobMem.values()].filter((j) => j.tenant === tenant && j.state === "scheduled").sort((a, b) => (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0));
  }

  /** Counts the jobs given, or only what this server has touched, which is rarely all of them. */
  metrics(tenant?: string, jobs: PublishJob[] = [...this.jobMem.values()]): QueueMetrics {
    const all = jobs.filter((j) => !tenant || j.tenant === tenant);
    const c = (s: PublishJob["state"]) => all.filter((j) => j.state === s).length;
    const retrying = all.filter((j) => j.state === "queued" && j.attempts > 0).length;
    const attempted = all.filter((j) => j.attempts > 0);
    return {
      queued: c("queued"), scheduled: c("scheduled"), publishing: c("publishing"), published: c("published"),
      failed: c("failed"), deadLetter: c("dead_letter"), retrying,
      avgAttempts: attempted.length ? Math.round((attempted.reduce((s, j) => s + j.attempts, 0) / attempted.length) * 100) / 100 : 0,
    };
  }

  /** Helper to turn asset descriptors into Asset objects (multiple assets per post). */
  static asset(kind: Asset["kind"], uri: string, mime: string, alt?: string): Asset {
    return { id: `ast_${uri.length}_${mime.length}_${uri.slice(-6)}`, kind, uri, mime, altText: alt };
  }
}
