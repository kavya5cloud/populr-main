import { beforeEach, describe, expect, it, vi } from "vitest";

// Who writes first in the UGC studio. A person is waiting on the button, so the quick provider
// goes to the front and the rest of the chain stays behind it.
const generateText = vi.hoisted(() => vi.fn(async (_: { preferProvider?: string }) => ({ ok: false as const, error: "none" })));
vi.mock("@/lib/services/llm", async (real) => ({ ...(await real<typeof import("@/lib/services/llm")>()), generateText, configuredProviderNames: () => ["gemini", "groq"], siteText: async () => null }));

import { generateUgcWithAi } from "@/lib/ugc/ai";
import { ideasFor } from "@/lib/ugc/ideas";
import type { UgcBrief } from "@/lib/ugc/types";

const brief = (language: string): UgcBrief => ({ product: "Asha's Bakery", audience: "people in Pune", outcome: "fresh bread", format: "slideshow", creatorStyle: "founder", voiceStyle: "conversational", language } as UgcBrief);
const asked = () => generateText.mock.calls.map(([o]) => o.preferProvider);

describe("the studio asks the quick AI first", () => {
  beforeEach(() => generateText.mockClear());
  it("for scripts and ideas in English", async () => {
    await generateUgcWithAi("t", brief("en-IN"), { versions: 1 }); await ideasFor(brief("en-IN"));
    expect(asked().length).toBeGreaterThanOrEqual(2);
    expect(new Set(asked())).toEqual(new Set(["groq"]));
  });
  it("and leaves the order alone in other languages", async () => {
    await ideasFor(brief("hi-IN"));
    expect(asked()).toEqual([undefined]);
  });
});
