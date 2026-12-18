import { type AutomationNode, nodeTypeOf } from "@takewon/automation-core";
import type { Doc } from "../../_generated/dataModel";

/** The name of the step a test run tried. */
export function testName(run: Doc<"runs">): string {
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === run.test);
  return node ? (node.label ?? nodeTypeOf(node)?.title ?? "a step") : "a step";
}

export function summary(run: Doc<"runs">) {
  return {
    _id: run._id,
    automationId: run.automationId,
    automationName: run.automationName,
    status: run.status,
    triggerKind: run.triggerKind,
    error: run.error,
    startedAt: run._creationTime,
    finishedAt: run.finishedAt,
    // How many times steps in the run tried again after failing.
    retries: run.retries ?? 0,
    // How many times someone picked it up where it stopped after it failed.
    pickedUp: run.pickedUp ?? 0,
    // It failed, but a branch of it finished and its files were kept.
    partly: run.status === "failed" && run.partly === true,
    // For a test of one step: that step's name, as it was when tested.
    testOf: run.test ? testName(run) : null,
  };
}

/** Enough of another run to link to it. */
export function linkTo(run: Doc<"runs">) {
  return {
    runId: run._id,
    automationId: run.automationId,
    automationName: run.automationName,
    status: run.status,
    // How it came from the run it links from: a step that ran it, or following it.
    how: run.triggerKind === "finished" ? ("followed" as const) : ("step" as const),
  };
}
