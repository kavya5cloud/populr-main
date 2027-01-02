"use client";

import { useCallback, useEffect, useState } from "react";
import { workspaceId } from "@/lib/store";
import { PLATFORM_CHOICES } from "@/lib/assistant/types";
import type { SocialPlatform } from "@/lib/social/types";

// Connecting your accounts. The only implementation of this in the product.
//
// There used to be three: this one, the publishing page, and the connector cockpit. Two of
// them posted to the reference endpoint, which fabricates a connection — a Connect button
// that turns green and links nothing. One place, one real OAuth flow.
//
// One question is answered per row: can Populr post here for me? Not "is a token stored",
// not "is an adapter registered" — both are true of things that still cannot publish, and a
// row claiming Connected when nothing will go out is the most expensive lie here.
//
// So Connected requires an account AND a platform that can reach the provider. Everything
// else is either an action or an honest "not yet".
//
// Two shapes, same logic: `compact` for the dashboard column, `full` for Settings.

type Account = { id: string; platform: SocialPlatform; handle: string; status: string };
type PlatformInfo = { platform: SocialPlatform; live: boolean };

export type Row = {
  platform: SocialPlatform;
  label: string;
  account: Account | null;
  /** The platform can reach the real provider right now. */
  live: boolean;
  earlyAccess: boolean;
};

/** What this row can do, in the user's terms. */
export type RowState = "connected" | "paused" | "linked_not_live" | "connect" | "needs_plan" | "soon";

/**
 * @param hasPlan Whether the account may publish at all — trial or subscription. Defaults
 *   true so a signed-out visitor, who has no plan to be lapsed, still sees Connect rather
 *   than being asked to subscribe before being asked to sign in.
 */
export function stateOf(r: Row, hasPlan = true): RowState {
  const linked = r.account?.status === "connected";
  // Publishing is gated on the plan server-side, so a lapsed account with a perfectly good
  // token still cannot post. Leaving this row on "Connected" would put back the exact lie
  // this component exists to prevent — the connection is real, the publishing is not.
  if (linked && r.live) return hasPlan ? "connected" : "paused";
  if (linked) return "linked_not_live";
  if (r.live) return hasPlan ? "connect" : "needs_plan";
  return "soon";
}

const COPY: Record<RowState, { status: string; hint?: string }> = {
  connected: { status: "Connected" },
  // The account is fine; the plan is not. Said as "Paused" rather than "Expired" because
  // nothing was lost — the token is still here and posting resumes on payment.
  paused: { status: "Paused", hint: "Subscribe to resume" },
  // A token exists but nothing can go out. Saying "Connected" here would be the lie.
  linked_not_live: { status: "Linked", hint: "Publishing opens soon" },
  connect: { status: "" },
  // Built, working, and behind the plan — unlike `soon`, which is not built at all. Two
  // different sentences on purpose: this one is a thing you can buy today.
  needs_plan: { status: "Pro", hint: "Subscribe to connect" },
  // "Coming to Pro", not "Available in Pro". Pinterest has no connection at all, and Meta's three
  // stay here for everyone but its testers until Meta has approved the app (openTo in
  // lib/social/app-credentials). "Available" would sell somebody a thing that doesn't work.
  soon: { status: "Soon", hint: "Coming to Pro" },
};

type Back = { ok: boolean; text: string } | { choose: true; next: string | null };
const NAMED = new Map([...PLATFORM_CHOICES.map((p) => [p.platform as string, p.label] as const), ["slack", "Slack"] as const]);

/** Read off the address once, then taken out of it, so a reload doesn't say it again. */
export function whatHappened(): Back | null {
  const q = new URLSearchParams(window.location.search), how = q.get("connect"), choose = q.get("choose");
  if (!how && !choose) return null;
  window.history.replaceState(null, "", window.location.pathname + window.location.hash);
  if (choose) return { choose: true, next: q.get("next") };
  const name = NAMED.get(q.get("platform") ?? "") ?? "Your account";
  return how === "ok" ? { ok: true, text: `${name} is connected${q.get("handle") ? ` as ${q.get("handle")}` : ""}.` }
    : { ok: false, text: `That didn't connect. ${(q.get("reason") ?? "Try again.").slice(0, 200)}` };
}

/** Facebook signs in a person, and a post goes out from a Page. Which one is theirs to say. */
function ChoosePage({ onDone }: { onDone: (r: Back) => void }) {
  const [pages, setPages] = useState<{ id: string; name: string }[] | null>(null), [busy, setBusy] = useState("");
  const ask = useCallback(async (id?: string) => {
    const failed = { ok: false, text: "Facebook didn't answer. Press Connect and try again." };
    try {
      const r = await fetch("/api/social/pages", id ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) } : { cache: "no-store" });
      const d = await r.json().catch(() => null) as { ok?: boolean; pages?: { id: string; name: string }[]; handle?: string; hint?: string } | null;
      if (!d?.ok) return onDone({ ...failed, text: d?.hint ?? failed.text });
      if (d.pages) setPages(d.pages); else onDone({ ok: true, text: `Facebook is connected as ${d.handle}.` });
    } catch { onDone(failed); }
  }, [onDone]);
  useEffect(() => { void ask(); }, [ask]);
  return (
    <div className="conn-choose" role="group" aria-labelledby="conn-choose-h">
      <p id="conn-choose-h"><b>Which Page should Populr post on?</b></p>
      {!pages ? <p>Asking Facebook for your Pages…</p> : pages.map((p) => <button key={p.id} className="conn-btn" disabled={!!busy} onClick={() => { setBusy(p.id); void ask(p.id); }}>{busy === p.id ? "Connecting…" : p.name}</button>)}
    </div>
  );
}

/** Not a place to post to: a place to ask from. Shown once it can really be added. */
function SlackRow({ onFail }: { onFail: (text: string) => void }) {
  const [slack, setSlack] = useState<{ on: boolean; team: string | null } | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { fetch("/api/slack", { cache: "no-store" }).then((r) => r.json()).then((d) => setSlack({ on: !!d?.on, team: d?.team ?? null }), () => undefined); }, []);
  if (!slack?.on) return null;
  const leave = async () => {
    setBusy(true);
    const ok = await fetch("/api/slack", { method: "DELETE" }).then((r) => r.ok, () => false);
    setBusy(false);
    if (ok) setSlack({ on: true, team: null }); else onFail("Couldn't disconnect Slack. Try again.");
  };
  return (
    <div className="conn-row">
      <span className="conn-name">Slack<em className="conn-handle">{slack.team ?? "Ask for a post there, and press a button to send it"}</em></span>
      {slack.team ? <span className="conn-right"><span className="conn-stat"><span className="conn-status conn-connected">Connected</span></span><button className="conn-btn" disabled={busy} onClick={() => void leave()}>Disconnect</button></span>
        : <button className="conn-btn" disabled={busy} onClick={() => { setBusy(true); window.location.href = `/api/slack/install?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`; }}>{busy ? "…" : "Add to Slack"}</button>}
    </div>
  );
}

export default function AccountConnections({ variant = "compact" }: { variant?: "compact" | "full" } = {}) {
  const full = variant === "full";
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Trial or subscription — the same question the routes ask, asked once for the whole list.
  // Starts true so the rows never flash "Subscribe" at a paying customer while /me is in
  // flight; the only thing a wrong optimistic value costs is one refused click.
  const [hasPlan, setHasPlan] = useState(true);
  /** What came of the trip to LinkedIn or Facebook they are just back from. */
  const [back, setBack] = useState<Back | null>(null);
  useEffect(() => { if (full) setBack(whatHappened()); }, [full]);

  const load = useCallback(async () => {
    try {
      const [d, me] = await Promise.all([
        fetch(`/api/social/accounts?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" })
          .then((r) => r.json()),
        // Best effort. If this fails we assume the plan is fine and let the server refuse —
        // locking someone out of their own accounts because /me timed out is the worse bug.
        fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      ]);
      // Signed out is not lapsed. Those rows want "Connect" (which prompts a sign-in), not
      // a subscription pitch aimed at someone with no account yet.
      setHasPlan(!me?.user || me?.access?.allowed !== false);
      if (!d?.ok) { setErr("Couldn't load your accounts."); return; }

      const live = new Map<SocialPlatform, boolean>(
        (d.platforms as PlatformInfo[]).map((p) => [p.platform, p.live]),
      );
      // Newest connection wins if a platform somehow has more than one.
      const byPlatform = new Map<SocialPlatform, Account>();
      for (const a of d.accounts as Account[]) byPlatform.set(a.platform, a);

      setRows(PLATFORM_CHOICES.map((p) => ({
        platform: p.platform,
        label: p.label,
        account: byPlatform.get(p.platform) ?? null,
        live: live.get(p.platform) ?? false,
        earlyAccess: p.readiness === "early_access",
      })));
      setErr(null);
    } catch { setErr("Couldn't load your accounts."); }
  }, []);

  useEffect(() => { load(); }, [load]);

  /**
   * Connecting is a full-page trip to the provider and back — OAuth cannot happen in a
   * fetch. The route answers 503 if Populr's own credentials are missing, so this checks
   * first rather than dropping someone onto a page of raw JSON.
   */
  const connect = useCallback(async (platform: SocialPlatform) => {
    setBusy(platform); setErr(null);
    try {
      const probe = await fetch(`/api/social/oauth/${platform}/start`, { redirect: "manual" });
      if (probe.type === "opaqueredirect" || probe.status === 0 || probe.ok) {
        window.location.href = `/api/social/oauth/${platform}/start`;
        return;
      }
      const d = await probe.json().catch(() => ({}));
      // 402 is the plan gate. It carries its own sentence — "your free month has ended",
      // "your last payment failed" — and those are different problems with different fixes,
      // so use what the server said rather than flattening both into one generic line.
      if (probe.status === 402) {
        setHasPlan(false);
        setErr(d?.hint || "Publishing is part of the plan. Subscribe to connect an account.");
        return;
      }
      setErr(d?.error === "sign_in_required"
        ? "Sign in first, then connect your account."
        : "That connection isn't available yet. Nothing is wrong on your side.");
    } catch { setErr("Couldn't start the connection. Try again in a moment."); }
    finally { setBusy(null); }
  }, []);

  const disconnect = useCallback(async (accountId: string) => {
    setBusy(accountId); setErr(null);
    try {
      await fetch("/api/social/accounts/disconnect", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId, wsid: workspaceId() }),
      });
      load();
    } catch { setErr("Couldn't disconnect. Try again."); }
    finally { setBusy(null); }
  }, [load]);

  if (!rows) return null;

  const connectedCount = rows.filter((r) => stateOf(r, hasPlan) === "connected").length;

  return (
    <div className={"conn" + (full ? " conn-full" : "")}>
      {!full && (
        <div className="conn-head">
          <span className="label">Accounts</span>
          <span className="conn-count">
            {connectedCount > 0 ? `${connectedCount} connected` : "None connected yet"}
          </span>
        </div>
      )}

      {err && <p className="conn-err" role="alert">{err}</p>}
      {back && ("choose" in back
        ? <ChoosePage onDone={(r) => { if ("ok" in r && r.ok && back.next) { window.location.href = back.next; return; } setBack(r); void load(); }} />
        : <p className={back.ok ? "conn-ok" : "conn-err"} role="status">{back.text}</p>)}

      <div className="conn-list">
        {/* On the dashboard, only what can be connected. Four rows of "Soon" were the longest
            thing on the page and nobody could press any of them. */}
        {rows.filter((r) => full || stateOf(r, hasPlan) !== "soon").map((r) => {
          const state = stateOf(r, hasPlan);
          const copy = COPY[state];
          // Paused is still a live connection, so it keeps the handle and the ability to
          // disconnect. Losing the plan should never look like losing the account.
          const linked = state === "connected" || state === "paused";
          // Settings shows a Subscribe button, which says the same thing as the hint and
          // says it as something you can press. Two of them crowd the row off the screen on
          // a phone. The dashboard has no button, so there the hint is the whole message.
          const canBuy = state === "needs_plan" || state === "paused";
          const hint = canBuy && full ? undefined : copy.hint;
          return (
            <div className="conn-row" key={r.platform}>
              <span className="conn-name">
                {r.label}
                {full && linked && <em className="conn-handle">{r.account!.handle}</em>}
                {full && state === "soon" && <em className="conn-handle">Populr writes for it now</em>}
              </span>

              {state === "connect" ? (
                <button className="conn-btn" disabled={busy === r.platform} onClick={() => connect(r.platform)}>
                  {busy === r.platform ? "…" : "Connect"}
                </button>
              ) : (
                <span className="conn-right">
                  <span className="conn-stat">
                    <span className={"conn-status conn-" + state}>{copy.status}</span>
                    {hint && <em className="conn-hint">{hint}</em>}
                  </span>
                  {/* A link, not a fetch: /api/billing/checkout reads the session, builds the
                      checkout server-side and redirects on to Polar. */}
                  {canBuy && full && (
                    <a className="conn-btn" href="/api/billing/checkout">Subscribe</a>
                  )}
                  {linked && (
                    <button className={full ? "conn-btn" : "conn-x"} title={`Disconnect ${r.label}`}
                      disabled={busy === r.account!.id} onClick={() => disconnect(r.account!.id)}>
                      {full ? "Disconnect" : "×"}
                    </button>
                  )}
                </span>
              )}
            </div>
          );
        })}
        {full && <SlackRow onFail={setErr} />}
      </div>

      {/* Said once, at the bottom, rather than repeated on six rows.
          Two separate facts, and collapsing them would misinform in one direction or the
          other: publishing anywhere is paid, and four of these cannot be published to at
          any price yet. */}
      {full && (
        <p className="conn-note">
          Publishing and scheduling are part of the $15/mo plan, and free during your trial.
          Populr writes your posts either way.
        </p>
      )}
      {rows.some((r) => stateOf(r, hasPlan) === "soon") && (
        <p className="conn-note">
          {full ? "Populr already writes for these." : `Populr also writes for ${rows.filter((r) => stateOf(r, hasPlan) === "soon").map((r) => r.label).join(", ").replace(/, ([^,]*)$/, " and $1")}.`} Posting to them from here
          isn&apos;t live yet. Each platform has to approve it first.
        </p>
      )}
    </div>
  );
}
