import { describe, expect, test } from "vitest";
import type { ActionCtx } from "../_generated/server";
import { ToolSaid } from "./mcpServer";
import { type McpTool, toolCall, toolIn } from "./mcpToolCall";

const CONTEXT = { forms: false, tasks: false, apps: false, answers: {} };
const CALLER = { organizationId: "org", userId: "user" };

describe("finding a tool by name", () => {
  const tools: Record<string, McpTool> = { list_runs: async () => "runs" };

  test("finds the tools in the table", () => {
    expect(toolIn(tools, "list_runs")).toBe(tools.list_runs);
  });

  test("never takes an object's built-in names for tools", () => {
    for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(toolIn(tools, name)).toBeUndefined();
    }
  });
});

describe("a tool call", () => {
  const call = (args: Record<string, unknown>) => toolCall({} as ActionCtx, CALLER, args, CONTEXT);

  test("gives the ids it was handed", () => {
    const given = call({ automation_id: " a1 ", project_id: "p1" });
    expect(given.automation()).toBe("a1");
    expect(given.project()).toBe("p1");
    expect(given.organizationId).toBe("org");
  });

  test("says which tool gives an id that is missing", () => {
    expect(() => call({}).automation()).toThrow(
      new ToolSaid("automation_id is needed. list_automations gives the ids."),
    );
    expect(() => call({}).project()).toThrow("project_id is needed. list_projects gives the ids.");
  });
});
