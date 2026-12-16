import type { ActionCtx, MutationCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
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
import { enqueueAll } from "../runToolkitStep";
import { failStep } from "../runNodes";
import { stepsByNode } from "../runSteps";
import { READ_LINK_SECONDS, FRAMES_PER_SEARCH, type WorkVideo, loadStep, vectorsOf } from "./work";

export async function chooseCutawaysFor(ctx: ActionCtx, args: { runStepId: Id<"runSteps"> }) {
  const loaded = await ctx.runQuery(internal.broll.loadChoose, args);
  if (!loaded) return;
  try {
    if (!loaded.result) throw new PickError("The picture model's answer could not be read.");
    const settings = brollSettings(loaded.input);
    const { texts, stills } = vectorsOf(loaded.result);
    const connection = await ctx.runQuery(internal.storage.load, {
      organizationId: loaded.organizationId,
    });
    const links = new Map<string, string | null>();
    const linkOf = async (item: {
      key: string | null;
      url: string | null;
      shortId: string;
      storedOn?: StoredOn;
    }) => {
      if (!item.key) return item.url;
      if (links.has(item.shortId)) return links.get(item.shortId)!;
      let url: string | null = null;
      if (connection) {
        try {
          const bucket = await bucketForFile(connection, item);
          url = await presign(bucket, "GET", item.key, READ_LINK_SECONDS);
        } catch {
          url = null;
        }
      }
      links.set(item.shortId, url);
      return url;
    };

    const results: { video: WorkVideo; cutaways: Cutaway[] }[] = [];
    for (const [videoIndex, video] of loaded.work.entries()) {
      const options: Footage[][] = [];
      for (const [index, moment] of video.moments.entries()) {
        const vector = texts.get(lookWords(moment.show));
        const found: Footage[] = [];
        if (vector && usesLibrary(settings)) {
          const near = await ctx.vectorSearch("libraryFrames", "by_vector", {
            vector,
            limit: FRAMES_PER_SEARCH,
            filter: (q) => q.eq("organizationId", loaded.organizationId),
          });
          const frames = await ctx.runQuery(internal.broll.framesFound, {
            frameIds: near.map((hit) => hit._id),
          });
          const score = new Map(near.map((hit) => [hit._id, hit._score]));
          const best = new Map<string, Footage>();
          for (const frame of frames) {
            // Never the video being covered, nor a copy of it.
            if (frame.item.key && sourceKey(video.url).includes(frame.item.key)) continue;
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
          found.push(...best.values());
        }
        for (const hit of video.stock[String(index)] ?? []) {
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
        options.push(found);
      }
      results.push({
        video,
        cutaways: chooseCutaways(video.moments, options, settings, {
          duration: video.duration,
          cuts: loaded.cuts[videoIndex] ?? [],
        }),
      });
    }
    await ctx.runMutation(internal.broll.lay, { runStepId: args.runStepId, results });
  } catch (error) {
    await ctx.runMutation(internal.broll.stop, {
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
