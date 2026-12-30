import OURS from "@/lib/lost-sales/ours.json";
import { receiptCard } from "@/lib/lost-sales/card";
import type { Receipt } from "@/lib/lost-sales/shop";
import { OG_CONTENT_TYPE, OG_SIZE } from "@/lib/og-card";

export const alt = "A receipt for the sales Populr lost to ten AI buyers";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return receiptCard(OURS as Receipt, "us", "Would an AI buy from you?");
}
