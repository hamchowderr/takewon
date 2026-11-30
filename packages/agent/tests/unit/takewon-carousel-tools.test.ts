import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CAROUSEL_LOOKS, checkCarousel, makeCarousel } from "../../src/mastra/takewon/carousel";
import { type DashClient, useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import {
  TAKEWON_INSTRUCTIONS,
  TAKEWON_READ_TOOLS,
  takewonTools,
} from "../../src/mastra/takewon/tools";

/**
 * The agent's carousel tools: draw one from slides written as text, from a file in the
 * library, and check how the drawing is going. Convex is stood in for by a client that
 * writes down what it was asked.
 */
const USER = "u-carousel";
type Call = { name: string; args: Record<string, unknown> };
let calls: Call[] = [];
let progress: unknown = { status: "drawing" };

const client = {
  query: async (ref: never, args: Record<string, unknown>) => {
    const name = getFunctionName(ref);
    calls.push({ name, args });
    if (name === "library:byShortId")
      return args.shortId === "V404" ? null : { _id: `item_${args.shortId}` };
    if (name === "carousels:progress") return progress;
    throw new Error(`No answer for ${name}`);
  },
  mutation: async (ref: never, args: Record<string, unknown>) => {
    const name = getFunctionName(ref);
    calls.push({ name, args });
    if (name === "carousels:makeFromText") return { jobId: "job_1" };
    throw new Error(`No answer for ${name}`);
  },
  action: async () => {
    throw new Error("No actions here");
  },
};

// biome-ignore lint/suspicious/noExplicitAny: a tool's context is wide; these tools read only agent.resourceId
const ctx = { agent: { resourceId: USER } } as any;
// biome-ignore lint/suspicious/noExplicitAny: execute's input type comes from each schema
const run = (tool: { execute?: (input: any, ctx: any) => unknown }, input: unknown) =>
  tool.execute?.(input, ctx);

const onTeam = (organizationId: string | null) =>
  rememberSession(USER, {
    convexToken: "t",
    organizationId,
    automationId: null,
    screen: null,
  } as never);

beforeEach(() => {
  calls = [];
  progress = { status: "drawing" };
  useDashClientForTests(() => client as unknown as DashClient);
  onTeam("team_1");
});
afterEach(() => {
  useDashClientForTests();
  forgetSessions();
});

describe("make_carousel", () => {
  it("draws the slides for the team on screen, from the file named", async () => {
    const made = await run(makeCarousel, {
      slides: "Hook: Charge more\n\nCTA: Follow",
      layout: "magazine",
      from: "V12",
      handle: "@anaruiz",
    });
    expect(calls).toEqual([
      { name: "library:byShortId", args: { organizationId: "team_1", shortId: "V12" } },
      {
        name: "carousels:makeFromText",
        args: {
          organizationId: "team_1",
          slides: "Hook: Charge more\n\nCTA: Follow",
          layout: "magazine",
          handle: "@anaruiz",
          fromItemId: "item_V12",
        },
      },
    ]);
    expect(made).toEqual({ jobId: "job_1", status: "drawing" });
  });

  it("names a file that is not in the library, and needs a team", async () => {
    await expect(run(makeCarousel, { slides: "Hook: Hi", from: "V404" })).rejects.toThrow(
      /no file V404/,
    );
    onTeam(null);
    await expect(run(makeCarousel, { slides: "Hook: Hi" })).rejects.toThrow(/No team is open/);
  });

  it("offers six looks, each said in a sentence", () => {
    expect(Object.keys(CAROUSEL_LOOKS)).toHaveLength(6);
    expect(makeCarousel.description).toContain("minimal-dark: Light words on near black");
  });
});

describe("check_carousel", () => {
  it("says it is drawing, failed and why, or done with its files and a link", async () => {
    expect(await run(checkCarousel, { jobId: "job_1" })).toEqual({
      jobId: "job_1",
      status: "drawing",
    });
    progress = { status: "failed", error: "Slide 2 is a list with no points." };
    expect(await run(checkCarousel, { jobId: "job_1" })).toMatchObject({
      status: "failed",
      error: "Slide 2 is a list with no points.",
    });
    progress = { status: "done", itemId: "item_9", shortIds: ["I1", "I2", "F1", "F2"] };
    expect(await run(checkCarousel, { jobId: "job_1" })).toEqual({
      jobId: "job_1",
      status: "done",
      files: ["I1", "I2", "F1", "F2"],
      link: "/library/item_9",
    });
    progress = null;
    await expect(run(checkCarousel, { jobId: "job_x" })).rejects.toThrow(/no such carousel/);
  });

  it("is offered to the agent, checking only looks, and the instructions say when to use it", () => {
    expect(takewonTools).toHaveProperty("make_carousel");
    expect(takewonTools).toHaveProperty("check_carousel");
    expect(TAKEWON_READ_TOOLS).toContain("check_carousel");
    expect(TAKEWON_READ_TOOLS).not.toContain("make_carousel");
    expect(TAKEWON_INSTRUCTIONS).toMatch(/make_carousel/);
  });
});
