import type { ActionCtx, MutationCtx } from "../../_generated/server";
import type { Doc, Id } from "../../_generated/dataModel";
import { lookWords } from "./work";
import {
  brollRequest,
  brollSettings,
  chooseCutaways,
  type Cutaway,
  cutawaySummary,
  type Footage,
  scoreOf,
  sourceKey,
  STOCK_SITE_NAMES,
  type StockSite,
  usesLibrary,
} from "@takewon/automation-core";
import { internal } from "../../_generated/api";
import { bucketForFile, presign, type StoredOn } from "../bucket";
import { advance } from "../runner";
import { mayPass, PickError } from "../moments/ask";
import { enqueueAll } from "../stepJobs";
import { failStep } from "../stepFail";
import { stepsByNode } from "../runSteps";
import { READ_LINK_SECONDS, FRAMES_PER_SEARCH, type WorkVideo, loadStep, vectorsOf } from "./work";

type LibraryItemFound = {
  key: string | null;
  url: string | null;
  shortId: string;
  title: string;
  duration: number;
  storedOn?: StoredOn;
};
type FrameFound = { frameId: Id<"libraryFrames">; time: number; item: LibraryItemFound };
type LinkOf = (item: LibraryItemFound) => Promise<string | null>;

/** A reading link for each library file, made once per file; null when it cannot be read. */
function linksFor(connection: Doc<"toolkitConnections"> | null): LinkOf {
  const links = new Map<string, string | null>();
  const signed = async (item: LibraryItemFound): Promise<string | null> => {
    if (!connection || !item.key) return null;
    try {
      const bucket = await bucketForFile(connection, item);
      return await presign(bucket, "GET", item.key, READ_LINK_SECONDS);
    } catch {
      return null;
    }
  };
  return async (item) => {
    if (!item.key) return item.url;
    if (links.has(item.shortId)) return links.get(item.shortId)!;
    const url = await signed(item);
    links.set(item.shortId, url);
    return url;
  };
}

/** The best-scoring frame of each library file, as footage, leaving out the video itself. */
async function bestPerFile(
  frames: FrameFound[],
  score: Map<Id<"libraryFrames">, number>,
  videoUrl: string,
  linkOf: LinkOf,
): Promise<Footage[]> {
  const best = new Map<string, Footage>();
  for (const frame of frames) {
    // Never the video being covered, nor a copy of it.
    if (frame.item.key && sourceKey(videoUrl).includes(frame.item.key)) continue;
    const url = await linkOf(frame.item);
    if (!url) continue;
    const one: Footage = {
      kind: "library",
      url,
      ref: frame.item.shortId,
      title: frame.item.title,
      duration: frame.item.duration,
      bestAt: frame.time,
      score: score.get(frame.frameId) ?? 0,
    };
    const before = best.get(one.ref);
    if (!before || before.score < one.score) best.set(one.ref, one);
  }
  return [...best.values()];
}

/** Footage from the team's library that looks like what a moment should show. */
async function libraryFootage(
  ctx: ActionCtx,
  organizationId: string,
  vector: number[],
  videoUrl: string,
  linkOf: LinkOf,
): Promise<Footage[]> {
  const near = await ctx.vectorSearch("libraryFrames", "by_vector", {
    vector,
    limit: FRAMES_PER_SEARCH,
    filter: (q) => q.eq("organizationId", organizationId),
  });
  const frames = await ctx.runQuery(internal.library.broll.framesFound, {
    frameIds: near.map((hit) => hit._id),
  });
  const score = new Map(near.map((hit) => [hit._id, hit._score]));
  return await bestPerFile(frames, score, videoUrl, linkOf);
}

/** The stock found for a moment, scored by how its still matches the moment. */
export function stockFootage(
  hits: WorkVideo["stock"][string],
  vector: number[] | undefined,
  stills: Map<string, number[]>,
): Footage[] {
  const found: Footage[] = [];
  for (const hit of hits) {
    const still = stills.get(hit.thumbnail);
    if (!vector || !still) continue;
    const site = hit.id.split(":")[0] as StockSite;
    found.push({
      kind: "stock",
      url: hit.url,
      ref: hit.id,
      title: hit.title,
      duration: hit.duration,
      bestAt: hit.duration / 2,
      score: scoreOf(vector, still),
      credit: { site: STOCK_SITE_NAMES[site] ?? site, page: hit.page, by: hit.by },
    });
  }
  return found;
}

type Choosing = {
  ctx: ActionCtx;
  organizationId: string;
  settings: ReturnType<typeof brollSettings>;
  texts: Map<string, number[]>;
  stills: Map<string, number[]>;
  linkOf: LinkOf;
};

/** The footage each moment of a video could be covered with, library first. */
async function optionsFor(choosing: Choosing, video: WorkVideo): Promise<Footage[][]> {
  const { ctx, organizationId, settings, texts, stills, linkOf } = choosing;
  const options: Footage[][] = [];
  for (const [index, moment] of video.moments.entries()) {
    const vector = texts.get(lookWords(moment.show));
    const library =
      vector && usesLibrary(settings)
        ? await libraryFootage(ctx, organizationId, vector, video.url, linkOf)
        : [];
    options.push([...library, ...stockFootage(video.stock[String(index)] ?? [], vector, stills)]);
  }
  return options;
}

export async function chooseCutawaysFor(ctx: ActionCtx, args: { runStepId: Id<"runSteps"> }) {
  const loaded = await ctx.runQuery(internal.library.broll.loadChoose, args);
  if (!loaded) return;
  try {
    if (!loaded.result) throw new PickError("The picture model's answer could not be read.");
    const settings = brollSettings(loaded.input);
    const { texts, stills } = vectorsOf(loaded.result);
    const connection = await ctx.runQuery(internal.library.storage.load, {
      organizationId: loaded.organizationId,
    });
    const choosing: Choosing = {
      ctx,
      organizationId: loaded.organizationId,
      settings,
      texts,
      stills,
      linkOf: linksFor(connection),
    };
    const results: { video: WorkVideo; cutaways: Cutaway[] }[] = [];
    for (const [videoIndex, video] of loaded.work.entries()) {
      const options = await optionsFor(choosing, video);
      results.push({
        video,
        cutaways: chooseCutaways(video.moments, options, settings, {
          duration: video.duration,
          cuts: loaded.cuts[videoIndex] ?? [],
        }),
      });
    }
    await ctx.runMutation(internal.library.broll.lay, { runStepId: args.runStepId, results });
  } catch (error) {
    await ctx.runMutation(internal.library.broll.stop, {
      runStepId: args.runStepId,
      stage: "look",
      error: error instanceof PickError ? error.message : "Choosing B-Roll failed.",
      tryAgain: mayPass(error),
    });
  }
}

export async function layCutaways(
  ctx: MutationCtx,
  args: { runStepId: Id<"runSteps">; results: unknown },
) {
  const loaded = await loadStep(ctx, args.runStepId, "look");
  if (!loaded) return;
  const { run, step, node } = loaded;
  const settings = brollSettings(node.input);
  const results = args.results as { video: WorkVideo; cutaways: Cutaway[] }[];
  const all = results.flatMap((result) => result.cutaways);
  const kept = results.flatMap(({ video, cutaways }) =>
    cutaways.map((cut) => ({
      source: video.url,
      start: cut.start,
      end: cut.end,
      said: cut.said.slice(0, 500),
      show: cut.show.slice(0, 200),
      kind: cut.footage.kind,
      ref: cut.footage.ref,
      title: cut.footage.title.slice(0, 200),
      score: Math.round(cut.footage.score * 1000) / 1000,
      ...(cut.footage.credit ? { credit: cut.footage.credit } : {}),
    })),
  );
  if (all.length === 0) {
    await ctx.db.patch(step._id, {
      status: "done",
      stage: undefined,
      brollWork: undefined,
      cutaways: [],
      pickNote:
        "No footage looked enough like what was said, so no cutaways were added. Add B-Roll to your library, turn on stock footage, or set the match to loose.",
      outputs: results.map((result) => result.video.url),
      finishedAt: Date.now(),
    });
    await advance(ctx, run._id);
    return;
  }
  const wanted = results
    .filter((result) => result.cutaways.length > 0)
    .map(({ video, cutaways }) => ({
      stepId: "ffmpeg-compose",
      input: brollRequest(
        video.url,
        {
          width: video.width || 1920,
          height: video.height || 1080,
        },
        cutaways,
        settings.look,
      ),
    }));
  const queued = await enqueueAll(ctx, run, step, wanted);
  if (!queued.ok) {
    await failStep(ctx, run, step, await stepsByNode(ctx, run._id), queued.message);
    await advance(ctx, run._id);
    return;
  }
  await ctx.db.patch(step._id, {
    stage: "lay",
    jobIds: queued.jobIds,
    // Which videos got cutaways, in order, so the ones without any are handed on as they are.
    brollWork: results.map((result) => ({
      url: result.video.url,
      laid: result.cutaways.length > 0,
    })),
    cutaways: kept,
    pickNote: cutawaySummary(all),
  });
  await advance(ctx, run._id);
}
