// The files each step of a run works on and hands on, read from the run's steps.
import {
  type AutomationEdge,
  type AutomationNode,
  branchesToward,
  chooseFiles,
  type FileKind,
  joinOf,
  stepsBefore,
  upstreamOf,
} from "@takewon/automation-core";
import type { Doc } from "../_generated/dataModel";

/** The files a run started with. */
export function startingFiles(trigger: unknown): string[] {
  const { files, file_url: fileUrl } = (trigger ?? {}) as { files?: unknown; file_url?: unknown };
  if (Array.isArray(files)) {
    const urls = files.filter((url): url is string => typeof url === "string" && url !== "");
    if (urls.length > 0) return urls;
  }
  return typeof fileUrl === "string" && fileUrl !== "" ? [fileUrl] : [];
}

/** What a follower's run was handed besides its own files: see `earlierFilesOf` in chain.ts. */
export function earlierFiles(trigger: unknown): string[][] {
  const { earlier } = (trigger ?? {}) as { earlier?: unknown };
  if (!Array.isArray(earlier)) return [];
  return earlier
    .filter((level): level is unknown[] => Array.isArray(level))
    .map((level) => level.filter((url): url is string => typeof url === "string" && url !== ""))
    .filter((level) => level.length > 0);
}

/**
 * The files a finished step hands to `node`. A step with one way out hands on all of its
 * files; an If hands on only those that left by the way that leads to `node`.
 */
export function outputsToward(
  source: Doc<"runSteps"> | undefined,
  node: AutomationNode,
  run: Doc<"runs">,
): string[] {
  if (!source) return [];
  if (!source.branches) return source.outputs;
  const { branches } = source;
  return branchesToward(source.nodeId, node.id, run.edges as AutomationEdge[]).flatMap(
    (way) => branches[way] ?? [],
  );
}

/**
 * The steps straight before a node whose files it takes, in the order they are connected.
 * One taking whichever line finishes first takes only the line that finished first, and
 * one pairing files takes its main files from the first line (the others are its partners).
 */
function meetingSources(
  node: AutomationNode,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
): string[] {
  const sources = upstreamOf(node.id, run.edges as AutomationEdge[]);
  if (sources.length < 2) return sources;
  const mode = joinOf(node);
  if (mode === "first") {
    const finished = sources
      .map((id) => byNode.get(id))
      .filter(
        (step): step is Doc<"runSteps"> =>
          step !== undefined &&
          (step.status === "done" || step.status === "failed") &&
          outputsToward(step, node, run).length > 0,
      )
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    return finished.length > 0 ? [finished[0].nodeId] : sources;
  }
  if (mode === "source" || mode === "position") return sources.slice(0, 1);
  return sources;
}

/** The files handed on by the steps straight before a node, or the trigger's file. */
export function incomingFiles(
  node: AutomationNode,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
): string[] {
  const sources = meetingSources(node, run, byNode);
  if (sources.length === 0) return startingFiles(run.trigger);
  return sources.flatMap((source) => outputsToward(byNode.get(source), node, run));
}

/**
 * The files a step works on: the nearest ones of the kind it wants. Usually those from
 * the step straight before; when that step made none of that kind (a transcript, a
 * thumbnail), the ones from further back, and last the file that started the run.
 */
export function filesFor(
  kind: FileKind,
  node: AutomationNode,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
): string[] {
  const levels = stepsBefore(node.id, run.edges as AutomationEdge[]).map((ids, index) =>
    (index === 0 ? meetingSources(node, run, byNode) : ids).flatMap((id) =>
      outputsToward(byNode.get(id), node, run),
    ),
  );
  // A run another one started also has that run's earlier files, nearest first, for a
  // step that wants a kind of file the other run did not finish with.
  return chooseFiles(kind, [...levels, startingFiles(run.trigger), ...earlierFiles(run.trigger)]);
}
