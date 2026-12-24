"use client";

import { Logo } from "@/app/components/home/Mark";
// The dashboard, before it has anything to show.
//
// Reading a site and working out what to do about it takes a few seconds, and longer when the
// model is busy. For that whole time the app used to show the onboarding screen with a
// five-line progress list, and the product did not exist yet on screen.
//
// A progress list answers "is it working". It does not answer "what am I getting", and that
// is the question someone has right after pasting a URL. Showing the real layout with
// its content greyed out answers both: the shape of the product arrives immediately, the
// live log says it is moving, and nothing has to be re-learned when the data lands because
// it lands in the boxes already on screen.
//
// Deliberately a separate component rather than the real dashboard with null-guards
// everywhere. The dashboard reads profile, feed, competitors and chat across several hundred
// lines; making every one of them tolerate absence to serve a ten-second window is how a
// working screen acquires a second, worse mode nobody tests.

const BAR = (w: string, h = 12) => ({ width: w, height: h });

/** One grey block. Width as a percentage string so rows look uneven, like real text. */
function Bar({ w, h }: { w: string; h?: number }) {
  return <span className="skl" style={BAR(w, h)} aria-hidden="true" />;
}

export default function DashboardSkeleton({ steps, progress }: { steps: string[]; progress: number }) {
  return (
    <div className="appui dash2 skl-shell" aria-busy="true">
      <aside className="skl-nav" aria-hidden="true">
        <Bar w="58%" h={18} />
        <div className="skl-stack">{["72%", "54%", "66%", "48%", "60%", "52%", "64%"].map((w) => <Bar key={w} w={w} />)}</div>
      </aside>
      <div className="appshell">
        <div className="topbar"><div className="tb-l"><Logo /></div></div>
        <div className="dash2-body" data-tab="agents">
          <main className="dash2-main">
            {/* The one live thing on screen. Everything else is a placeholder, so this carries the
                whole burden of proving the app has not hung, which is why it names the real steps. */}
            <h1 className="home-line">Reading your site.</h1>
            <ol className="skl-steps" role="status">
              {steps.map((s, i) => (
                <li className={progress > i ? "done" : progress === i ? "now" : ""} key={s}>{s}</li>
              ))}
            </ol>
            <div className="skl-cards">
              {["62%", "74%", "56%"].map((w) => (
                <div className="skl-card" key={w}><Bar w="22%" h={10} /><Bar w={w} h={18} /><Bar w="92%" /><Bar w="70%" /></div>
              ))}
            </div>
          </main>
          <div className="dash2-chat" aria-hidden="true">
            <div className="col-body chat-body">
              <div className="skl-stack"><Bar w="88%" /><Bar w="94%" /><Bar w="70%" /></div>
              <div className="skl-msg-me"><Bar w="60%" /></div>
              <div className="skl-stack"><Bar w="92%" /><Bar w="64%" /></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
