import { PRICE } from "@/lib/billing/plans";
import { OKARA } from "@/lib/compare";
import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

export const alt = "Populr and Okara compared";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogCard({
    eyebrow: "Populr or Okara",
    title: `$${PRICE.monthly} a month, or $${OKARA.lite}.`,
    sub: "What each one gives you for it, including what Okara does better.",
  });
}
