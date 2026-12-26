import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FirstLook from "@/app/app/_components/FirstLook";
import type { Board, Job } from "@/lib/work/types";

// Someone with no account reads their plan. It used to be there, blurred, under a card asking
// for a password.

const job = (agent: Job["agent"], title: string): Job => ({ id: `${agent}:${title}`, agent, title, why: "" });
const board: Board = {
  at: Date.now(), url: "https://latewren.example", domain: "latewren.example", score: 71, skipped: [],
  jobs: [job("ugc", "Film the reminder going out"), job("articles", "What a late invoice costs"), job("x", "Never chase a paid invoice")],
  checks: [{ id: "t", label: "Title", passed: true, detail: "" }], pages: [{ url: "https://latewren.example", title: "Latewren" }],
} as Board;
const nothing = () => {};
const show = (over: Partial<Parameters<typeof FirstLook>[0]> = {}) => renderToStaticMarkup(createElement(FirstLook, {
  board, name: "Latewren", busy: "", error: "", reading: false, tried: false, done: new Set<string>(), written: [],
  onOpen: nothing, onWork: nothing, onRefresh: nothing, onJoin: nothing, onOther: nothing, ...over,
}));

describe("the first look", () => {
  it("shows every job and the score, with nothing over them", () => {
    const html = show();
    for (const j of board.jobs) expect(html).toContain(j.title);
    expect(html).toContain("Three things Latewren should do today"); expect(html).toContain("71");
    expect(html).not.toMatch(/password|trial-lock/);
  });
  it("puts what can be written on the spot before what has to be filmed", () => {
    const html = show();
    expect(html.indexOf("What a late invoice costs")).toBeLessThan(html.indexOf("Film the reminder"));
  });
  it("says the first one needs no account, and stops saying so once it's used", () => {
    expect(show()).toContain("need an account for your first piece of writing"); expect(show({ tried: true })).not.toContain("need an account for your first"); expect(show({ tried: true })).toContain("Fixes for your site stay free");
  });
  it("keeps what was written in reach after its panel is closed", () => {
    expect(show({ written: [{ id: "d", title: "What a late invoice costs", channel: "articles", body: "…", approved: false }] })).toContain("Read it");
  });
  it("offers an account without insisting", () => { const html = show(); expect(html).toContain("Create a free account"); expect(html).toContain("Log in"); });
});

describe("what they asked for", () => {
  const page = readFileSync("app/app/page.tsx", "utf8");
  it("is written after they sign up, without asking twice", () => { expect(page).toContain("sessionStorage.setItem(JOB_KEY, jobKey(job))"); expect(page).toContain("sessionStorage.removeItem(JOB_KEY)"); });
  it("is that job and not one in another account that happens to share its id", () => expect(page).toContain("jobKey(j) === key"));
  it("is asked for behind a window that can be closed", () => { expect(page).not.toContain("forced"); expect(readFileSync("app/app/_components/AuthModal.tsx", "utf8")).not.toContain("forced"); });
});
