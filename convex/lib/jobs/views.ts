import { getStep } from "@takewon/step-catalog";
import type { Doc } from "../../_generated/dataModel";
import { type QueryCtx } from "../../_generated/server";
import { handOutputNames, outputNamesOf } from "../outputs";
import { waitReason } from "../queue";

import { COULD_NOT_BRING_IN, shownFailure, siteOf } from "../../library/links";

/** What the browser may see: everything except the webhook token. */
type Wait = Awaited<ReturnType<typeof waitReason>>;

/** A video brought in from a pasted link, as the Jobs page names it; null for other jobs. */
type LinkJob = { url: string; site: string; error: string | null } | null;

/** The link a download job is bringing in, with its failure in plain words. */
export async function linkJobOf(ctx: QueryCtx, job: Doc<"jobs">): Promise<LinkJob> {
  if (!job.linkImportId) return null;
  const row = await ctx.db.get(job.linkImportId);
  if (!row) return null;
  return { url: row.url, site: siteOf(row.url), error: shownFailure(row.error ?? null) };
}

export function toPublic(job: Doc<"jobs">, wait: Wait = null, link: LinkJob = null) {
  return {
    // Why a job not yet sent is still waiting, when it is.
    waiting: job.status === "queued" && job.dispatchedAt === undefined ? wait : null,
    _id: job._id,
    _creationTime: job._creationTime,
    stepId: job.stepId,
    input: job.input,
    status: job.status,
    result: job.result,
    outputs: job.outputs,
    // A link's download never shows the downloader's own words (links.ts failureWords).
    error: link && job.status === "failed" ? (link.error ?? COULD_NOT_BRING_IN) : job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    // Set for a video brought in from a pasted link: named by its site on the Jobs page.
    link: link ? { url: link.url, site: link.site } : null,
  };
}

/** What started a job that was not a step run by hand, for the Jobs page. */
type MadeFor = "run" | "library" | "look" | "storyboard" | "preview";

export function madeForOf(job: Doc<"jobs">): MadeFor | null {
  if (job.runStepId) return "run";
  if (job.libraryItemId) return "library";
  if (job.lookStudyId) return "look";
  if (job.storyboardVideoId) return "storyboard";
  if (job.tipPreviewId) return "preview";
  return null;
}

/** Readable names for a job's files: as its run names them, or else as a step run by hand. */
export async function namesOfJob(
  ctx: QueryCtx,
  job: Doc<"jobs">,
): Promise<{ names: Record<string, string>; stepName: string | null }> {
  const step = job.runStepId ? await ctx.db.get(job.runStepId) : null;
  const run = step ? await ctx.db.get(step.runId) : null;
  if (!step || !run) return { names: handOutputNames(job), stepName: null };
  const names = outputNamesOf(run, [step]);
  // The step as it is named in the automation ("Caption TikTok clips"), not the toolkit
  // request it was sent as.
  const node = (run.nodes as { id: string; stepId?: string; label?: string }[]).find(
    (candidate) => candidate.id === step.nodeId,
  );
  const stepName =
    node?.label?.trim() || (node?.stepId ? (getStep(node.stepId)?.title ?? null) : null);
  return { names: { ...handOutputNames(job), ...names }, stepName };
}
