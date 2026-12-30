import { DOMAIN_RE } from "@/lib/check/checks";
import { receiptCard } from "@/lib/lost-sales/card";
import { receiptStore } from "@/lib/lost-sales/store";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-card";

export const alt = "Who ten AI buyers paid, on a receipt";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function Image({ params }: { params: Promise<{ domain: string }> }) {
  const domain = decodeURIComponent((await params).domain).toLowerCase();
  const ok = DOMAIN_RE.test(domain);
  return receiptCard(ok ? await receiptStore().get(domain).catch(() => null) : null, domain, ok ? `Would an AI buy from ${domain}?` : "Would an AI buy from you?");
}
