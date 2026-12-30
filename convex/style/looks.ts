import {
  type CaptionLook,
  type CaptionSetup,
  captionMeasureRequest,
  type LookProposal,
  lookNameProblem,
  lookShapeOf,
  lookSummary,
  MAX_CAPTION_STYLES,
  MAX_LOOKS,
  MOTION_PRESETS,
  measureCaptionColours,
  measureSize,
  readLookAnswer,
  shotSecondsFrom,
  tidyCaptionSetup,
  withMeasuredColours,
} from "@takewon/automation-core";
import { contactSheetRequest, lookClipRequest } from "@takewon/step-catalog";
import { checkEditStyleDraft, editStyleFromLook } from "@takewon/style-library";
import { ConvexError, v } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "../_generated/server";
import { cutsOf } from "../library/broll";
import { waitsToSendAgain } from "./lookResends";
import { MANAGER_ROLES, requireMember } from "../lib/teamAuthz";
import { captionSetupOf } from "../lib/captions";
import { forgetLutFile, teamLooksOf } from "../lib/looks";
import { DEFAULT_PARALLEL_JOBS, enqueueJob, pump } from "../lib/queue";
import { signAgentToken } from "../agent/reviewAgent";
import { insertDraft } from "./styleLibrary";

/**
 * # Looks
 *
 * A team copies the look of a video it likes, once. The toolkit takes a sheet of six
 * frames from the sample and finds its camera cuts (plain FFmpeg and the toolkit's cut
 * finder), and a small copy of it; then the model looks once, at the copy when the agent
 * has a model that watches video (LOOK_MODEL) or at the sheet when not. When it says where
 * a caption is, the toolkit crops that spot out of one frame and its colours are measured
 * from the pixels, since a model guesses colours. What it saw waits as a proposal until
 * someone names and saves it. A saved look is used by the Match A Saved Look step
 * with plain FFmpeg on every run after that: no AI, and no tokens spent per video.
 */

const AGENT_TIMEOUT_MS = 120_000;
/** The measured crop is a few kilobytes; anything far bigger is not what was asked for. */
const MAX_MEASURE_BYTES = 1_000_000;

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

/** A saved look as the screens show it. */
function lookView(look: Doc<"teamLooks">) {
  return {
    _id: look._id,
    name: look.name,
    frame: look.frame,
    captionStyle: look.captionStyle ?? null,
    shotSeconds: look.shotSeconds ?? null,
    notes: look.notes,
    sourceName: look.sourceName,
    sheetUrl: look.sheetUrl ?? null,
    lut: Boolean(look.frame.lut),
    summary: lookSummary({ frame: look.frame, shotSeconds: look.shotSeconds ?? null }),
    at: look.at,
  };
}

/** The team's latest study still on show: working, waiting to be saved, or failed. */
async function openStudyOf(ctx: Pick<QueryCtx, "db">, organizationId: string) {
  const latest = await ctx.db
    .query("lookStudies")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    // The style setup's example videos are studied in a set of their own (styleSetup.ts).
    .filter((q) => q.eq(q.field("styleSetupBatch"), undefined))
    .first();
  return latest && latest.status !== "closed" ? latest : null;
}

/** The team's saved looks, and the sample being studied, if any. */
export const list = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const looks = await teamLooksOf(ctx, args.organizationId);
    const study = await openStudyOf(ctx, args.organizationId);
    const proposal = (study?.proposal ?? null) as LookProposal | null;
    return {
      canEdit: MANAGER_ROLES.includes(role),
      looks: looks.map(lookView),
      study: study
        ? {
            _id: study._id,
            uploadId: study.uploadId,
            status: study.status,
            sourceName: study.sourceName,
            sheetUrl: study.sheetUrl ?? null,
            error: study.error ?? null,
            proposal,
            summary: proposal ? lookSummary(proposal) : null,
          }
        : null,
    };
  },
});

/**
 * Starts studying one of the team's uploads: a sheet of frames and its camera cuts, then
 * one look by the model. Owners and admins only, since a saved look changes what steps do.
 */
export const study = mutation({
  args: { organizationId: v.string(), uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || upload.organizationId !== args.organizationId || upload.status !== "ready") {
      fail("not_found", "That file is no longer in your uploads.");
    }
    return await beginStudy(ctx, upload, userId);
  },
});

/**
 * Starts studying a ready upload's look: from "Copy its look", or by itself once a video
 * pasted as a link to copy its look has come in (links.ts). Throws when it cannot start.
 */
export async function beginStudy(
  ctx: MutationCtx,
  upload: Doc<"uploads">,
  userId: string,
  /** Set for the style setup's example videos: studied side by side, not shown here. */
  styleSetupBatch?: string,
): Promise<Id<"lookStudies">> {
  const args = { organizationId: upload.organizationId };
  const details = upload.details;
  if (!upload.contentType.startsWith("video/") || details?.hasVideo === false) {
    fail("invalid_input", "Pick a video. A look is copied from moving pictures.");
  }
  if (!details?.duration || !details.width || !details.height) {
    fail(
      "invalid_input",
      "The toolkit has not read this video's size and length yet. Try again in a minute.",
    );
  }
  if (!styleSetupBatch) {
    const working = await openStudyOf(ctx, args.organizationId);
    if (working?.status === "working") {
      fail("busy", "A video is already being studied. Wait for it to finish first.");
    }
    if (working) await ctx.db.patch(working._id, { status: "closed" });
  }

  const file = `upload:${upload._id}`;
  const vertical = lookShapeOf(details.width, details.height) === "vertical";
  const sheet = await enqueueJob(ctx, {
    organizationId: args.organizationId,
    stepId: "ffmpeg-compose",
    input: contactSheetRequest(file, details.duration, vertical),
    createdBy: userId,
  });
  if (!sheet.ok) fail(sheet.code, sheet.message);
  // The cuts give the look its pace. A toolkit without the cut finder still gets a look,
  // only without a pace.
  const cuts = await enqueueJob(ctx, {
    organizationId: args.organizationId,
    stepId: "media-look",
    input: { media_url: file, cuts: true, frames: false },
    createdBy: userId,
  });
  // A small copy for a model that watches video. Without it the model reads the sheet.
  const clip = await enqueueJob(ctx, {
    organizationId: args.organizationId,
    stepId: "ffmpeg-compose",
    input: lookClipRequest(file, details.duration),
    createdBy: userId,
  });
  const studyId = await ctx.db.insert("lookStudies", {
    organizationId: args.organizationId,
    uploadId: upload._id,
    sourceName: upload.fileName,
    status: "working",
    sheetJobId: sheet.jobId,
    ...(cuts.ok ? { cutsJobId: cuts.jobId } : {}),
    ...(clip.ok ? { clipJobId: clip.jobId } : {}),
    width: details.width,
    height: details.height,
    duration: details.duration,
    ...(styleSetupBatch ? { styleSetupBatch } : {}),
    createdBy: userId,
    at: Date.now(),
  });
  await ctx.db.patch(sheet.jobId, { lookStudyId: studyId });
  if (cuts.ok) await ctx.db.patch(cuts.jobId, { lookStudyId: studyId });
  if (clip.ok) await ctx.db.patch(clip.jobId, { lookStudyId: studyId });
  await pump(ctx, args.organizationId);
  return studyId;
}

/**
 * Called whenever a job finishes. Once the sheet, cuts and copy are done, the model is asked
 * to look; a sheet that could not be made ends the study. When the measuring crop is done,
 * its colours are read.
 */
export async function onLookJobFinished(ctx: MutationCtx, job: Doc<"jobs">): Promise<void> {
  if (!job.lookStudyId) return;
  const studied = await ctx.db.get(job.lookStudyId);
  if (!studied || studied.status !== "working") return;
  if (studied.measureJobId) return await onMeasureFinished(ctx, studied, job._id);
  if (studied.proposal) return;
  if (await waitsToSendAgain(ctx, studied, job._id)) return;
  const [sheet, cuts, clip] = await Promise.all([
    ctx.db.get(studied.sheetJobId),
    studied.cutsJobId ? ctx.db.get(studied.cutsJobId) : null,
    studied.clipJobId ? ctx.db.get(studied.clipJobId) : null,
  ]);
  const finished = (one: Doc<"jobs"> | null) =>
    !one || one.status === "done" || one.status === "failed";
  if (!finished(sheet) || !finished(cuts) || !finished(clip)) return;
  if (studied.sheetUrl) return;
  const sheetUrl = sheet?.status === "done" ? sheet.outputs[0] : undefined;
  if (!sheetUrl) {
    await ctx.db.patch(studied._id, {
      status: "failed",
      error: `The toolkit could not take frames from the video: ${sheet?.error ?? "it gave no picture back"}.`,
    });
    return;
  }
  const shotSeconds =
    cuts?.status === "done" ? shotSecondsFrom(cutsOf(cuts.result), studied.duration) : null;
  const clipUrl = clip?.status === "done" ? clip.outputs[0] : undefined;
  await ctx.db.patch(studied._id, {
    sheetUrl,
    ...(clipUrl ? { clipUrl } : {}),
    ...(shotSeconds ? { shotSeconds } : {}),
  });
  await ctx.scheduler.runAfter(0, internal.style.looks.ask, { studyId: studied._id });
}

/** When the measuring crop is done, its colours are read. */
async function onMeasureFinished(
  ctx: MutationCtx,
  studied: Doc<"lookStudies">,
  jobId: Id<"jobs">,
): Promise<void> {
  if (jobId !== studied.measureJobId) return;
  // The job as it is now: the one passed in may be from before it was marked finished.
  const crop = await ctx.db.get(jobId);
  const url = crop?.status === "done" ? crop.outputs[0] : undefined;
  if (url)
    await ctx.scheduler.runAfter(0, internal.style.looks.measure, { studyId: studied._id, url });
  // A crop that failed leaves the model's own colours, which are still a look.
  else await ctx.db.patch(studied._id, { status: "ready" });
}

/** Goes on with a study after a part could not be sent again (lookResends.ts). */
export const resume = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (job) await onLookJobFinished(ctx, job);
  },
});

export const loadStudy = internalQuery({
  args: { studyId: v.id("lookStudies") },
  handler: async (ctx, args) => await ctx.db.get(args.studyId),
});

/** Asks the model, once, what the sample looks like, and keeps its answer as a proposal. */
export const ask = internalAction({
  args: { studyId: v.id("lookStudies") },
  handler: async (ctx, args) => {
    const studied = await ctx.runQuery(internal.style.looks.loadStudy, args);
    if (!studied || studied.status !== "working" || !studied.sheetUrl) return;
    const facts = {
      width: studied.width,
      height: studied.height,
      duration: studied.duration,
      shotSeconds: studied.shotSeconds ?? null,
    };
    const url = process.env.AGENT_URL;
    const secret = process.env.MASTRA_JWT_SECRET;
    let problem: string | null = null;
    let proposal: LookProposal | null = null;
    if (!url || !secret) {
      problem =
        "The agent is not set up on this dashboard yet, and it is what studies the look. Whoever runs the dashboard sets AGENT_URL and MASTRA_JWT_SECRET for Convex.";
    } else {
      try {
        const response = await fetch(new URL("/takewon/look", url), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${await signAgentToken(secret, studied.createdBy)}`,
          },
          body: JSON.stringify({
            sheet: studied.sheetUrl,
            ...(studied.clipUrl ? { video: studied.clipUrl } : {}),
            name: studied.sourceName,
            ...facts,
            // The model names the closest of these, to copy the look as an edit style.
            styles: MOTION_PRESETS.map(({ id, name, bestFor }) => ({ id, name, bestFor })),
            organizationId: studied.organizationId,
          }),
          signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
        });
        const answer = (await response.json().catch(() => null)) as { answer?: unknown } | null;
        if (response.ok && typeof answer?.answer === "string") {
          proposal = readLookAnswer(answer.answer, facts);
        }
        if (!proposal) problem = "The agent's answer could not be read. Study the video again.";
      } catch {
        problem = "The agent could not be reached. Study the video again in a moment.";
      }
    }
    await ctx.runMutation(internal.style.looks.propose, {
      studyId: args.studyId,
      ...(proposal ? { proposal } : { error: problem ?? "The look could not be copied." }),
    });
  },
});

export const propose = internalMutation({
  args: {
    studyId: v.id("lookStudies"),
    proposal: v.optional(v.any()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const studied = await ctx.db.get(args.studyId);
    if (!studied || studied.status !== "working") return;
    const proposal = args.proposal as LookProposal | undefined;
    if (!proposal) {
      await ctx.db.patch(studied._id, { status: "failed", error: args.error });
      return;
    }
    // Where the model saw a caption, the toolkit crops it out so its colours are measured.
    // The study stays working until then; a crop that cannot start shows the look as it is.
    if (proposal.captions && proposal.captionSpot) {
      const measure = await enqueueJob(ctx, {
        organizationId: studied.organizationId,
        stepId: "ffmpeg-compose",
        input: captionMeasureRequest(`upload:${studied.uploadId}`, proposal.captionSpot, studied),
        createdBy: studied.createdBy,
      });
      if (measure.ok) {
        await ctx.db.patch(measure.jobId, { lookStudyId: studied._id });
        await ctx.db.patch(studied._id, { proposal, measureJobId: measure.jobId });
        await pump(ctx, studied.organizationId);
        return;
      }
    }
    await ctx.db.patch(studied._id, { status: "ready", proposal });
  },
});

/** Reads the caption's colours from the cropped pixels, then shows the look. */
export const measure = internalAction({
  args: { studyId: v.id("lookStudies"), url: v.string() },
  handler: async (ctx, args) => {
    const studied = await ctx.runQuery(internal.style.looks.loadStudy, { studyId: args.studyId });
    const proposal = studied?.proposal as LookProposal | undefined;
    let captions: CaptionLook | null = null;
    if (studied && proposal?.captions && proposal.captionSpot) {
      try {
        const response = await fetch(args.url, { signal: AbortSignal.timeout(30_000) });
        const bytes = new Uint8Array(await response.arrayBuffer());
        const size = measureSize(proposal.captionSpot, studied.width, studied.height);
        if (
          response.ok &&
          bytes.length <= MAX_MEASURE_BYTES &&
          bytes.length === size.width * size.height * 3
        ) {
          const measured = measureCaptionColours(bytes, size.width, size.height);
          if (measured) captions = withMeasuredColours(proposal.captions, measured);
        }
      } catch {
        // Not measured: the model's own colours stay.
      }
    }
    await ctx.runMutation(internal.style.looks.measured, {
      studyId: args.studyId,
      ...(captions ? { captions } : {}),
    });
  },
});

export const measured = internalMutation({
  args: { studyId: v.id("lookStudies"), captions: v.optional(v.any()) },
  handler: async (ctx, args) => {
    const studied = await ctx.db.get(args.studyId);
    if (!studied || studied.status !== "working" || !studied.proposal) return;
    await ctx.db.patch(studied._id, {
      status: "ready",
      ...(args.captions ? { proposal: { ...studied.proposal, captions: args.captions } } : {}),
    });
  },
});

/** Puts away the study on show without saving it. */
export const dismiss = mutation({
  args: { organizationId: v.string(), studyId: v.id("lookStudies") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const studied = await ctx.db.get(args.studyId);
    if (!studied || studied.organizationId !== args.organizationId) return;
    await ctx.db.patch(studied._id, { status: "closed" });
  },
});

/**
 * Saves a study as a named look. Its captions become a caption style of the same name,
 * with the team's others, and can be made the style for videos of its shape. With
 * `editStyle`, the whole edit is copied too, as a draft edit style of the same name: its
 * pace, captions, graphics, B-Roll, grade and sound (packages/style-library).
 */
export const save = mutation({
  args: {
    organizationId: v.string(),
    studyId: v.id("lookStudies"),
    name: v.string(),
    captionsForShape: v.optional(v.boolean()),
    editStyle: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ lookId: Id<"teamLooks">; editStyleId: string | null }> => {
    const { userId } = await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const studied = await ctx.db.get(args.studyId);
    if (!studied || studied.organizationId !== args.organizationId || studied.status !== "ready") {
      fail("not_found", "This study is no longer waiting to be saved.");
    }
    const proposal = studied.proposal as LookProposal;
    const looks = await teamLooksOf(ctx, args.organizationId);
    if (looks.length >= MAX_LOOKS) {
      fail("invalid_input", `A team keeps up to ${MAX_LOOKS} looks. Remove one first.`);
    }
    const name = args.name.trim();
    const problem = lookNameProblem(
      name,
      looks.map((one) => one.name),
    );
    if (problem) fail("invalid_input", problem);

    if (proposal.captions) {
      await addCaptionStyle(ctx, args.organizationId, name, proposal.captions, {
        forShape: args.captionsForShape ? proposal.frame.shape : null,
      });
    }
    const lookId = await ctx.db.insert("teamLooks", {
      organizationId: args.organizationId,
      name,
      frame: proposal.frame,
      ...(proposal.captions ? { captionStyle: name } : {}),
      ...(proposal.shotSeconds ? { shotSeconds: proposal.shotSeconds } : {}),
      notes: proposal.notes,
      sourceName: studied.sourceName,
      ...(studied.sheetUrl ? { sheetUrl: studied.sheetUrl } : {}),
      createdBy: userId,
      at: Date.now(),
    });
    let editStyleId: string | null = null;
    if (args.editStyle) {
      const setup = await captionSetupOf(ctx, args.organizationId);
      const checked = checkEditStyleDraft(
        editStyleFromLook(proposal, {
          name,
          sourceName: studied.sourceName,
          captionStyle: proposal.captions ? name : null,
        }),
        setup.styles.map((style) => style.name),
      );
      if (!checked.ok) fail("invalid_input", checked.reason);
      const { body, ...card } = checked.draft;
      ({ id: editStyleId } = await insertDraft(ctx, {
        organizationId: args.organizationId,
        userId,
        owner: "team",
        card,
        body,
      }));
    }
    await ctx.db.patch(studied._id, { status: "closed" });
    return { lookId, editStyleId };
  },
});

async function addCaptionStyle(
  ctx: MutationCtx,
  organizationId: string,
  name: string,
  look: CaptionLook,
  options: { forShape: "vertical" | "wide" | "square" | null },
) {
  const setup: CaptionSetup = await captionSetupOf(ctx, organizationId);
  if (setup.styles.some((style) => style.name.toLowerCase() === name.toLowerCase())) {
    fail(
      "invalid_input",
      `There is already a caption style called "${name}". Pick another name for the look.`,
    );
  }
  if (setup.styles.length >= MAX_CAPTION_STYLES) {
    fail(
      "invalid_input",
      `A team keeps up to ${MAX_CAPTION_STYLES} caption styles, and this look's captions would be one more. Remove one in Settings → Captions first.`,
    );
  }
  const tidied = tidyCaptionSetup({
    ...setup,
    styles: [...setup.styles, { name, look }],
    byShape: options.forShape ? { ...setup.byShape, [options.forShape]: name } : setup.byShape,
  });
  if (!tidied.ok) fail("invalid_input", tidied.message);
  const settings = await ctx.db
    .query("teamSettings")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  if (settings) await ctx.db.patch(settings._id, { captions: tidied.setup });
  else {
    await ctx.db.insert("teamSettings", {
      organizationId,
      maxParallelJobs: DEFAULT_PARALLEL_JOBS,
      captions: tidied.setup,
    });
  }
}

/**
 * Removes a saved look, and its LUT file if it was one. Its caption style stays, with the
 * team's other caption styles.
 */
export const remove = mutation({
  args: { organizationId: v.string(), lookId: v.id("teamLooks") },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const look = await ctx.db.get(args.lookId);
    if (!look || look.organizationId !== args.organizationId) return;
    await forgetLutFile(ctx, look.lutFile);
    await ctx.db.delete(look._id);
  },
});
