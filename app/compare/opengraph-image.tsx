import { PRICE } from "@/lib/billing/plans";
import { OTHER } from "@/lib/compare";
import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

export const alt = "Populr compared with others";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogCard({
    eyebrow: "Populr or the others",
    title: `$${PRICE.monthly} a month, or $${OTHER.lite}.`,
    sub: "What each one gives you for it, including what others do better.",
  });
}
