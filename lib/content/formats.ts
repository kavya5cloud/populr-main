// The kinds of thing Create can make. Apart from the code that makes them, because the page needs
// these names and the other one brings every platform's posting code with it.

export const CONTENT_FORMATS = [
  "post", "thread", "blog", "email", "landing_page", "announcement", "carousel", "video_script",
] as const;
export type ContentFormat = (typeof CONTENT_FORMATS)[number];

export const FORMAT_META: Record<ContentFormat, { label: string; blurb: string; longForm: boolean }> = {
  post: { label: "Text post", blurb: "One idea, one platform-native post.", longForm: false },
  thread: { label: "Thread", blurb: "A sequence that earns the next line.", longForm: false },
  blog: { label: "Blog", blurb: "The long argument, for search and depth.", longForm: true },
  email: { label: "Email", blurb: "Direct to the list, with one ask.", longForm: true },
  landing_page: { label: "Landing page", blurb: "Headline, proof, and a single action.", longForm: true },
  announcement: { label: "Product announcement", blurb: "What shipped, who it's for, why it matters.", longForm: true },
  carousel: { label: "Carousel", blurb: "Slide-by-slide, built to be swiped.", longForm: false },
  // A written deliverable, not a video. The label says so in both halves on purpose: this
  // produces the pages someone takes to a shoot, and Populr does not hold the camera.
  video_script: { label: "Video script and shot list", blurb: "The words, the shots and the caption — for someone else to film.", longForm: true },
};
