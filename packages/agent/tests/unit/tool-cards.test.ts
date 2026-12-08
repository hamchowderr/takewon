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
});
