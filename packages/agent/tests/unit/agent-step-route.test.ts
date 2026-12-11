import { describe, expect, it } from "vitest";
import { env } from "../../src/lib/env";
import { pausedOf, stepModel } from "../../src/mastra/takewon/agent-step-route";

describe("an Agent step's reply", () => {
  it("says what a paused run waits for, with no input as an empty one", () => {
    expect(pausedOf("run-1", { toolCallId: "t1", suspendPayload: { tool: "trim" } })).toEqual({
      runId: "run-1",
      toolCallId: "t1",
      tool: "trim",
      input: {},
    });
  });

  it("is nothing when the pause does not say its run, call or tool", () => {
    expect(pausedOf(undefined, { toolCallId: "t1", suspendPayload: { tool: "trim" } })).toBeNull();
    expect(pausedOf("run-1", { suspendPayload: { tool: "trim" } })).toBeNull();
    expect(pausedOf("run-1", { toolCallId: "t1" })).toBeNull();
    expect(pausedOf("run-1", undefined)).toBeNull();
  });

  it("uses the agent server's model when the step asks for one that is not allowed", () => {
    expect(stepModel("not/a-model")).toBe(env.CHAT_MODEL);
    expect(stepModel(undefined)).toBe(env.CHAT_MODEL);
  });
});
