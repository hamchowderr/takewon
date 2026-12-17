// What a new run looks like before it is stored: which steps it runs, and its fields.
import {
  type AutomationEdge,
  type AutomationNode,
  branchOf,
  FIRST_TRIGGER,
  graphProblem,
  withDownloadLinks,
} from "@takewon/automation-core";
import type { Doc, Id } from "../_generated/dataModel";
import type { UsedEditStyle } from "./editStyles";

export type TriggerKind = Doc<"runs">["triggerKind"];

/** How a run is started besides its trigger: see startRunWith. */
export type RunOptions = {
  test?: string;
  /**
   * Which trigger started it, when the automation has more than one: the run only does
   * the steps that trigger starts. The first trigger when left out.
   */
  triggerId?: string;
  /** The run that started this one, and the step that waits for it when one does. */
  parent?: { runId: Id<"runs">; runStepId?: Id<"runSteps">; chain: Id<"automations">[] };
  /** The project it works for: its finished files fill the project's empty slots. */
  project?: {
    projectId: Id<"projects">;
    deliverableId?: Id<"deliverables">;
    clientId?: Id<"clients">;
  };
  /** Where the run's end is reported, for a webhook call that asked. */
  callbackUrl?: string;
  /**
   * For a test from a past run: that run, and its finished steps before the tested one.
   * They go into the test as they were, so the tested step reads their files and answers.
   */
  from?: { runId: Id<"runs">; steps: Doc<"runSteps">[] };
};

/** What startRunWith was asked to start. */
export type RunRequest = {
  automation: Doc<"automations">;
  triggerKind: TriggerKind;
  trigger: Record<string, unknown>;
  startedBy: string | null;
  options: RunOptions;
};

/** What a run is worked out to be before it is stored. */
export type RunPlan = {
  triggerId: string;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  workflowId?: Id<"workflows">;
  clientId?: Id<"clients">;
  uploadId: Id<"uploads"> | null;
  brandUserId: string | null;
  editStyles: UsedEditStyle[];
};

type Refused = { ok: false; message: string };

/**
 * The steps a run does. A test runs exactly the step it was given; any other run only
 * its trigger's branch. A reason instead when the automation cannot run.
 */
export function branchToRun(
  automation: Doc<"automations">,
  options: Pick<RunOptions, "test" | "triggerId">,
): Refused | { ok: true; triggerId: string; nodes: AutomationNode[]; edges: AutomationEdge[] } {
  const problem = graphProblem(automation.nodes, automation.edges);
  if (problem) return { ok: false, message: problem };
  const triggerId = options.triggerId ?? FIRST_TRIGGER;
  const { nodes, edges } = options.test
    ? { nodes: automation.nodes, edges: automation.edges }
    : branchOf(automation, triggerId);
  if (nodes.length === 0) {
    return { ok: false, message: "That trigger is not connected to any steps yet." };
  }
  return { ok: true, triggerId, nodes, edges };
}

/** The fields that come from the plan, each only when it is set. */
export function planFields(plan: RunPlan) {
  return {
    ...(plan.triggerId !== FIRST_TRIGGER ? { triggerId: plan.triggerId } : {}),
    ...(plan.clientId ? { clientId: plan.clientId } : {}),
    ...(plan.brandUserId ? { brandUserId: plan.brandUserId } : {}),
    ...(plan.workflowId ? { workflowId: plan.workflowId } : {}),
    ...(plan.uploadId ? { uploadId: plan.uploadId } : {}),
    ...(plan.editStyles.length > 0 ? { editStyles: plan.editStyles } : {}),
  };
}

/** The fields that come from how the run was started: a test, a project, a parent run. */
export function optionFields(options: RunOptions, automationId: Id<"automations">) {
  const { project, parent } = options;
  return {
    ...(options.test ? { test: options.test } : {}),
    ...(options.from ? { testFrom: options.from.runId } : {}),
    ...(options.callbackUrl ? { callbackUrl: options.callbackUrl } : {}),
    ...(project ? { projectId: project.projectId } : {}),
    ...(project?.deliverableId ? { deliverableId: project.deliverableId } : {}),
    ...(parent ? { parentRunId: parent.runId, chain: [...parent.chain, automationId] } : {}),
    ...(parent?.runStepId ? { parentRunStepId: parent.runStepId } : {}),
  };
}

/** The new run as it is stored. */
export function runRecord(request: RunRequest, plan: RunPlan) {
  const { automation } = request;
  return {
    organizationId: automation.organizationId,
    automationId: automation._id,
    automationName: automation.name,
    status: "running" as const,
    triggerKind: request.triggerKind,
    // A Drive or Dropbox share link the trigger handed over becomes its download link,
    // so every step, and the run page, works with the file itself.
    trigger: withDownloadLinks(request.trigger),
    nodes: plan.nodes,
    edges: plan.edges,
    error: null,
    startedBy: request.startedBy,
    finishedAt: null,
    ...planFields(plan),
    ...optionFields(request.options, automation._id),
  };
}

/** A step of a new run that has not started. */
export function pendingStep(runId: Id<"runs">, organizationId: string, nodeId: string) {
  return {
    runId,
    organizationId,
    nodeId,
    status: "pending" as const,
    jobIds: [],
    outputs: [],
    error: null,
    startedAt: null,
    finishedAt: null,
  };
}
