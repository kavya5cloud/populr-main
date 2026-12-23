import type { UgcFormat } from "./types";

// What a format card says before we know the business. Each one describes itself in its own
// style, so it's a true example of the format and not an advert for a company that isn't theirs.
export const SAMPLES: Record<UgcFormat, { hook: string; lines: string[] }> = {
  wall_of_text: { hook: "one honest note", lines: ["this is a wall of text.", "one honest note about what you sell, typed the way you'd text a friend, sitting still over footage of your place.", "people stop to finish reading it. that's the whole trick."] },
  slideshow: { hook: "a slideshow is one idea a slide", lines: ["the first slide says who it's for", "the middle ones show how you do it", "each one is short enough to read twice", "the last one says where to find you"] },
  chat: { hook: "do you deliver to my area?", lines: ["do you deliver to my area?", "this is where your answer goes, straight from your site", "and what does it cost?", "the real price, so nobody has to ask again", "ok, sending this to my sister"] },
  reasons: { hook: "3 reasons, on one picture", lines: ["Something you make differently", "Something people can check", "Something about the price"] },
  reply: { hook: "is it actually worth it?", lines: ["pick the question you hear most", "answer it in the first line", "then show the proof"] },
  problem_solution: { hook: "say the annoying part out loud", lines: ["the problem, the way a customer would put it", "then what you do about it", "and what to do next"] },
  comparison: { hook: "same job, two ways", lines: ["how it's usually done", "how you do it", "and what's different at the end"] },
  testimonial: { hook: "A real customer, on their own phone.", lines: ["A real customer, on their own phone.", "[Say how you found this place.]", "You send them the questions. They answer in their words."] },
  product_demo: { hook: "Show it working. One take.", lines: ["Show it working. One take.", "Hands in frame, no music, no intro.", "Say what you're doing while you do it."] },
  unboxing: { hook: "Open it on camera.", lines: ["Open it on camera.", "[Say the first thing you notice.]", "Keep the first reaction. Don't film it twice."] },
  day_in_life: { hook: "Start before you open.", lines: ["Start before you open.", "Lights on, first batch, first customer.", "Thirty seconds of an ordinary day."] },
};
