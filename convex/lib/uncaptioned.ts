// Thumbnails are picked from a video's frames, so a captioned video gives frames with
// captions burned in. A thumbnail step handed a video a caption step made, in its own run
// or a run before it, works from the video that step was given instead: the same frames
// at the same times, without the words.
import { type AutomationNode, isCaptionStep } from "@takewon/automation-core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** Steps that pick frames from a video. */
const FRAME_PICKING_STEPS = new Set(["image-thumbnail"]);

/** How far back through the runs that started this one to look. */
const RUNS_BACK = 4;

/** The caption steps of a run that finished, with their run. */
function captionStepsOf(run: Doc<"runs">, steps: Iterable<Doc<"runSteps">>) {
  const captioning = new Set(
    (run.nodes as AutomationNode[])
      .filter((node) => node.stepId && isCaptionStep(node.stepId))
      .map((node) => node.id),
  );
  return [...steps].filter((step) => step.status === "done" && captioning.has(step.nodeId));
}

/** The video a caption job was given for the captioned video `url`, or null. */
async function sourceOf(
  ctx: QueryCtx,
  steps: Doc<"runSteps">[],
  url: string,
): Promise<string | null> {
  for (const step of steps) {
    if (!step.outputs.includes(url)) continue;
    for (const jobId of step.jobIds) {
      const job = await ctx.db.get(jobId);
      if (!job?.outputs.includes(url)) continue;
      const given = (job.input as { video_url?: unknown } | null)?.video_url;
      if (typeof given === "string" && given !== url) return given;
    }
  }
  return null;
}

/**
 * The requests of a frame-picking step with each captioned video swapped for the video its
 * caption step was given. A video no caption step made, or another kind of step, is left
 * as it is.
 */
export async function withUncaptionedVideos(
  ctx: QueryCtx,
  stepId: string,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
  primary: string,
  planned: Record<string, unknown>[],
): Promise<Record<string, unknown>[]> {
  if (!FRAME_PICKING_STEPS.has(stepId)) return planned;
  const captioned = await captionStepsBack(ctx, run, byNode);
  if (captioned.every((steps) => steps.length === 0)) return planned;
  const out: Record<string, unknown>[] = [];
  for (const request of planned) {
    const url = request[primary];
    const clean = typeof url === "string" ? await firstSource(ctx, captioned, url) : null;
    out.push(clean ? { ...request, [primary]: clean } : request);
  }
  return out;
}

/** The done caption steps of this run and of up to RUNS_BACK runs that started it. */
async function captionStepsBack(
  ctx: QueryCtx,
  run: Doc<"runs">,
  byNode: Map<string, Doc<"runSteps">>,
): Promise<Doc<"runSteps">[][]> {
  const found = [captionStepsOf(run, byNode.values())];
  let parentId: Id<"runs"> | undefined = run.parentRunId;
  for (let back = 0; parentId && back < RUNS_BACK; back++) {
    const parent: Doc<"runs"> | null = await ctx.db.get(parentId);
    if (!parent) break;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", parent._id))
      .take(200);
    found.push(captionStepsOf(parent, steps));
    parentId = parent.parentRunId;
  }
  return found;
}

/** The uncaptioned video behind `url` in the nearest run that captioned it, or null. */
async function firstSource(
  ctx: QueryCtx,
  captioned: Doc<"runSteps">[][],
  url: string,
): Promise<string | null> {
  for (const steps of captioned) {
    const clean = await sourceOf(ctx, steps, url);
    if (clean) return clean;
  }
  return null;
}
