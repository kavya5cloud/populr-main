import { MAC_APP } from "@/lib/mac-app";
import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

export const alt = "Populr SEO for Mac";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogCard({
    title: MAC_APP.file ? "Populr SEO, now on Mac" : "Populr SEO, soon on Mac",
    sub: "See your website the way Google, shared links and AI assistants do. Free, no account.",
  });
}
