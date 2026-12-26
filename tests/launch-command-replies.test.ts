import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// "Queued 23 items for scheduling" was a change of label. So was "Started generation for 5
// assets", and "Campaign idea captured" kept nothing at all. Each reply has to say what changed.

const research = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ getSession: async () => null }));
vi.mock("@/lib/billing/meter", () => ({ aiGate: async () => null }));
vi.mock("@/lib/market/shared", () => ({ marketPlatform: () => ({ research: { run: research } }) }));
import { POST } from "@/app/api/launch/command/route";
import { CANNOT_DO, COMMAND_INTENTS, parseCommand } from "@/lib/launch/command";
import { DEFAULT_LAUNCH, launchInputFor, workspaceStateRepo } from "@/lib/launch/shared";
import { createLaunch } from "@/lib/launch/engine";

import { socialEngine } from "@/lib/social/shared";

const plan = createLaunch(DEFAULT_LAUNCH), total = plan.publishingSchedule.length;
let n = 0, wsid = "";
type Reply = { executed: boolean; outcome: { done: string; details: string[] }; items: Record<string, string>; parsed: { summary: string } };
const say = async (text: string, extra: object = {}): Promise<Reply> => (await POST(new NextRequest("http://localhost/api/launch/command", { method: "POST", body: JSON.stringify({ text, wsid, ...extra }), headers: { "x-forwarded-for": `10.1.0.${n++}` } }))).json();
const all = (r: Reply) => [r.outcome.done, ...r.outcome.details].join("\n");
const count = (r: Reply, status: string) => Object.values(r.items).filter((s) => s === status).length;

const engine = socialEngine();
const publish = vi.spyOn(engine, "publishNow"), schedule = vi.spyOn(engine, "schedule");
beforeEach(() => { wsid = `w${n++}`; research.mockReset(); publish.mockClear(); schedule.mockClear(); });

describe("scheduling and publishing", () => {
  it.each(["Schedule everything", "Publish my posts"])("%s: says it only marked the plan", async (text) => {
    const r = await say(text);
    expect(r.outcome.done).toBe(`I marked ${total} items in the launch plan as in progress. Nothing was scheduled or posted.`);
    expect(count(r, "in_progress")).toBe(total);
    expect(all(r)).toContain("connect an account in Settings");
    expect(publish).not.toHaveBeenCalled(); expect(schedule).not.toHaveBeenCalled();
  });
  it("counts only what it changed, and says so when that is nothing", async () => {
    await say("Schedule everything");
    const r = await say("Schedule everything");
    expect(r.outcome.done).toMatch(/^Nothing changed, and nothing was scheduled or posted\./);
    expect(r.executed).toBe(false);
  });
  it("names the accounts that could post, without claiming it used them", async () => {
    await engine.connectAccount(`anon:${wsid}`, "linkedin", "code", "@latewren");
    const r = await say("Schedule everything");
    expect(all(r)).toContain("Connected: LinkedIn.");
    expect(all(r)).toContain("Nothing was scheduled or posted.");
  });
});

describe("the other commands", () => {
  it("generate: says nothing was written", async () => {
    const r = await say("Generate 10 LinkedIn posts"), changed = count(r, "in_progress");
    expect(changed).toBeGreaterThan(0);
    expect(r.outcome.done).toBe(`Nothing was written. I marked ${changed} LinkedIn item${changed === 1 ? "" : "s"} in the launch plan as in progress.`);
    expect((await say("Generate 10 LinkedIn posts")).outcome.done).toContain("Nothing was written and nothing changed.");
  });
  it("pause: warns that posts already waiting still go out, and how many", async () => {
    expect((await say("Pause everything")).outcome.done).toMatch(/^Nothing changed\./);
    await say("Schedule everything");
    const account = await engine.connectAccount(`anon:${wsid}`, "x", "code", "@latewren");
    await engine.schedule({ tenant: `anon:${wsid}`, accountId: account.id, platform: "x", content: { text: "Hello", assetIds: [] }, assets: [] }, Date.now() + 9e9, "UTC");
    const r = await say("Pause everything");
    expect(r.outcome.done).toBe(`I marked ${total} items in the launch plan as paused.`);
    expect(all(r)).toContain("1 post is still waiting to go out. Cancel it in Publishing.");
    expect((await engine.listJobs(`anon:${wsid}`))[0].state).toBe("scheduled");
  });
  it("launch and campaign: say nothing happened, and save nothing", async () => {
    const save = vi.spyOn(workspaceStateRepo(), "save");
    const launch = await say("Launch my product next week"), campaign = await say("Create a campaign for the beta waitlist");
    expect(launch.outcome.done).toMatch(/^Nothing was launched and nothing changed\. The launch plan runs 28 days, over 4 weeks\./);
    expect(campaign.outcome.done).toMatch(/^Nothing was saved\./);
    expect(all(campaign)).toContain("the beta waitlist");
    expect([launch.executed, campaign.executed]).toEqual([false, false]);
    expect(save).not.toHaveBeenCalled();
  });
  it("research: says what it searched, and which source didn't answer", async () => {
    research.mockResolvedValue({ headline: "No strong market signals detected this week", opportunities: [], sources: { answered: ["news", "competitor_web"], failed: ["reddit"] } });
    const r = await say("research the market");
    expect(all(r)).toContain(`I searched News for "${plan.mission}". Reddit didn't answer.`);
    expect(all(r)).not.toContain("Competitor");
  });
  it("research: doesn't call a failed search a quiet week", async () => {
    research.mockResolvedValue({ headline: "No strong market signals detected this week", opportunities: [], sources: { answered: ["competitor_web"], failed: ["news", "reddit"] } });
    const r = await say("research the market");
    expect(r.outcome.done).toBe("The search didn't work just now, so there is nothing to report. News and Reddit didn't answer.");
    expect(r.executed).toBe(false);
  });
});

describe("whose plan it is", () => {
  it("says when it's our example", async () => { expect(all(await say("Schedule everything"))).toContain("This is our example plan"); });
  it("knows a real one isn't", () => { expect(createLaunch(launchInputFor({ name: "Latewren" })!).mission).not.toBe(DEFAULT_LAUNCH.mission); });
});

describe("the offer beside the button", () => {
  const offers = ["Schedule everything", "Schedule my posts", "Publish now", "Generate 10 LinkedIn posts", "Pause everything", "Launch next week", "Create a campaign for the waitlist"];
  it("promises none of what the command doesn't do", () => {
    for (const t of offers) expect(parseCommand(t).summary, t).toMatch(/This doesn't|I can't|still go out/);
  });
  it("isn't made for what can't be done", () => {
    expect(CANNOT_DO.every((i) => COMMAND_INTENTS.includes(i))).toBe(true);
    for (const t of ["Launch next week", "Create a campaign for the waitlist"]) expect(CANNOT_DO).toContain(parseCommand(t).intent);
    for (const t of ["Schedule everything", "Generate 3 posts", "Pause everything", "research the market"]) expect(CANNOT_DO).not.toContain(parseCommand(t).intent);
  });
});
