import { screen, within } from "@testing-library/react";

import type { RunDetails } from "./run-steps";

/** A run and its steps, shared by the run steps' tests. */
export const AT = 1_700_000_000_000;
export const CLIP = "https://files.example/out/video-caption-29.mp4";

export function step(over: Partial<RunDetails["steps"][number]> & { nodeId: string }) {
  return {
    _id: `s_${over.nodeId}`,
    status: "done",
    outputs: [],
    error: undefined,
    startedAt: AT,
    finishedAt: AT + 63_000,
    jobs: [],
    stage: undefined,
    plan: undefined,
    branches: undefined,
    resumeAt: undefined,
    retries: 0,
    retryAt: null,
    retryError: null,
    facts: [],
    ...over,
  } as RunDetails["steps"][number];
}

export function run(over: Partial<RunDetails> = {}): RunDetails {
  return {
    _id: "run_1",
    automationId: "a_1",
    automationName: "Sort uploads by length",
    status: "done",
    triggerKind: "upload",
    error: undefined,
    startedAt: AT,
    finishedAt: AT + 70_000,
    retries: 0,
    hasCuts: false,
    trigger: {},
    startedWith: "long-interview.mp4",
    retryLimit: 2,
    startedByRun: null,
    startedRuns: [],
    nodes: [
      // Listed out of order on purpose: the rows follow the canvas, left to right.
      {
        id: "caption",
        kind: "step",
        stepId: "video-caption",
        input: {},
        position: { x: 400, y: 120 },
      },
      { id: "if", kind: "if", input: {}, position: { x: 200, y: 0 } },
      {
        id: "clips",
        kind: "clips",
        input: { platform: "Instagram Reels" },
        position: { x: 400, y: 0 },
      },
    ],
    edges: [],
    steps: [
      step({ nodeId: "if", branches: { yes: [], no: [CLIP] } }),
      step({ nodeId: "clips", status: "skipped", startedAt: undefined, finishedAt: undefined }),
      step({
        nodeId: "caption",
        outputs: [CLIP],
        facts: [{ label: "Duration", value: "8" }],
      }),
    ],
    ...over,
  } as unknown as RunDetails;
}

export function rows() {
  return within(screen.getByRole("region", { name: "What happened" })).getAllByRole("listitem");
}
