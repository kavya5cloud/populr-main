import type { Metadata } from "next";
import OURS from "@/lib/lost-sales/ours.json";
import { headline, totals, type Receipt } from "@/lib/lost-sales/shop";
import { OG_DEFAULTS } from "@/lib/seo";
import Site, { Band, Faq } from "../components/home/Site";
import Shop from "./Shop";
import Slip from "./Slip";
import "./lost-sales.css";

// /lost-sales — ten AI buyers with pretend money go shopping for what a website sells, and it
// gets a receipt for what it lost. Ours is on the page first, whatever it says: we can't laugh
// at someone else's before showing our own.

const ours = OURS as Receipt;
const title = "Would an AI buy from you?";
const description = "Ten AI buyers with pretend money go shopping for what you sell. Watch who they pay, and get a receipt for the sales you lost. Free, no account.";

export const metadata: Metadata = {
  title: "Would an AI buy from you? Get your receipt",
  description,
  alternates: { canonical: "/lost-sales" },
  openGraph: { ...OG_DEFAULTS, type: "website", url: "/lost-sales", title, description },
  twitter: { card: "summary_large_image", title, description },
};

const FAQ = [
  { q: "What happens when I press the button?", a: "One AI reads your home page and invents ten people who need what you sell, each with a city, a problem and a budget. Then a second AI plays each of them, one at a time, and has to pick one thing to buy." },
  { q: "Do the buyers know they're being tested?", a: "They aren't told your name, your website or that this is about you. If one of them buys from you, it already knew you." },
  { q: "Is this real money?", a: "No. The buyers and their budgets are made up. The choices are real answers from an AI, printed as it gave them." },
  { q: "Which AI are the buyers?", a: "Sarvam 105B, made by an Indian company, answering from memory without searching the web. ChatGPT, Claude or Gemini could choose differently." },
  { q: "Will I get the same receipt tomorrow?", a: "Probably not line for line. Ten buyers is a small shop. We keep a website's receipt for a day, and after that you can send ten new ones." },
  { q: "It says nobody thought of me. What do I do?", a: "Say plainly on your home page what you sell and who it's for, let AI crawlers read it, and get onto the lists and comparisons people already trust. Populr checks the first two for you and writes the pages." },
];

export default function LostSales() {
  const t = totals(ours);
  return (
    <Site>
      <main>
        <Band silk="clay" title={title} sub="We send ten AI buyers shopping for what you sell, with pretend money. You get the receipt.">
          <Shop />
        </Band>
        <section className="hm-part hm-wide">
          <div className="ls-ours">
            <div>
              <h2>{t.won ? "We sent them to ourselves first" : "We went first. Nobody bought from us."}</h2>
              <p className="ls-say">This is Populr&apos;s own receipt. {headline(ours, "us")} {t.thought ? `${t.thought} of them considered us.` : "Not one of them even considered us."}</p>
              <p className="ls-say">When someone asks an AI what to buy and it leaves you out, there&apos;s no visit, no missed call and nothing in your reports. So we made something you can hold up in a meeting.</p>
            </div>
            <div className="ls-paper"><Slip receipt={ours} /></div>
          </div>
        </section>
        <Faq items={FAQ} title="Questions" />
      </main>
    </Site>
  );
}
