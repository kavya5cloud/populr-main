import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DOMAIN_RE } from "@/lib/check/checks";
import { headline, money, totals } from "@/lib/lost-sales/shop";
import { receiptStore } from "@/lib/lost-sales/store";
import { OG_DEFAULTS } from "@/lib/seo";
import Site, { Band } from "../../components/home/Site";
import { Next } from "../Shop";
import Shop from "../Shop";
import Slip from "../Slip";
import "../lost-sales.css";

// One website's receipt, made to be shared. Not indexed: these are pages about other people's
// companies.

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ domain: string }> };

async function load(raw: string) {
  const domain = decodeURIComponent(raw).toLowerCase();
  if (!DOMAIN_RE.test(domain) || domain.length > 253) return null;
  return { domain, receipt: await receiptStore().get(domain).catch(() => null) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const got = await load((await params).domain);
  if (!got) return { title: "Not found", robots: { index: false } };
  const { domain, receipt: r } = got;
  const title = r ? headline(r, domain) : `Would an AI buy from ${domain}?`;
  const description = r ? `They had ${money(totals(r).lostMoney + totals(r).wonMoney, r.currency)} in pretend money to spend on ${r.sells}. See who got it, then send ten to your own website.` : "Ten AI buyers with pretend money go shopping. See who they pay.";
  return {
    title, description,
    robots: { index: false, follow: true },
    alternates: { canonical: `/lost-sales/${domain}` },
    openGraph: { ...OG_DEFAULTS, type: "website", url: `/lost-sales/${domain}`, title, description },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function ReceiptPage({ params }: Props) {
  const got = await load((await params).domain);
  if (!got) notFound();
  const { domain, receipt } = got;
  if (!receipt) return <Site><main><Band silk="clay" title={`Would an AI buy from ${domain}?`} sub="Nobody has sent the buyers here yet."><Shop initial={domain} /></Band></main></Site>;
  return (
    <Site>
      <main>
        <Band silk="clay" title={headline(receipt, domain)}>
          <Slip receipt={receipt} />
          <Next receipt={receipt} />
        </Band>
        <section className="hm-part ls-yours" data-silk="teal">
          <h2>Now try yours</h2>
          <Shop />
        </section>
      </main>
    </Site>
  );
}
