import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

export const alt = "Does AI recommend you, or your rival?";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogCard({
    title: "Does AI recommend you, or your rival?",
    sub: "We ask AIs the questions your buyers ask, and show you who they name.",
  });
}
