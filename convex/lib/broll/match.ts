import type { ActionCtx, MutationCtx, QueryCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import { lookWords } from "./work";
import {
  type AutomationEdge,
  type AutomationNode,
  type BrollMoment,
  brollMomentsFromWords,
  brollSettings,
  nearestUpstreamOfKind,
  readFileDetails,
  sourceKey,
  type StockHit,
  type StockSite,
  usesStock,
} from "@takewon/automation-core";
import { internal } from "../../_generated/api";
import { heardFrom, MAX_VIDEOS_PER_PICK_STEP, splitWords, wordsFor } from "../moments";
import { advance } from "../runner";
import { mayPass, PickError, wordsOfVideo } from "../moments/ask";
import { enqueueAll } from "../stepJobs";
import { failStep } from "../stepFail";
import { stepsByNode } from "../runSteps";
import { stockKeysFor, searchStock } from "./stock";
import {
  MAX_MOMENTS_PER_VIDEO,
  MAX_STOCK_SEARCHES,
  MAX_STILLS,
  STOCK_PER_MOMENT,
  MAX_LOOK_TEXTS,
  type WorkVideo,
  loadStep,
  spread,
} from "./work";

export async function loadMatchFor(ctx: QueryCtx, args: { runStepId: Id<"runSteps"> }) {
  const loaded = await loadStep(ctx, args.runStepId, "match");
  if (!loaded) return null;
  const { step, run, node } = loaded;
  const jobs = (await Promise.all(step.jobIds.map((id) => ctx.db.get(id)))).filter(
    (job) => job !== null,
  );
  const nodes = run.nodes as AutomationNode[];
  const planNode = nearestUpstreamOfKind(
    node.id,
    "broll-plan",
    nodes,
    run.edges as AutomationEdge[],
  );
  const planStep = planNode ? (await stepsByNode(ctx, run._id)).get(planNode.id) : undefined;
  const plan = Array.isArray(planStep?.aiPlan)
    ? (planStep.aiPlan as { source: string; cutaways: BrollMoment[] }[])
    : null;
  const videos = [];
  for (const heard of heardFrom(jobs).slice(0, MAX_VIDEOS_PER_PICK_STEP)) {
    const known = await wordsFor(ctx, run.organizationId, heard.url);
    const details = readFileDetails(heard.metadata);
    videos.push({
      url: heard.url,
      duration: heard.duration ?? known?.duration ?? 0,
      width: details?.width ?? 0,
      height: details?.height ?? 0,
      wordsFile: heard.wordsFile,
      segments: known ? null : heard.segments,
      words: known ? splitWords(known.words) : null,
      planned:
        plan?.find((one) => sourceKey(one.source) === sourceKey(heard.url))?.cutaways ?? null,
    });
  }
  return { organizationId: run.organizationId, input: node.input, videos, planned: !!plan };
}

type SiteKey = { site: StockSite; key: string };

/** The stock sites the team has a key for, in order. */
export function siteKeys(keys: Partial<Record<StockSite, string>>): SiteKey[] {
  return (Object.keys(keys) as StockSite[]).flatMap((site) => {
    const key = keys[site];
    return key ? [{ site, key }] : [];
  });
}

/** The moments after the opening the step skips, spread evenly over the video. */
export function momentsAfter(all: BrollMoment[], skipOpening: number): BrollMoment[] {
  const kept = all.filter(
    (moment) => moment.start >= skipOpening - 0.5 || moment.end > skipOpening,
  );
  return spread(kept, MAX_MOMENTS_PER_VIDEO).map(({ item }) => item);
}

/**
 * Stock hits for moments spread evenly over the video, a few each, so the stills the
 * picture model looks at stay within what one job can answer. Keyed by moment.
 */
async function stockFor(
  ctx: ActionCtx,
  sites: SiteKey[],
  moments: BrollMoment[],
  tall: boolean,
): Promise<Record<string, StockHit[]>> {
  const stock: Record<string, StockHit[]> = {};
  if (sites.length === 0) return stock;
  for (const { item: moment, index } of spread(moments, MAX_STOCK_SEARCHES)) {
    for (const { site, key } of sites) {
      const hits = await searchStock(ctx, site, key, moment.show, tall);
      stock[index] = [...(stock[index] ?? []), ...hits].slice(0, STOCK_PER_MOMENT);
    }
  }
  return stock;
}

export async function matchMoments(ctx: ActionCtx, args: { runStepId: Id<"runSteps"> }) {
  const loaded = await ctx.runQuery(internal.library.broll.loadMatch, args);
  if (!loaded) return;
  try {
    const settings = brollSettings(loaded.input);
    const sites = siteKeys(
      usesStock(settings) ? await stockKeysFor(ctx, loaded.organizationId) : {},
    );
    if (settings.sources === "stock" && sites.length === 0) {
      throw new PickError(
        "Stock footage is not set up on this dashboard. Add a free Pixabay key in Settings > B-Roll, or let this step use your library.",
      );
    }
    const work: WorkVideo[] = [];
    for (const video of loaded.videos) {
      const words = await wordsOfVideo(ctx, loaded.organizationId, video);
      const moments = momentsAfter(
        video.planned ?? brollMomentsFromWords(words),
        settings.skipOpening,
      );
      work.push({
        url: video.url,
        width: video.width,
        height: video.height,
        duration: video.duration || words[words.length - 1].end,
        moments,
        stock: await stockFor(ctx, sites, moments, video.height > video.width),
      });
    }
    await ctx.runMutation(internal.library.broll.startLooking, { runStepId: args.runStepId, work });
  } catch (error) {
    await ctx.runMutation(internal.library.broll.stop, {
      runStepId: args.runStepId,
      stage: "match",
      error: error instanceof PickError ? error.message : "Finding B-Roll failed.",
      tryAgain: mayPass(error),
    });
  }
}

export async function startLookingAt(
  ctx: MutationCtx,
  args: { runStepId: Id<"runSteps">; work: unknown },
) {
  const loaded = await loadStep(ctx, args.runStepId, "match");
  if (!loaded) return;
  const { run, step } = loaded;
  const work = args.work as WorkVideo[];
  const texts = [
    ...new Set(work.flatMap((video) => video.moments.map((moment) => lookWords(moment.show)))),
  ].slice(0, MAX_LOOK_TEXTS);
  const stills = [
    ...new Set(
      work.flatMap((video) =>
        Object.values(video.stock).flatMap((hits) => hits.map((hit) => hit.thumbnail)),
      ),
    ),
  ].slice(0, MAX_STILLS);
  if (texts.length === 0) {
    // Nothing that was said names something to show: the videos carry on as they are.
    await ctx.db.patch(step._id, {
      status: "done",
      stage: undefined,
      cutaways: [],
      pickNote: "Nothing that was said names something to show, so no cutaways were added.",
      outputs: work.map((video) => video.url),
      finishedAt: Date.now(),
    });
    await advance(ctx, run._id);
    return;
  }
  // The first job looks at the words and stills; one more per video finds its camera
  // cuts, so cutaways line up with its shots.
  const queued = await enqueueAll(ctx, run, step, [
    { stepId: "media-look", input: { texts, ...(stills.length ? { image_urls: stills } : {}) } },
    ...work.map((video) => ({
      stepId: "media-look",
      input: { media_url: video.url, cuts: true, frames: false },
    })),
  ]);
  if (!queued.ok) {
    await failStep(ctx, run, step, await stepsByNode(ctx, run._id), queued.message);
    await advance(ctx, run._id);
    return;
  }
  await ctx.db.patch(step._id, { stage: "look", jobIds: queued.jobIds, brollWork: work });
  await advance(ctx, run._id);
}
