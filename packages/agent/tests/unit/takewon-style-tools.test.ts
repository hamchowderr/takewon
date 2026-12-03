import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DashClient, useDashClientForTests } from "../../src/mastra/takewon/convex";
import { forgetSessions, rememberSession } from "../../src/mastra/takewon/session-store";
import { readFileSync } from "node:fs";
import {
  BLOCK_GUIDE,
  checkStylePreview,
  draftEditStyle,
  draftStyle,
  getStyle,
  previewStyle,
  searchStyles,
} from "../../src/mastra/takewon/styles";
import {
  TAKEWON_INSTRUCTIONS,
  TAKEWON_READ_TOOLS,
  takewonTools,
} from "../../src/mastra/takewon/tools";

/**
 * The agent's Style Library tools: find effects for a video, read one in full, and draw one
 * on the team's own video. Convex is stood in for by a client that writes down what it was
 * asked.
 */
const USER = "u-styles";
type Call = { name: string; args: Record<string, unknown> };
let calls: Call[] = [];
let latest: unknown = null;

const LOWER_THIRD = {
  id: "builtin:piece/lower_third",
  name: "Lower Third",
  kind: "Motion graphic",
  summary: "A name and a role.",
  when_to_use: "When someone speaks for the first time.",
  owner: "Takewon",
  draft: false,
  can_preview: true,
};

const client = {
  query: async (ref: never, args: Record<string, unknown>) => {
    const name = getFunctionName(ref);
    calls.push({ name, args });
    if (name === "styleLibrary:search") return { total: 1, entries: [LOWER_THIRD] };
    if (name === "styleLibrary:detail")
      return args.id === LOWER_THIRD.id
        ? { ...LOWER_THIRD, when_not_to: "", tags: ["name"] }
        : null;
    if (name === "stylePreviews:latest") return latest;
    throw new Error(`No answer for ${name}`);
  },
  mutation: async (ref: never, args: Record<string, unknown>) => {
    const name = getFunctionName(ref);
    calls.push({ name, args });
    if (name === "styleLibrary:draft") return { id: "saved:d1", name: args.name };
    if (name === "styleLibrary:draftEditStyle") return { id: "saved:e1", name: args.name };
    if (name === "stylePreviews:make") {
      if (args.id === "builtin:piece/wall")
        throw new Error("This effect shows pictures, so its preview needs pictures of yours.");
      return "preview_1";
    }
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
  latest = null;
  useDashClientForTests(() => client as unknown as DashClient);
  onTeam("team_1");
});
afterEach(() => {
  useDashClientForTests();
  forgetSessions();
});

describe("search_styles and get_style", () => {
  it("search the team's library by words and kind, each with a link to its page", async () => {
    const found = await run(searchStyles, { query: "lower third", kind: "piece" });
    expect(calls).toEqual([
      {
        name: "styleLibrary:search",
        args: { organizationId: "team_1", query: "lower third", kind: "piece" },
      },
    ]);
    expect(found).toEqual({
      total: 1,
      entries: [{ ...LOWER_THIRD, link: "/effects/view?id=builtin%3Apiece%2Flower_third" }],
    });
  });

  it("read one in full, and say when the team has no such entry", async () => {
    expect(await run(getStyle, { id: LOWER_THIRD.id })).toMatchObject({
      name: "Lower Third",
      tags: ["name"],
      link: "/effects/view?id=builtin%3Apiece%2Flower_third",
    });
    await expect(run(getStyle, { id: "saved:nope" })).rejects.toThrow(/no saved:nope/);
    onTeam(null);
    await expect(run(searchStyles, {})).rejects.toThrow(/No team is open/);
  });
});

describe("preview_style and check_style_preview", () => {
  it("start a preview, then tell how it is going", async () => {
    expect(await run(previewStyle, { id: LOWER_THIRD.id })).toMatchObject({
      status: "working",
    });
    expect(calls.at(-1)).toEqual({
      name: "stylePreviews:make",
      args: { organizationId: "team_1", id: LOWER_THIRD.id },
    });
    expect(await run(checkStylePreview, { id: LOWER_THIRD.id })).toMatchObject({
      status: "none",
    });
    latest = { status: "working", videoUrl: null, error: null, sourceName: "Talk.mp4" };
    expect(await run(checkStylePreview, { id: LOWER_THIRD.id })).toMatchObject({
      status: "working",
      on: "Talk.mp4",
    });
    latest = {
      status: "ready",
      videoUrl: "https://files/p.mp4",
      error: null,
      sourceName: "Talk.mp4",
    };
    expect(await run(checkStylePreview, { id: LOWER_THIRD.id })).toMatchObject({
      status: "ready",
      video: "https://files/p.mp4",
    });
  });

  it("pass on why an effect can't be previewed", async () => {
    await expect(run(previewStyle, { id: "builtin:piece/wall" })).rejects.toThrow(
      /needs pictures of yours/,
    );
  });

  it("are offered to the agent; only the preview needs a yes", () => {
    for (const name of ["search_styles", "get_style", "preview_style", "check_style_preview"])
      expect(takewonTools).toHaveProperty(name);
    expect(TAKEWON_READ_TOOLS).toEqual(
      expect.arrayContaining(["search_styles", "get_style", "check_style_preview"]),
    );
    expect(TAKEWON_READ_TOOLS).not.toContain("preview_style");
    expect(TAKEWON_INSTRUCTIONS).toMatch(/search_styles/);
  });
});

describe("draft_style", () => {
  it("saves a new motion graphic as a draft and links its page", async () => {
    const html = "<style>.t{}</style><div class='t'>{{title}}</div>";
    const saved = await run(draftStyle, {
      name: "Price Tag",
      summary: "A price on a tag.",
      when_to_use: "When a price is said.",
      place: "bottom",
      html,
      fields: [{ name: "title", kind: "text" }],
    });
    expect(calls.at(-1)).toEqual({
      name: "styleLibrary:draft",
      args: {
        organizationId: "team_1",
        kind: "piece",
        name: "Price Tag",
        summary: "A price on a tag.",
        whenToUse: "When a price is said.",
        place: "bottom",
        block: { html, fields: [{ name: "title", kind: "text" }] },
      },
    });
    expect(saved).toEqual({
      id: "saved:d1",
      name: "Price Tag",
      status: "draft",
      link: "/effects/view?id=saved%3Ad1",
    });
  });

  it("asks first, and tells the agent how to write a block as the library does", () => {
    expect(takewonTools).toHaveProperty("draft_style");
    expect(TAKEWON_READ_TOOLS).not.toContain("draft_style");
    const library = readFileSync(
      new URL("../../../style-library/src/draft.ts", import.meta.url),
      "utf8",
    );
    expect(library.replace(/\s+/g, " ")).toContain(JSON.stringify(BLOCK_GUIDE).slice(1, -1));
  });
});

describe("draft_edit_style", () => {
  it("saves an edit style the person described as a draft, in the library's words", async () => {
    const saved = await run(draftEditStyle, {
      name: "Quiet Morning",
      summary: "Gentle cuts, karaoke captions and a warm grade.",
      when_to_use: "Slow sit-down videos.",
      pace: "gentle",
      captions: "Karaoke",
      graphics: "builtin:motion_preset/calm-creator",
      punch_ins: true,
      broll_look: "window",
      broll: "light",
      grade: { warmth: 0.3 },
      music: true,
    });
    expect(calls.at(-1)).toEqual({
      name: "styleLibrary:draftEditStyle",
      args: {
        organizationId: "team_1",
        name: "Quiet Morning",
        summary: "Gentle cuts, karaoke captions and a warm grade.",
        whenToUse: "Slow sit-down videos.",
        pace: "gentle",
        captions: "Karaoke",
        graphics: "builtin:motion_preset/calm-creator",
        punchIns: true,
        brollLook: "window",
        broll: "light",
        grade: { warmth: 0.3 },
        music: true,
      },
    });
    expect(saved).toEqual({
      id: "saved:e1",
      name: "Quiet Morning",
      status: "draft",
      link: "/effects/view?id=saved%3Ae1",
    });
  });

  it("asks first, and offers the same choices the library checks", () => {
    expect(takewonTools).toHaveProperty("draft_edit_style");
    expect(TAKEWON_READ_TOOLS).not.toContain("draft_edit_style");
    expect(TAKEWON_INSTRUCTIONS).toMatch(/draft_edit_style/);
    const library = readFileSync(
      new URL("../../../style-library/src/edit-style-draft.ts", import.meta.url),
      "utf8",
    );
    for (const words of [
      '["gentle", "normal", "tight", "tightest"]',
      '["none", "light", "medium", "busy"]',
      '["off", "light", "heavy"]',
      '["vertical", "wide", "square"]',
    ]) {
      expect(library).toContain(words);
    }
  });
});
