import {
  type AutomationNode,
  CAROUSEL_FRAME_LAYOUTS,
  carouselFromPicks,
  carouselNodeSettings,
  carouselPicksFrom,
  carouselShortfall,
  drawnSlide,
  getNodeType,
  nameFiles,
  type PlannedSlide,
  readModelJson,
  withBrand,
} from "@takewon/automation-core";
import { CAROUSEL_STEP, carouselPage, slidesText } from "@takewon/step-catalog";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { addLibraryItem } from "./library";
import type { PickAnswer } from "./moments";
import { wordsFor } from "./moments";
import { brandOfRun } from "./queue";
import { advance } from "./runner";
import { enqueueAll } from "./stepJobs";
import { failStep } from "./stepFail";

/**
 * The Carousel From A Video step in a run, after the AI has written its slides ("pick",
 * convex/library/moments.ts). Each video's slides are checked against its words; for the layouts
 * with a picture, a frame is taken from each video at the moment each slide was said
 * ("frames"); then the toolkit draws each carousel in the team's brand ("render"), and the
 * slides and the PDF are the step's files.
 */

/** One video's carousel, as planned. Kept on the step as its `aiPlan`. */
export interface CarouselPlan {
  source: string;
  slides: PlannedSlide[];
}

// A frame a little after the words start, once the speaker is into the line.
const FRAME_DELAY = 0.4;

const isVideoLink = (url: string) => !/\.(mp3|m4a|wav|aac|ogg|flac|opus)(\?|$)/i.test(url);

/** Last stage of the pick: checks the slides, then takes frames or draws. */
export async function finishCarouselPick(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  node: AutomationNode,
  byNode: Map<string, Doc<"runSteps">>,
  answers: PickAnswer[],
) {
  const settings = carouselNodeSettings(node.input);
  const plan: CarouselPlan[] = [];
  let dropped = 0;
  for (const { url, answer } of answers) {
    const spoken = await wordsFor(ctx, run.organizationId, url);
    if (!spoken) continue;
    const made = carouselFromPicks(
      spoken.words,
      carouselPicksFrom(readModelJson(answer)),
      settings,
    );
    dropped += made.dropped;
    const short = carouselShortfall(made.slides);
    if (short) {
      await failStep(ctx, run, step, byNode, short);
      await advance(ctx, run._id);
      return;
    }
    plan.push({ source: url, slides: made.slides });
  }
  if (plan.length === 0) {
    await failStep(ctx, run, step, byNode, "No carousel could be written from what was said.");
    await advance(ctx, run._id);
    return;
  }
  const pickNote =
    dropped > 0
      ? `${dropped} ${dropped === 1 ? "slide was" : "slides were"} left out: ${dropped === 1 ? "its words were" : "their words were"} not in the transcript word for word.`
      : undefined;
  await ctx.db.patch(step._id, { aiPlan: plan, ...(pickNote ? { pickNote } : {}) });

  if (CAROUSEL_FRAME_LAYOUTS.includes(settings.layout)) {
    const wanted = plan.flatMap(({ source, slides }) =>
      isVideoLink(source)
        ? slides.flatMap((slide) =>
            slide.at === undefined
              ? []
              : [
                  {
                    stepId: "video-thumbnail",
                    input: { video_url: source, second: Math.max(0, slide.at + FRAME_DELAY) },
                  },
                ],
          )
        : [],
    );
    if (wanted.length > 0) {
      const queued = await enqueueAll(ctx, run, step, wanted);
      if (!queued.ok) {
        await failStep(ctx, run, step, byNode, queued.message);
        await advance(ctx, run._id);
        return;
      }
      await ctx.db.patch(step._id, { stage: "frames", jobIds: queued.jobIds });
      await advance(ctx, run._id);
      return;
    }
  }
  await drawCarousels(ctx, run, { ...step, aiPlan: plan }, byNode, []);
  await advance(ctx, run._id);
}

/** After "frames": puts each frame on its slide (a frame that could not be taken is left off). */
export async function finishCarouselFrames(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  jobs: Doc<"jobs">[],
) {
  await drawCarousels(ctx, run, step, byNode, jobs);
}

/**
 * The settings the Make A Carousel step is sent with for one planned carousel: its slides
 * as text (so they can be edited and drawn again later), its look, and the team's brand.
 */
export function carouselBlanks(
  slides: PlannedSlide[],
  input: Record<string, unknown>,
  brand: Record<string, unknown>,
): Record<string, unknown> {
  const settings = carouselNodeSettings(input);
  return {
    slides: slidesText(slides.map(drawnSlide)),
    layout: settings.layout,
    size: settings.size,
    ...(typeof brand.color === "string" ? { primary: brand.color } : {}),
    ...(typeof brand.font === "string" ? { heading_font: brand.font } : {}),
    ...(typeof brand.logo === "string" ? { logo: brand.logo } : {}),
    ...(settings.handle ? { handle: settings.handle } : {}),
    ...(settings.name ? { name: settings.name } : {}),
  };
}

async function drawCarousels(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  frameJobs: Doc<"jobs">[],
) {
  const node = (run.nodes as AutomationNode[]).find((one) => one.id === step.nodeId);
  if (!node) return;
  const plan = (step.aiPlan ?? []) as CarouselPlan[];
  // Each frame by the video and the second it was taken at.
  const frames = new Map<string, string>();
  for (const job of frameJobs) {
    const input = (job.input ?? {}) as { video_url?: unknown; second?: unknown };
    const picture = job.status === "done" ? job.outputs[0] : undefined;
    if (picture && typeof input.video_url === "string" && typeof input.second === "number") {
      frames.set(`${input.video_url}@${input.second}`, picture);
    }
  }
  const nodeType = getNodeType("carousel");
  const brand = nodeType ? withBrand(nodeType, {}, await brandOfRun(ctx, run)) : {};
  const wanted = plan.map(({ source, slides }) => ({
    stepId: CAROUSEL_STEP,
    input: carouselBlanks(
      slides.map((slide) => {
        const frame =
          slide.at === undefined
            ? undefined
            : frames.get(`${source}@${Math.max(0, slide.at + FRAME_DELAY)}`);
        return frame ? { ...slide, image: frame } : slide;
      }),
      node.input,
      brand,
    ),
  }));
  const queued = await enqueueAll(ctx, run, step, wanted);
  if (!queued.ok) {
    await failStep(ctx, run, step, byNode, queued.message);
    return;
  }
  await ctx.db.patch(step._id, { stage: "render", jobIds: queued.jobIds });
}

/**
 * For a finished run's files: which carousel each slide, PDF and zip belongs to, by link,
 * so the library can show them together. Read from the jobs that drew carousels.
 */
export async function carouselPartsOf(
  ctx: QueryCtx,
  steps: Doc<"runSteps">[],
): Promise<Map<string, { jobId: Id<"jobs">; page: number }>> {
  const parts = new Map<string, { jobId: Id<"jobs">; page: number }>();
  for (const step of steps) {
    if (step.status !== "done") continue;
    for (const jobId of step.jobIds) {
      const job = await ctx.db.get(jobId);
      if (job?.stepId !== CAROUSEL_STEP) continue;
      for (const link of job.outputs) {
        const page = carouselPage(link);
        if (page !== null) parts.set(link, { jobId, page });
      }
    }
  }
  return parts;
}

/**
 * Adds a carousel drawn outside a run to the library once its job is done: each slide,
 * then the PDF and the zip, made from the file it was drawn from, if any.
 */
export async function onCarouselJob(ctx: MutationCtx, job: Doc<"jobs">): Promise<void> {
  if (!job.carouselFor || job.status !== "done" || job.stepId !== CAROUSEL_STEP) return;
  const already = await ctx.db
    .query("libraryItems")
    .withIndex("by_carousel", (q) => q.eq("carousel.jobId", job._id))
    .first();
  if (already) return;
  const { title, parentId, clientId } = job.carouselFor;
  const parts = job.outputs
    .map((link) => ({ link, page: carouselPage(link) }))
    .filter((part): part is { link: string; page: number } => part.page !== null)
    // The slides in order, then the PDF, then the zip.
    .sort((a, b) => (a.page > 0 ? a.page : 1000 - a.page) - (b.page > 0 ? b.page : 1000 - b.page));
  const names = Object.fromEntries(
    nameFiles(
      title,
      parts.map((part) => part.link),
      CAROUSEL_STEP,
    ).map((name, at) => [parts[at]!.link, name]),
  );
  for (const { link, page } of parts) {
    await addLibraryItem(ctx, {
      organizationId: job.organizationId,
      kind: page > 0 ? "image" : "other",
      source: "automation",
      title: names[link] ?? title,
      url: link,
      automationName: "Carousel",
      ...(parentId ? { parentId } : {}),
      ...(clientId ? { clientId } : {}),
      carousel: { jobId: job._id, page },
      createdBy: job.createdBy,
    });
  }
}
