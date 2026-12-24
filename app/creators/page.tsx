import type { Metadata } from "next";
import Site, { Band } from "@/app/components/home/Site";
import { SHOW_CONTENT_ENGINE } from "@/lib/flags";
import { OG_DEFAULTS } from "@/lib/seo";
import JoinForm from "./JoinForm";

const DESCRIPTION = "Film short videos for local businesses in India. Join free, show what you film and what you charge, and let businesses near you get in touch.";

export const metadata: Metadata = {
  title: "Get paid to film for local businesses",
  description: DESCRIPTION,
  alternates: { canonical: "/creators" },
  openGraph: { ...OG_DEFAULTS, title: "Get paid to film for local businesses", description: DESCRIPTION, url: "/creators", type: "website" },
};

const HOW = [
  { t: "You join", d: "Your profile, your city, what you film and what you charge. We look at every profile before anyone sees it." },
  { t: "A business writes to you", d: "They message you on Instagram or YouTube. They see your profile link, never your email." },
  { t: "You agree it between you", d: "What to film, by when, and the price. They pay you directly, and Populr takes nothing." },
];

export default function Creators() {
  return (
    <Site>
      <main>
        <Band silk="clay" lift title="Film for businesses near you" sub="Bakeries, salons, gyms and shops need short videos. If you film well on a phone, let the ones near you find you." />
        <div className="hm-measure"><div className="hm-sheet"><JoinForm /></div></div>
        {SHOW_CONTENT_ENGINE && <p className="hm-measure cr-biz">Run a business? <a href="/studio/creators">Find someone to film for you</a></p>}
        <section className="hm-part hm-measure">
          <h2>How it works</h2>
          <ol className="cr-how">{HOW.map((s) => <li key={s.t}><b>{s.t}</b><span>{s.d}</span></li>)}</ol>
          <h2 className="cr-h2">Before you join</h2>
          <ul className="cr-know">
            <li>This is new. We can&apos;t promise work, and there may be few businesses in your city yet.</li>
            <li>You don&apos;t need a big following. Businesses want to see that you can film.</li>
            <li>When you post a video you were paid for, turn on the paid partnership label. Your viewers should know.</li>
            <li>Want to be taken off? Write to <a href="mailto:team@trypopulr.in">team@trypopulr.in</a> and we&apos;ll delete your details.</li>
          </ul>
        </section>
      </main>
    </Site>
  );
}
