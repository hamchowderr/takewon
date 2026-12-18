import { expect, test } from "vitest";
import type { Doc } from "../_generated/dataModel";
import { startsWith } from "./mcpViews";

// How the MCP tools and chat apps say what starts an automation.

test("an automation's starts, in words, joined with or", () => {
  const automation = {
    trigger: { kind: "upload" },
    moreTriggers: [{ trigger: { kind: "schedule" } }, { trigger: { kind: "someday" } }],
  } as unknown as Doc<"automations">;
  expect(startsWith(automation)).toBe("A new upload, or A schedule, or someday");
  expect(startsWith({ trigger: { kind: "manual" } } as unknown as Doc<"automations">)).toBe(
    "Run by hand",
  );
});
