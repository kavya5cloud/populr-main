import type { Person, Plan } from "@/lib/outreach/types";

// What a visitor without an account sees: the room at work on people who don't exist. Latewren is
// our made-up startup and so are the studios, on addresses nobody can own. The page says so.

export const EXAMPLE_PLAN: Plan = {
  kind: "design studios", place: "Bengaluru India", about: "late invoices", site: "latewren.example", brand: "Latewren", sender: "Asha", address: "", inbox: "gmail", aDay: 5, language: "en-IN", confirm: [], page: 0, filledOn: "",
  text: "Subject: Who chases your late invoices?\n\nHi [first name],\n\n[One true thing you saw on their site.]\n\nWho asks the client when one of those isn't paid on time? Latewren watches your invoices and emails the client for you, politely, until it is.\n\nIt costs $12 a month. Can I send you the three emails it would write?\n\n[Your name], Latewren",
};
const at = (i: number, name: string, host: string, line: string): Person => ({ id: `eg${i}`, host, stage: "ready", name, url: "", email: `hello@${host}`, line, quote: "", quoteUrl: "", own: "", why: "", pasted: false, mid: "", addedAt: 0, writtenAt: 0, sentAt: null, followedAt: null });
export const EXAMPLE_PEOPLE: Person[] = [
  at(1, "Studio Marrow", "marrow.example", "Your site says you take on twelve brand projects a year."),
  at(2, "Paper Kite", "paperkite.example", "Your site says you design menus for forty cafes in Indiranagar."),
  at(3, "Nine Yards", "nineyards.example", "Your site says you bill in three parts, and the last one when the site goes live."),
  at(4, "Ofc. Tulsi", "tulsi.example", "Your site says you are four people working with clients in six countries."),
  at(5, "Lowtide", "lowtide.example", "Your site says you started as a letterpress shop in 2016."),
  at(6, "Plain Arrow", "plainarrow.example", "Your site says every project ends with a printed handbook."),
];
