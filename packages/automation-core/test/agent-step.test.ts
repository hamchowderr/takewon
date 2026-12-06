import { describe, expect, it } from "vitest";

import {
  AGENT_STEP_DEFAULTS,
  agentAnswerReads,
  agentHandsOn,
  agentStepProblem,
  agentStepSettings,
  MAX_AGENT_ROUNDS,
} from "../src/agent-step";
import { getNodeType, savedKind } from "../src/registry";
import { canFailOver } from "../src/logic";

const files = [
  { name: "Clip 1.mp4", url: "https://files.example/1.mp4" },
  { name: "Clip 2.mp4", url: "https://files.example/2.mp4" },
];

describe("Agent step settings", () => {
  it("fills defaults and keeps rounds in range", () => {
    expect(agentStepSettings({})).toEqual(AGENT_STEP_DEFAULTS);
    expect(agentStepSettings({ maxRounds: 99 }).maxRounds).toBe(MAX_AGENT_ROUNDS);
    expect(agentStepSettings({ maxRounds: 0 }).maxRounds).toBe(1);
    expect(agentStepSettings({ answer: "poem" }).answer).toBe("text");
    expect(agentStepSettings({ fallbackModel: "  " }).fallbackModel).toBeNull();
    // Memory is off unless it was turned on with a real yes.
    expect(agentStepSettings({}).memory).toBe(false);
    expect(agentStepSettings({ memory: "true" }).memory).toBe(false);
    expect(agentStepSettings({ memory: true }).memory).toBe(true);
    expect(
      agentStepSettings({ fields: [{ name: "post", description: "The post", type: "x" }] }).fields,
    ).toEqual([{ name: "post", description: "The post", type: "text" }]);
  });

  it("says what is wrong in plain words", () => {
    expect(agentStepProblem(agentStepSettings({}))).toBe("Write the job for the agent in Prompt.");
    const base = { prompt: "Pick the best clip", answer: "fields" };
    expect(agentStepProblem(agentStepSettings(base))).toMatch(/at least one answer field/);
    expect(
      agentStepProblem(
        agentStepSettings({ ...base, fields: [{ name: "Post", description: "x" }] }),
      ),
    ).toMatch(/lowercase/);
    expect(
      agentStepProblem(
        agentStepSettings({
          ...base,
          fields: [
            { name: "post", description: "x" },
            { name: "post", description: "y" },
          ],
        }),
      ),
    ).toMatch(/Two answer fields/);
    expect(
      agentStepProblem(agentStepSettings({ ...base, fields: [{ name: "post", description: "" }] })),
    ).toMatch(/Say what goes/);
    expect(
      agentStepProblem(
        agentStepSettings({ ...base, fields: [{ name: "post", description: "The post" }] }),
      ),
    ).toBeNull();
  });

  it("names what later steps read for each answer", () => {
    expect(
      agentAnswerReads(agentStepSettings({ answer: "yes-no" })).map((one) => one.read),
    ).toEqual(["yes", "why"]);
    expect(
      agentAnswerReads(
        agentStepSettings({
          answer: "fields",
          fields: [{ name: "caption", description: "The caption" }],
        }),
      ),
    ).toEqual([{ read: "caption", description: "The caption" }]);
  });

  it("hands on every file, or only the picked ones", () => {
    const all = agentStepSettings({ answer: "text" });
    expect(agentHandsOn(all, files, { text: "hi" })).toEqual(files.map((one) => one.url));
    const pick = agentStepSettings({ answer: "pick-files" });
    expect(agentHandsOn(pick, files, { picked: ["Clip 2.mp4", "Nope.mp4"] })).toEqual([
      "https://files.example/2.mp4",
    ]);
    expect(agentHandsOn(pick, files, {})).toEqual([]);
  });
});

describe("Agent node type", () => {
  it("is a step that can be added, saved and fail over", () => {
    const nodeType = getNodeType("agent");
    expect(nodeType?.role).toBe("action");
    expect(nodeType?.settings.required).toEqual(["prompt"]);
    expect(savedKind("agent")).toEqual({ kind: "agent" });
    expect(canFailOver("agent")).toBe(true);
  });
});

describe("once per file or once for all", () => {
  it("works through files one at a time by default, and reads the setting", () => {
    expect(agentStepSettings({}).files).toBe("each");
    expect(agentStepSettings({ files: "all" }).files).toBe("all");
    expect(agentStepSettings({ files: "sometimes" }).files).toBe("each");
  });
});
