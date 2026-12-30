import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { enqueueJob, pump } from "../lib/queue";

/** How many times a study's parts are sent again, all together, after a busy toolkit. */
export const LOOK_PART_RESENDS = 3;
/** The first wait before a part is sent again; each later wait is four times longer. */
export const LOOK_PART_WAIT_MS = 60_000;

type LookPart = "sheetJobId" | "cutsJobId" | "clipJobId";
const LOOK_PARTS: LookPart[] = ["sheetJobId", "cutsJobId", "clipJobId"];

/**
 * A part of the study (frames, cuts, small copy) that a busy or unreachable toolkit
 * failed is sent again a little later, a few times, instead of ending the study or
 * copying the look without its pace. Returns whether the finished job is waiting for that.
 */
async function sendAgainLater(
  ctx: MutationCtx,
  studied: Doc<"lookStudies">,
  jobId: Id<"jobs">,
): Promise<boolean> {
  const part = LOOK_PARTS.find((one) => studied[one] === jobId);
  if (!part) return false;
  const job = await ctx.db.get(jobId);
  const resends = studied.resends ?? 0;
  if (job?.status !== "failed" || job.permanent || resends >= LOOK_PART_RESENDS) return false;
  await ctx.db.patch(studied._id, {
    resends: resends + 1,
    resending: [...(studied.resending ?? []), part],
  });
  await ctx.scheduler.runAfter(
    LOOK_PART_WAIT_MS * 4 ** resends,
    internal.style.lookResends.sendPartAgain,
    { studyId: studied._id, part },
  );
  return true;
}

/** Sends one part of a study again, with the same request as before. */
export const sendPartAgain = internalMutation({
  args: {
    studyId: v.id("lookStudies"),
    part: v.union(v.literal("sheetJobId"), v.literal("cutsJobId"), v.literal("clipJobId")),
  },
  handler: async (ctx, args) => {
    const studied = await ctx.db.get(args.studyId);
    if (!studied || studied.status !== "working") return;
    const resending = (studied.resending ?? []).filter((one) => one !== args.part);
    const failedId = studied[args.part];
    const failed = failedId ? await ctx.db.get(failedId) : null;
    if (!failed) {
      await ctx.db.patch(studied._id, { resending });
      return;
    }
    const again = await enqueueJob(ctx, {
      organizationId: studied.organizationId,
      stepId: failed.stepId,
      input: failed.input,
      createdBy: studied.createdBy,
    });
    if (!again.ok) {
      // It cannot even be queued: the study goes on without it, or ends as before.
      await ctx.db.patch(studied._id, { resending });
      if (resending.length === 0) {
        await ctx.scheduler.runAfter(0, internal.style.looks.resume, { jobId: failed._id });
      }
      return;
    }
    await ctx.db.patch(again.jobId, { lookStudyId: studied._id });
    await ctx.db.patch(studied._id, { resending, [args.part]: again.jobId });
    await pump(ctx, studied.organizationId);
  },
});

/**
 * True when the look must wait: the finished part failed and is sent again later, or another
 * part is already waiting to be sent again.
 */
export async function waitsToSendAgain(
  ctx: MutationCtx,
  studied: Doc<"lookStudies">,
  jobId: Id<"jobs">,
): Promise<boolean> {
  if (await sendAgainLater(ctx, studied, jobId)) return true;
  return (studied.resending?.length ?? 0) > 0;
}
