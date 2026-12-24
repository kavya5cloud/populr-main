"use client";
import { useEffect, useState } from "react";
import ReelView from "@/app/studio/ugc/ReelView";
import { reelFor } from "@/lib/ugc/reel";
import { stockSrc } from "@/lib/ugc/stock";
import type { UgcFormat } from "@/lib/ugc/types";

// Posts for an AI agent, drawn by the studio's own code rather than mocked up here. The agent is
// made up, and the page says so.
const POSTS: { format: UgcFormat; back: string; hook: string; lines: string[] }[] = [
  { format: "chat", back: "laptop", hook: "", lines: ["file everything that isn't from a client", "done. 41 filed, 6 from clients left for you", "tell Meera Thursday works", "drafted. read it before it goes?", "looks good, send it"] },
  { format: "slideshow", back: "desk-coffee", hook: "3 jobs to hand to an inbox agent", lines: ["file what isn't from a client", "draft the replies you keep putting off", "ask you before anything is sent"] },
  { format: "product_demo", back: "laptop", hook: "This is my inbox at nine.", lines: ["This is my inbox at nine.", "One prompt. Keep clients, file the rest.", "Same inbox, a minute later."] },
  { format: "comparison", back: "desk-flowers", hook: "monday morning, two ways", lines: ["open 47 emails, one by one", "read the 6 that need you", "and undo anything it filed wrong"] },
];

export default function AgentReels() {
  const [calm, setCalm] = useState(true);
  useEffect(() => setCalm(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  return (
    <div data-nosnippet=""><ul className="hm-reels">
      {POSTS.map((p) => {
        const reel = reelFor({ hook: { id: "", text: p.hook, rationale: "", strength: 0 }, scenes: p.lines.map((line, index) => ({ index, at: 0, line, visual: "" })) }, p.format, "Inbox agent");
        return <li key={p.format}><ReelView reel={reel} back={stockSrc(p.back, true)} media={null} play={!calm} label={`Example post: ${p.lines.join(" ")}`} /></li>;
      })}
    </ul></div>
  );
}
