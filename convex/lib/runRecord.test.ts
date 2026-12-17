import { FIRST_TRIGGER } from "@takewon/automation-core";
import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { branchToRun, optionFields, pendingStep, planFields, type RunPlan } from "./runRecord";

// The pure parts of starting a run: which steps it runs, and the fields it is stored with.

const automationId = "automation-1" as Id<"automations">;
const runId = "run-1" as Id<"runs">;

function automation(nodes: Doc<"automations">["nodes"]): Doc<"automations"> {
  return {
    _id: automationId,
    nodes,
    edges: [],
    trigger: { kind: "manual" },
  } as unknown as Doc<"automations">;
}

const waitStep = {
  id: "wait-1",
  kind: "wait" as const,
  input: { seconds: 1 },
  position: { x: 0, y: 0 },
};

function plan(over: Partial<RunPlan> = {}): RunPlan {
  return {
    triggerId: FIRST_TRIGGER,
    nodes: [],
    edges: [],
    uploadId: null,
    brandUserId: null,
    editStyles: [],
    ...over,
  };
}

describe("branchToRun", () => {
  test("refuses an automation with no steps", () => {
    const branch = branchToRun(automation([]), {});
    expect(branch.ok).toBe(false);
  });

  test("a test runs every step, under the first trigger when none is named", () => {
    const branch = branchToRun(automation([waitStep]), { test: "wait-1" });
    expect(branch).toEqual({ ok: true, triggerId: FIRST_TRIGGER, nodes: [waitStep], edges: [] });
  });

  test("keeps the trigger it was given", () => {
    const branch = branchToRun(automation([waitStep]), { test: "wait-1", triggerId: "t-2" });
    expect(branch.ok && branch.triggerId).toBe("t-2");
  });
});

describe("planFields", () => {
  test("leaves out everything unset, and the first trigger", () => {
    expect(planFields(plan())).toEqual({});
  });

  test("keeps what is set", () => {
    const fields = planFields(
      plan({
        triggerId: "t-2",
        clientId: "client-1" as Id<"clients">,
        brandUserId: "user-1",
        workflowId: "workflow-1" as Id<"workflows">,
        uploadId: "upload-1" as Id<"uploads">,
        editStyles: [{ id: "style-1" } as RunPlan["editStyles"][number]],
      }),
    );
    expect(fields).toEqual({
      triggerId: "t-2",
      clientId: "client-1",
      brandUserId: "user-1",
      workflowId: "workflow-1",
      uploadId: "upload-1",
      editStyles: [{ id: "style-1" }],
    });
  });
});

describe("optionFields", () => {
  test("an ordinary run adds nothing", () => {
    expect(optionFields({}, automationId)).toEqual({});
  });

  test("a run started by another carries the chain on with this automation", () => {
    const parentRun = "run-0" as Id<"runs">;
    const step = "step-0" as Id<"runSteps">;
    const before = "automation-0" as Id<"automations">;
    const fields = optionFields(
      { parent: { runId: parentRun, runStepId: step, chain: [before] } },
      automationId,
    );
    expect(fields).toEqual({
      parentRunId: parentRun,
      parentRunStepId: step,
      chain: [before, automationId],
    });
  });

  test("a test from a past run, for a project, reporting back", () => {
    const fields = optionFields(
      {
        test: "wait-1",
        from: { runId: "run-0" as Id<"runs">, steps: [] },
        callbackUrl: "https://example.test/done",
        project: {
          projectId: "project-1" as Id<"projects">,
          deliverableId: "deliverable-1" as Id<"deliverables">,
        },
      },
      automationId,
    );
    expect(fields).toEqual({
      test: "wait-1",
      testFrom: "run-0",
      callbackUrl: "https://example.test/done",
      projectId: "project-1",
      deliverableId: "deliverable-1",
    });
  });

  test("a project without a deliverable stores only the project", () => {
    const fields = optionFields({ project: { projectId: "p" as Id<"projects"> } }, automationId);
    expect(fields).toEqual({ projectId: "p" });
  });
});

test("a new step waits with nothing done", () => {
  expect(pendingStep(runId, "team-1", "wait-1")).toEqual({
    runId,
    organizationId: "team-1",
    nodeId: "wait-1",
    status: "pending",
    jobIds: [],
    outputs: [],
    error: null,
    startedAt: null,
    finishedAt: null,
  });
});
