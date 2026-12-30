import type { Metadata } from "next";
import Image from "next/image";
import { AI_REPORT } from "@/lib/billing/plans";
import { OG_DEFAULTS } from "@/lib/seo";
import Site, { Band, End, Faq } from "../components/home/Site";
import Ask from "./Ask";
import "./ai-report.css";

// /ai-report — for companies with a marketing team. They don't want another tool to log in to;
// they want to know whether an AI names them or a rival. The report is made by hand with
// scripts/ai-report.ts, so this page takes a request and a person answers it.

const title = "Does AI recommend you, or your rival?";
const description = "We ask AIs the questions your buyers ask and count who they name: you or your rivals. You get a report with every answer and what to do first.";

export const metadata: Metadata = {
  title: "AI visibility report for companies",
  description,
  alternates: { canonical: "/ai-report" },
  openGraph: { ...OG_DEFAULTS, type: "website", url: "/ai-report", title, description },
  twitter: { card: "summary_large_image", title, description },
};

/** Page 1 of the sample report, in public/ai-report/sample.pdf. */
const SAMPLE = [["Latewren", 0], ["QuickBooks", 61], ["Zoho", 60], ["FreshBooks", 58], ["Xero", 56], ["Wave", 50], ["Chaser", 28], ["Paidnice", 8]] as const;

const PARTS = [
  { file: "rivals", title: "You beside your rivals", text: "How often each of you is named, by each AI and for each kind of question, and who comes first.", alt: "Page 2 of the sample report: tables of how many answers name Latewren and each of seven rivals, by AI and by kind of question." },
  { file: "pages", title: "The pages the AI read", text: "Some AIs search before they answer. You see which sites they found, and the lists that name a rival and leave you out.", alt: "Page 3 of the sample report: the sites found most often, and four comparison pages that name rivals and not Latewren." },
  { file: "actions", title: "What to do first", text: "A short list in order, and each item says which finding it comes from. Your own team can do it, or Populr can.", alt: "Page 4 of the sample report: four numbered things to do, each with the count behind it." },
] as const;

const FAQ = [
  { q: "What do I get for free?", a: "Ten questions, one AI, and an email from us saying who it named. It's enough to see whether you have a problem." },
  { q: "What's in the full report?", a: `About 50 questions, more than one AI, up to seven rivals, every answer and what to do first, as a PDF. It costs $${AI_REPORT.price}, once.` },
  { q: "Is this what ChatGPT tells my buyers?", a: "Not exactly, and we say so in the report. We ask the companies' models directly, and the apps built on them can answer differently. The report names each model we asked and the day we asked it." },
  { q: "How do you count?", a: "We look for the names in the text of each answer. We don't ask another AI to judge it, so you can check every number yourself." },
  { q: "Can you promise AI will recommend us?", a: "No, and nobody can. We can show you where you're missing, what the AIs read instead, and whether that changes when you ask again." },
  { q: "We're an agency. Can we use it for clients?", a: "Yes. Tell us in the form which client it's for, and we'll put the report together for them." },
];

export default function AiReport() {
  return (
    <Site>
      <main className="ar">
        <Band silk="teal" lift title={title} sub="Some of your buyers now ask an AI what to buy. We ask it the same questions and show you who it names." />
        <div className="hm-wide">
          <div className="hm-sheet ar-top">
            <figure>
              <p className="ar-big"><b>0 of 60</b> answers name Latewren</p>
              <dl>
                {SAMPLE.map(([name, share]) => (
                  <div key={name} data-you={share === 0 || undefined}><dt>{name}</dt><dd><i style={{ width: `${share}%` }} />{share}%</dd></div>
                ))}
              </dl>
              <figcaption>From our sample report. We made up Latewren, which chases late invoices. The questions, the answers and the other products are real. <a href="/ai-report/sample.pdf">Read all 8 pages</a></figcaption>
            </figure>
            <Ask />
          </div>
        </div>
        <section className="hm-part hm-wide">
          <h2>What the report shows you</h2>
          <div className="ar-parts">
            {PARTS.map((p) => (
              <article key={p.file}>
                <a href="/ai-report/sample.pdf" aria-label={`${p.title}. Open the sample report`}><Image src={`/ai-report/${p.file}.webp`} width={1200} height={1698} sizes="(min-width:900px) 360px, 100vw" alt={p.alt} /></a>
                <h3>{p.title}</h3>
                <p>{p.text}</p>
              </article>
            ))}
          </div>
        </section>
        <Faq items={FAQ} title="Questions" />
        <End silk="teal" title="Start with the free look" sub="Send your website and two rivals. We'll email you who the AI named.">
          <a className="hm-btn" href="#ask">Ask for my first look</a>
          <a className="hm-btn hm-btn-line" href="/ai-report/sample.pdf">Read the sample report</a>
        </End>
      </main>
    </Site>
  );
}
