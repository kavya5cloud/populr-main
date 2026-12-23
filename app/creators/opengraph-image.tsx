import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

export const alt = "Get paid to film for local businesses, on Populr";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogCard({
    eyebrow: "For creators",
    title: "Get paid to film for businesses near you.",
    sub: "Join free. Show what you film and what you charge.",
  });
}
