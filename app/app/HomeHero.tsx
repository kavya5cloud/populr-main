"use client";

import { useEffect, useState } from "react";
import { workspaceId } from "@/lib/store";
import { describeWhen } from "@/lib/assistant/status";
import type { AssistantStatus } from "@/lib/assistant/types";
import type { Result } from "@/lib/results/headline";
import Icon from "@/app/components/Icon";

// What you see when you open Populr.
//
// Not a page you navigate to — the first thing, above everything else. A founder logging in
// is asking one question, "is my marketing handled and does anything need me", and this
// answers it in the first three lines. The dashboard is still underneath for anyone who
// wants to dig; nobody has to.
//
// The greeting and the assistant's status used to be two separate ideas in two places.
// They are one screen because they are one thought.
//
// The setup prompt that used to sit here — "Four questions, about a minute" with a
// Set up my marketing button — is gone. It was a banner across the top of the dashboard
// selling a feature to someone already inside the product, and it pushed the actual work
// below the fold. The Assistant is still reachable from the nav for anyone who wants it.
//
// What stays is the one prompt that is not promotion: posts waiting for approval, shown
// only when there are some, because that is the product asking for something rather than
// offering it.

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

const DISMISS_KEY = "populr:hero:dismissed";

const COUNT = ["", "One thing", "Two things", "Three things"];

export default function HomeHero({ company, left, reading }: { company?: string; /** How many of today's three are still to do. Null before the site has been read. */ left: number | null; reading: boolean }) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  // Dismissible, because "your marketing is running · 14 posts this week · next post 2:30pm"
  // is reassuring the first time and furniture the twentieth. Someone who already knows it is
  // running wants the work, not the reassurance, and it sits above everything else.
  //
  // Read in an effect rather than the initialiser: localStorage during render disagrees with
  // the server on first paint. Dismissing hides the status, never the greeting and never the
  // approval prompt — that one is the product asking for something, and it comes back on its
  // own when there is something to approve.
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    try { setDismissed(window.localStorage.getItem(DISMISS_KEY) === "1"); } catch { /* private mode */ }
  }, []);
  const dismiss = () => {
    setDismissed(true);
    try { window.localStorage.setItem(DISMISS_KEY, "1"); } catch { /* nothing to do */ }
  };

  useEffect(() => {
    fetch(`/api/assistant?wsid=${encodeURIComponent(workspaceId())}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (d?.ok) { setStatus(d.status); setResult(d.result ?? null); } })
      .catch(() => {});   // the hero degrades to the greeting; it is never the reason a page fails
  }, []);

  const configured = status?.configured;

  return (
    <section className="home-hero" aria-label="Your marketing">
      <p className="home-greet">
        {greeting()}{company ? `, ${company}` : ""}.
      </p>

      {/* One line that answers "what should I do today". It used to announce that marketing was
          running, which is the product talking about itself. */}
      <h1 className="home-line">
        {left === null
          ? reading ? "Reading your site." : "Let's see what's worth doing."
          : left === 0 ? "Nothing left to do today."
          : `${COUNT[left]} worth doing today.`}
      </h1>

      {company && !reading && <a className="home-watch" href="/app/live">Watch the agents do today&apos;s posts</a>}

      {/* What moved, before what is queued.
          Activity is the easier thing to show and the less valuable thing to read: a founder
          renews because something changed, not because a queue is full. This sits directly
          under the status line so it is the second thing on the page, and it is absent
          entirely when nothing has been measured — no zero, no "no change yet", nothing. */}
      {result && (
        <p className="home-result">
          <span className="home-result-dot" aria-hidden="true" />
          {result.text}
          <a className="home-result-more" href="/worked">what worked →</a>
        </p>
      )}

      {configured && !status!.paused && !dismissed && (
        <ul className="home-facts">
          <li>
            <Icon name="check" size={13} />
            {status!.plannedThisWeek} {status!.plannedThisWeek === 1 ? "post" : "posts"} planned this week
          </li>
          {status!.nextPublishAt && (
            <li>
              <Icon name="check" size={13} />
              Next post {describeWhen(status!.nextPublishAt).toLowerCase()}
            </li>
          )}
          <li className="home-dismiss-wrap">
            <button
              type="button"
              className="home-dismiss"
              onClick={dismiss}
              aria-label="Hide the status line"
              title="Hide this"
            >
              <Icon name="close" size={13} />
            </button>
          </li>
        </ul>
      )}

      {/* The only thing that is ever asked of the user, and only when it is true. */}
      {configured && status!.awaitingApproval > 0 && (
        <div className="home-needs">
          <p>
            <strong>Needs you:</strong>{" "}
            {status!.awaitingApproval} {status!.awaitingApproval === 1 ? "post" : "posts"} waiting for approval
          </p>
          <a className="home-cta" href={status!.toRead ? "/app/live" : "/studio/social"}>Review</a>
        </div>
      )}

      {/* The way back to a plan that's running. Starting one is offered beside the accounts it
          posts to, further down, so it isn't the second line on the page. */}
      {configured && (
        <div className="home-plan">
          <a className="home-plan-link" href="/app/assistant">{status!.paused ? "Your posting plan is paused" : "Change the posting plan"}</a>
          <a className="home-plan-link" href="/tomorrow">See tomorrow</a>
        </div>
      )}

    </section>
  );
}
