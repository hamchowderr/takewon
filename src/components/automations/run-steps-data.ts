import type { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  type AutomationEdge,
  type AutomationNode,
  dollarsText,
  FAILURE_WAY,
} from "@takewon/automation-core";
import type { FunctionReturnType } from "convex/server";

import { nodeTitle } from "@/lib/automations";

import { type ToolDecision } from "./agent-tool-ask";
import { TRIGGER_ID } from "./node-look";

export type RunDetails = NonNullable<FunctionReturnType<typeof api.automations.runs.get>>;
export type RunStep = RunDetails["steps"][number];

/**
 * What went along each line of a run, by "source>target": the files a finished step handed
 * on that way (for an If, only those that left by that way out), and the starting file
 * for lines from the trigger. Lines whose step has not finished are left out.
 */
export function passedAlong(run: {
  trigger: unknown;
  edges: { source: string; target: string; branch?: string }[];
  nodes: { id: string }[];
  steps: {
    nodeId: string;
    status: string;
    outputs: string[];
    branches?: Record<string, string[]>;
  }[];
}): Map<string, string[]> {
  const byNode = new Map(run.steps.map((step) => [step.nodeId, step]));
  const passed = new Map<string, string[]>();
  for (const edge of run.edges) {
    const from = byNode.get(edge.source);
    // A step that failed hands the files it was given to its way for when it fails.
    if (from?.status === "failed" && edge.branch === FAILURE_WAY) {
      passed.set(`${edge.source}>${edge.target}`, from.outputs);
      continue;
    }
    if (from?.status !== "done" || edge.branch === FAILURE_WAY) continue;
    const files = from.branches
      ? edge.branch
        ? (from.branches[edge.branch] ?? [])
        : Object.values(from.branches).flat()
      : from.outputs;
    passed.set(`${edge.source}>${edge.target}`, files);
  }
  // A run started with several files (a webhook's `files`) hands on all of them.
  const { file_url: fileUrl, files } = (run.trigger ?? {}) as {
    file_url?: unknown;
    files?: unknown;
  };
  const listed = Array.isArray(files)
    ? files.filter((url): url is string => typeof url === "string" && url !== "")
    : [];
  const starting =
    listed.length > 0 ? listed : typeof fileUrl === "string" && fileUrl ? [fileUrl] : [];
  const fed = new Set(run.edges.map((edge) => edge.target));
  for (const node of run.nodes) {
    if (fed.has(node.id)) continue;
    passed.set(`${TRIGGER_ID}>${node.id}`, starting);
  }
  return passed;
}

/** The files that reached a step, from every line into it. */
export function receivedBy(nodeId: string, passed: Map<string, string[]>): string[] {
  return [...passed].flatMap(([key, files]) => (key.endsWith(`>${nodeId}`) ? files : []));
}

/** "a.mp4, b.mp4 and 3 more". */
export function fileList(files: string[], nameOf: (url: string) => string): string {
  const names = files.slice(0, 2).map(nameOf);
  return files.length > 2
    ? `${names.join(", ")} and ${files.length - 2} more`
    : names.join(" and ");
}

/** Puts steps in the order the canvas reads, left to right and then top to bottom. */
export function inCanvasOrder(nodes: AutomationNode[]): AutomationNode[] {
  return [...nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);
}

/** "3 done, 1 skipped": the run at a glance. */
export function tally(steps: RunStep[]): string {
  const words: [string, string][] = [
    ["done", "done"],
    ["running", "running"],
    ["waiting_approval", "waiting for approval"],
    ["failed", "failed"],
    ["skipped", "skipped"],
    ["pending", "not reached"],
  ];
  return words
    .map(([status, word]) => [steps.filter((step) => step.status === status).length, word] as const)
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}`)
    .join(", ");
}

export type OnDecide = (
  runStepId: Id<"runSteps">,
  approved: boolean,
  decision?: ToolDecision,
) => void;

/**
 * The steps a step joining others is still waiting for, by title: only while it waits and
 * some, not all, of the steps into it have finished.
 */
export function waitingForOf(
  node: { id: string },
  step: { status: string },
  run: Pick<RunDetails, "edges" | "nodes">,
  byNode: Map<string, { status: string }>,
): string[] {
  if (step.status !== "pending") return [];
  const sources = (run.edges as AutomationEdge[])
    .filter((edge) => edge.target === node.id)
    .map((edge) => edge.source);
  const unfinished = sources.filter((source) =>
    ["pending", "running", "waiting_approval"].includes(byNode.get(source)?.status ?? ""),
  );
  if (sources.length < 2 || unfinished.length === sources.length) return [];
  return unfinished.flatMap((source) => {
    const other = run.nodes.find((candidate) => candidate.id === source);
    return other ? [nodeTitle(other as AutomationNode)] : [];
  });
}

/**
 * What the run spent asking the AI, beside its limit when the team set one: "AI $0.12 of
 * $1.00". Nothing for a run that asked nothing and has no limit.
 */
export function aiLine(run: { aiSpent?: number; aiLimit?: number | null }): string | null {
  const spent = run.aiSpent ?? 0;
  const limit = run.aiLimit ?? null;
  if (spent === 0 && limit === null) return null;
  return limit === null
    ? `AI ${dollarsText(spent)}`
    : `AI ${dollarsText(spent)} of ${dollarsText(limit)}`;
}
