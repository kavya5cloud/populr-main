import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Piece, { marked } from "@/app/app/_components/Piece";
import ReadBack from "@/app/app/_components/ReadBack";
import { coldEmail } from "@/lib/work/email";

// A finished piece is drawn the way it will look where it goes, and what needs checking is
// marked in it. There used to be a yellow list of seven sentences on top of plain text.

type Props = Parameters<typeof Piece>[0];
const show = (o: Partial<Props>) => renderToStaticMarkup(createElement(Piece, { title: "What does a late invoice cost?", text: "It costs an hour.", brand: "Latewren", domain: "latewren.example", ...o }));

describe("each piece looks like what it is", () => {
  it("a post, with its real length and nothing invented around it", () => {
    const html = show({ agent: "x" });
    expect(html).toContain("Latewren"); expect(html).toContain("17 of 280 characters");
    expect(html).not.toMatch(/@\w|likes?|repost|follower/i);
  });
  it("a reply, under the question it answers", () => { const html = show({ agent: "reddit" }); expect(html.indexOf("What does a late invoice cost?")).toBeLessThan(html.indexOf("It costs an hour.")); });
  it("an email, with its subject on its own and the second one apart", () => {
    const html = show({ agent: "outreach", text: coldEmail("Subject: Late invoices\n\nDo clients pay late?\n---\nStill chasing?", { brand: "Latewren", english: true }) });
    expect(html).toContain("<b>Late invoices</b>"); expect(html).not.toContain("Subject:"); expect(html.match(/<article/g)).toHaveLength(2);
  });
  it("a page title, as it is in Google and as it will be", () => {
    const html = show({ google: { title: "Invoice reminders | Latewren", description: "", was: { title: "Home", description: "" } } });
    expect(html.indexOf("Home")).toBeLessThan(html.indexOf("Invoice reminders | Latewren")); expect(html).toContain("With the fix");
  });
  it("anything else as plain text", () => expect(show({ agent: undefined })).toBe("<p>It costs an hour.</p>"));
});

describe("what needs checking", () => {
  const html = (text: string, doubts: string[]) => renderToStaticMarkup(createElement("p", null, marked(text, doubts)));
  it("is marked where it stands, and the text is all still there", () => {
    expect(html("We won an award. It costs $12.", ["We won an award."])).toBe("<p><mark>We won an award.</mark> It costs $12.</p>");
    expect(html("One. Two. Three.", ["Three.", "One.", "Two. Three."]).replace(/<[^>]+>/g, "")).toBe("One. Two. Three.");
  });
  it("is left alone when there is none of it", () => expect(html("All true.", ["Not here"])).toBe("<p>All true.</p>"));
  const note = (confirm: string[], text: string) => renderToStaticMarkup(createElement(ReadBack, { work: { confirm }, text, domain: "latewren.example", fix: false }));
  it("is counted above the piece, and listed only when it can't be marked", () => {
    expect(note(["We won an award."], "We won an award.")).toContain("Check the marked words."); expect(note(["We won an award."], "We won an award.")).not.toContain("<li>");
    expect(note(["+91 98200 00000"], "Paste this.")).toContain("<li>+91 98200 00000</li>");
  });
});
