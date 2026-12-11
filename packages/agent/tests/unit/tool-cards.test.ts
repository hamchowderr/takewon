import type { ToolDisplayEvent } from "@mastra/core/channels";
import { describe, expect, it } from "vitest";
import { askWords, plainToolCards } from "../../src/mastra/takewon/tool-cards";

const base = {
  toolCallId: "call_1",
  toolName: "change_automation",
  displayName: "change_automation",
  argsSummary: "jh75f3zpzpp16zp1evc04mrtg18kq0jj",
  args: {
    automationId: "jh75f3zpzpp16zp1evc04mrtg18kq0jj",
    operations: [{ op: "add", type: "video-caption", label: "Add captions" }, { op: "tidy" }],
  },
};
const ctx = { mode: "static" as const, platform: "teams" };

/** Every bit of text on a posted card, joined. */
function textOf(event: ToolDisplayEvent): string {
  const result = plainToolCards(event, ctx);
  if (!result || result.kind !== "post") return "";
  return JSON.stringify(result.message);
}

describe("plain tool cards in the chat apps", () => {
  it("asks in plain words, never with the tool id or raw settings", () => {
    const text = textOf({ kind: "approval", ...base });
    expect(text).toContain("Make these changes?");
    expect(text).toContain('Add the step \\"Add captions\\"');
    expect(text).not.toContain("change_automation");
    expect(text).not.toContain("jh75f3");
  });

  it("keeps Mastra's button ids, so approving still works", () => {
    const text = textOf({ kind: "approval", ...base });
    expect(text).toContain("tool_approve:call_1");
    expect(text).toContain("tool_deny:call_1");
  });

  it("says who answered once the card is decided", () => {
    expect(textOf({ kind: "approved", ...base, byUser: "Sam" })).toContain("Approved by Sam");
    expect(textOf({ kind: "denied", ...base })).toContain("Not done");
  });

  it("stays quiet while tools run", () => {
    expect(plainToolCards({ kind: "running", ...base }, ctx)).toBeUndefined();
    expect(
      plainToolCards(
        {
          kind: "result",
          ...base,
          result: {},
          resultText: "",
          durationMs: 1,
          isError: false,
        },
        ctx,
      ),
    ).toBeUndefined();
  });

  it("words every tool that can ask without its id", () => {
    for (const name of [
      "create_automation",
      "set_up_follow_on",
      "set_up_workflow",
      "save_team_step",
      "try_automation",
      "try_team_step",
      "run_on_library_file",
      "switch_automation",
      "switch_workflow",
      "make_folder",
      "move_files",
      "rename_file",
      "firecrawl_search",
      "firecrawl_scrape",
      "browser_goto",
      "browser_click",
      "generateImage",
      "something_new",
    ]) {
      const words = askWords(name, {});
      expect(words.question).toMatch(/\?$/);
      expect(JSON.stringify(words)).not.toContain(name);
    }
    expect(askWords("create_automation", { name: "Podcast clips" }).lines).toEqual([
      'Called "Podcast clips", switched off',
    ]);
    expect(askWords("switch_automation", { on: true }).question).toBe("Switch this automation on?");
  });

  it("words each tool's settings exactly", () => {
    expect(askWords("switch_automation", { on: true })).toEqual({
      question: "Switch this automation on?",
      lines: ["It will then start by itself, with nobody logged in."],
    });
    expect(askWords("switch_workflow", {}).question).toBe("Switch this whole workflow off?");
    expect(askWords("save_team_step", { stepId: "s1", step: { title: "Trim" } })).toEqual({
      question: "Change this step?",
      lines: ['"Trim"', "Each run follows the same settings, with no AI."],
    });
    expect(
      askWords("move_files", {
        keys: ["a/1.mp4", "a/2.mp4", "a/3.mp4", "a/4.mp4", "a/5.mp4", "a/6.mp4"],
        toFolder: " clips / june ",
      }).lines,
    ).toEqual(["1.mp4", "2.mp4", "3.mp4", "4.mp4", "5.mp4", "and 1 more", "Into clips/june"]);
    expect(askWords("rename_file", { key: "a/talk.mp4", name: "Talk" }).lines).toEqual([
      'talk.mp4 becomes "Talk"',
    ]);
    expect(askWords("change_automation", { operations: [{ op: "tidy" }] }).lines).toEqual([
      "Tidy the canvas",
    ]);
    expect(
      askWords("change_automation", {
        operations: [
          { op: "remove", ids: ["a", "b"] },
          { op: "set", settings: { start: 1 } },
          { op: "warp" },
          null,
        ],
      }).lines,
    ).toEqual(["Remove 2 steps", "Change 1 setting of a step", "Make a change", "Make a change"]);
    expect(askWords("browser_click", null)).toEqual({ question: "Use the browser?", lines: [] });
    expect(askWords("toString", {})).toEqual({ question: "Go ahead?", lines: [] });
  });
});
