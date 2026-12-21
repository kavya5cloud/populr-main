import { OG_CONTENT_TYPE, OG_SIZE, ogCard } from "@/lib/og-card";

// The home page's social card. Without one, every link to Populr shared on LinkedIn, X or Slack
// unfurls as a bare URL — which matters more than usual for a product whose job is
// publishing to those platforms.

export const alt = "Populr — your AI CMO";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return ogCard({
    title: "Your AI CMO fixes your SEO and writes your posts",
    sub: "Paste your website to see what Google and ChatGPT can't read. The check is free.",
  });
}
