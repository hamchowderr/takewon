import { STOCK_CACHE_MS, type StockSite } from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { MANAGER_ROLES, requireMember } from "../lib/teamAuthz";
import { refreshBrollLike, usableAsBroll } from "../lib/broll";
import { encryptSecret } from "../lib/crypto";
import { getEdition } from "../lib/edition";
import { advance, bookAgentRetry } from "../lib/runner";
import { enqueueJob, pump } from "../lib/queue";
import { failStep } from "../lib/stepFail";
import { stepsByNode } from "../lib/runSteps";
import { type KeyState, builtInKey, keysRow, keyProblem, hitValidator } from "../lib/broll/stock";
import { MAX_LOOK_AT_ONCE, readLink, framesOf, type WorkVideo, loadStep } from "../lib/broll/work";
import { loadMatchFor, matchMoments, startLookingAt } from "../lib/broll/match";
import { chooseCutawaysFor, layCutaways } from "../lib/broll/choose";
import { reuseKnownWork } from "./sameFiles";

/**
 * B-Roll (automation-core broll.ts has the rules).
 *
 * The library side: every new video in the Content Library is looked at by the picture
 * model (CLIP, the toolkit's /v1/media/look) when the team keeps new files searchable,
 * so it can be found by what it shows. Short ones with small faces and little said are
 * marked as B-Roll; a person can say otherwise on the file.
 *
 * The run side, for an Add B-Roll step after "listen" (convex/lib/moments.ts):
 * - "match": the moments to cover come from Plan B-Roll's plan, or else every sentence
 *   that names something to show. Free stock is searched for the strongest of them.
 * - "look": one toolkit job turns the words and the stock stills into vectors, and one per
 *   video finds its camera cuts.
 * - choose (here): the library is searched with each moment's vector, stock is scored by
 *   its still, the cutaways are chosen, and one compose job per video lays them over
 *   ("lay", which the runner finishes like any job).
 */

function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

// --------------------------------------------------------------------------------------
// The library: looking at files

/** Looks at a new library video with the picture model. */
export const lookAt = internalAction({
  args: { itemId: v.id("libraryItems") },
  handler: async (ctx, args) => {
    const item = await ctx.runQuery(internal.library.libraryTranscripts.loadInternal, args);
    if (!item || item.kind !== "video") return;
    // The very same file brought in before has its look copied (sameFiles.ts), and
    // startLook then finds nothing to do.
    if (item.uploadId) await reuseKnownWork(ctx, item.uploadId);
    const url = await readLink(ctx, item);
    if (!url) return;
    await ctx.runMutation(internal.library.broll.startLook, { itemId: item._id, mediaUrl: url });
  },
});

/** How many times a file's look is tried in all when the toolkit is busy or out of reach. */
export const LOOK_TRIES = 3;
/** The wait before the first try again; each later one waits four times as long. */
export const LOOK_RETRY_MS = 2 * 60 * 1000;

/** Queues the picture model's look at one file. False when there is nothing to do. */
export const startLook = internalMutation({
  args: { itemId: v.id("libraryItems"), mediaUrl: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.itemId);
    // Looked at once: a file does not change, so a second look would find the same.
    if (!item || item.kind !== "video" || item.look?.status === "working") return false;
    if (item.look?.status === "ready") return false;
    const queued = await enqueueJob(ctx, {
      organizationId: item.organizationId,
      stepId: "media-look",
      input: { media_url: args.mediaUrl },
      createdBy: item.createdBy ?? "library",
    });
    if (!queued.ok) {
      await ctx.db.patch(item._id, {
        look: { status: "failed", error: queued.message, at: Date.now() },
      });
      return false;
    }
    await ctx.db.patch(queued.jobId, { libraryItemId: item._id });
    await ctx.db.patch(item._id, {
      look: {
        status: "working",
        jobId: queued.jobId,
        ...(item.look?.tries ? { tries: item.look.tries } : {}),
        at: Date.now(),
      },
    });
    await pump(ctx, item.organizationId);
    return true;
  },
});

/** Keeps what the picture model saw in a library file. Called when its job finishes. */
export const saveLook = internalMutation({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job?.libraryItemId) return;
    const item = await ctx.db.get(job.libraryItemId);
    // A newer look has started since; its answer is the one that counts.
    if (!item || item.look?.jobId !== job._id) return;
    const seen = job.status === "done" ? framesOf(job.result) : null;
    if (!seen || seen.frames.length === 0) {
      // A toolkit that was busy (transcribing a long recording, say) or out of reach may
      // take it a few minutes later: the look waits and tries again, a few times.
      const tries = item.look?.tries ?? 0;
      const again = job.status === "failed" && !job.permanent && tries + 1 < LOOK_TRIES;
      await ctx.db.patch(item._id, {
        look: {
          status: "failed",
          jobId: job._id,
          error: job.error ?? "The picture model's answer could not be read.",
          ...(again ? { tries: tries + 1 } : tries ? { tries } : {}),
          at: Date.now(),
        },
      });
      if (again) {
        await ctx.scheduler.runAfter(LOOK_RETRY_MS * 4 ** tries, internal.library.broll.lookAt, {
          itemId: item._id,
        });
      }
      return;
    }
    for (const old of await ctx.db
      .query("libraryFrames")
      .withIndex("by_item", (q) => q.eq("itemId", item._id))
      .take(500)) {
      await ctx.db.delete(old._id);
    }
    for (const frame of seen.frames) {
      await ctx.db.insert("libraryFrames", {
        organizationId: item.organizationId,
        itemId: item._id,
        ...frame,
      });
    }
    await ctx.db.patch(item._id, {
      look: { status: "ready", jobId: job._id, at: Date.now() },
    });
    await refreshBrollLike(ctx, item._id);
  },
});

/** Says whether a library file is B-Roll: "yes", "no", or "auto" to go by how it looks. */
export const setUse = mutation({
  args: {
    organizationId: v.string(),
    itemId: v.id("libraryItems"),
    use: v.union(v.literal("yes"), v.literal("no"), v.literal("auto")),
  },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const item = await ctx.db.get(args.itemId);
    if (!item || item.organizationId !== args.organizationId) fail("not_found", "File not found.");
    if (item.kind !== "video") fail("invalid_input", "Only videos can be used as B-Roll.");
    await ctx.db.patch(item._id, { broll: args.use === "auto" ? undefined : args.use });
  },
});

/**
 * Works out again, for every library video already looked at, whether it looks like
 * B-Roll: for when the rules change (`npx convex run library/broll:judgeAgain`). A few files at a
 * time, each read with its frames and words, then the next page is scheduled.
 */
export const judgeAgain = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({ judged: v.number(), done: v.boolean() }),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("libraryItems")
      .paginate({ cursor: args.cursor ?? null, numItems: 20 });
    let judged = 0;
    for (const item of page.page) {
      if (item.kind !== "video" || item.look?.status !== "ready") continue;
      await refreshBrollLike(ctx, item._id);
      judged++;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.library.broll.judgeAgain, {
        cursor: page.continueCursor,
      });
    }
    return { judged, done: page.isDone };
  },
});

export const lookTargets = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    const items = await ctx.db
      .query("libraryItems")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(2000);
    return items
      .filter((item) => item.kind === "video" && (!item.look || item.look.status === "failed"))
      .slice(0, MAX_LOOK_AT_ONCE);
  },
});

/** Has the picture model look at the library's videos it has not seen yet. Managers. */
export const lookThroughLibrary = action({
  args: { organizationId: v.string() },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    const items: Doc<"libraryItems">[] = await ctx.runQuery(
      internal.library.broll.lookTargets,
      args,
    );
    let sent = 0;
    for (const item of items) {
      const url = await readLink(ctx, item);
      if (!url) continue;
      if (
        await ctx.runMutation(internal.library.broll.startLook, { itemId: item._id, mediaUrl: url })
      ) {
        sent++;
      }
    }
    return sent;
  },
});

// --------------------------------------------------------------------------------------
// Stock keys

/** What Settings > B-Roll shows: where stock comes from and how far the library is. */
export const status = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { role } = await requireMember(ctx, args.organizationId);
    const row = await keysRow(ctx, args.organizationId);
    // The hosted app searches only the stock sites takewon has keys for; nobody adds one.
    const hosted = getEdition() === "hosted";
    const state = (site: StockSite): KeyState =>
      builtInKey(site) ? "built-in" : !hosted && row?.[site] ? "team" : "none";
    const items = await ctx.db
      .query("libraryItems")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(2000);
    const videos = items.filter((item) => item.kind === "video");
    return {
      keys: { pixabay: state("pixabay"), pexels: state("pexels") },
      hosted,
      manager: MANAGER_ROLES.includes(role),
      videos: videos.length,
      looked: videos.filter((item) => item.look?.status === "ready").length,
      looking: videos.filter((item) => item.look?.status === "working").length,
      broll: videos.filter(usableAsBroll).length,
    };
  },
});

export const authorizeKeys = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId, MANAGER_ROLES);
    return null;
  },
});

export const writeKeys = internalMutation({
  args: {
    organizationId: v.string(),
    pixabay: v.optional(v.union(v.string(), v.null())),
    pexels: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const row = await keysRow(ctx, args.organizationId);
    const next = {
      organizationId: args.organizationId,
      pixabay: args.pixabay === undefined ? row?.pixabay : (args.pixabay ?? undefined),
      pexels: args.pexels === undefined ? row?.pexels : (args.pexels ?? undefined),
      updatedAt: Date.now(),
    };
    if (row) await ctx.db.replace(row._id, next);
    else await ctx.db.insert("stockKeys", next);
  },
});

/** Saves (or, with an empty key, removes) the team's own stock key. Owners and admins. */
export const saveKey = action({
  args: {
    organizationId: v.string(),
    site: v.union(v.literal("pixabay"), v.literal("pexels")),
    key: v.string(),
  },
  returns: v.object({ ok: v.boolean(), detail: v.optional(v.string()) }),
  handler: async (ctx, args) => {
    await ctx.runQuery(internal.library.broll.authorizeKeys, {
      organizationId: args.organizationId,
    });
    const key = args.key.trim();
    if (key && getEdition() === "hosted") {
      return { ok: false, detail: "Stock keys are only for self-hosted copies of takewon." };
    }
    if (key) {
      const problem = await keyProblem(args.site, key);
      if (problem) return { ok: false, detail: problem };
    }
    await ctx.runMutation(internal.library.broll.writeKeys, {
      organizationId: args.organizationId,
      [args.site]: key ? await encryptSecret(key) : null,
    });
    return { ok: true };
  },
});

export const teamKeys = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const row = await keysRow(ctx, args.organizationId);
    return { pixabay: row?.pixabay ?? null, pexels: row?.pexels ?? null };
  },
});

// --------------------------------------------------------------------------------------
// Stock searches, kept a day

export const keptSearch = internalQuery({
  args: { site: v.union(v.literal("pixabay"), v.literal("pexels")), query: v.string() },
  handler: async (ctx, args) => {
    const found = await ctx.db
      .query("stockSearches")
      .withIndex("by_site_and_query", (q) => q.eq("site", args.site).eq("query", args.query))
      .first();
    return found && Date.now() - found.at < STOCK_CACHE_MS ? found.hits : null;
  },
});

export const keepSearch = internalMutation({
  args: {
    site: v.union(v.literal("pixabay"), v.literal("pexels")),
    query: v.string(),
    hits: v.array(hitValidator),
  },
  handler: async (ctx, args) => {
    const found = await ctx.db
      .query("stockSearches")
      .withIndex("by_site_and_query", (q) => q.eq("site", args.site).eq("query", args.query))
      .first();
    const row = { ...args, at: Date.now() };
    if (found) await ctx.db.replace(found._id, row);
    else await ctx.db.insert("stockSearches", row);
  },
});

// --------------------------------------------------------------------------------------
// A run: "match"

export const loadMatch = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: (ctx, args) => loadMatchFor(ctx, args),
});

export const match = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: (ctx, args) => matchMoments(ctx, args),
});

/**
 * Fails an Add B-Roll step with a plain reason, or, when the failure may pass, books
 * another try of the same stage while the step has tries left.
 */
export const stop = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    stage: v.union(v.literal("match"), v.literal("look")),
    error: v.string(),
    tryAgain: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const loaded = await loadStep(ctx, args.runStepId, args.stage);
    if (!loaded) return;
    if (args.tryAgain) {
      const ask = args.stage === "match" ? "match" : "choose";
      if (await bookAgentRetry(ctx, loaded.run, loaded.step, args.error, ask)) return;
    }
    await failStep(
      ctx,
      loaded.run,
      loaded.step,
      await stepsByNode(ctx, loaded.run._id),
      args.error,
    );
    await advance(ctx, loaded.run._id);
  },
});

/** Keeps the moments and stock found, and has the picture model look at them. */
export const startLooking = internalMutation({
  args: { runStepId: v.id("runSteps"), work: v.any() },
  handler: (ctx, args) => startLookingAt(ctx, args),
});

// --------------------------------------------------------------------------------------
// A run: choosing the cutaways

export const loadChoose = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const loaded = await loadStep(ctx, args.runStepId, "look");
    if (!loaded) return null;
    const [first, ...rest] = await Promise.all(loaded.step.jobIds.map((id) => ctx.db.get(id)));
    const work = (loaded.step.brollWork ?? []) as WorkVideo[];
    return {
      organizationId: loaded.run.organizationId,
      input: loaded.node.input,
      work,
      result: first?.status === "done" ? first.result : null,
      // A video whose cuts could not be found is laid over as before, without them.
      cuts: work.map((_, index) => {
        const job = rest[index];
        return job?.status === "done" ? cutsOf(job.result) : [];
      }),
    };
  },
});

/** The library files behind frames the vector search found, when usable as B-Roll. */
export const framesFound = internalQuery({
  args: { frameIds: v.array(v.id("libraryFrames")) },
  handler: async (ctx, args) => {
    const found = [];
    for (const frameId of args.frameIds) {
      const frame = await ctx.db.get(frameId);
      if (!frame) continue;
      const item = await ctx.db.get(frame.itemId);
      if (!item || !usableAsBroll(item)) continue;
      found.push({
        frameId,
        time: frame.time,
        item: {
          _id: item._id,
          shortId: item.shortId,
          title: item.title,
          key: item.key ?? null,
          url: item.url ?? null,
          ...(item.storedOn ? { storedOn: item.storedOn } : {}),
          duration: item.details?.duration ?? 0,
          organizationId: item.organizationId,
        },
      });
    }
    return found;
  },
});

/** The camera cuts in a look job's answer, in seconds. */
export function cutsOf(result: unknown): number[] {
  const media = (result as { media?: { cuts?: unknown } } | null)?.media;
  if (!media || !Array.isArray(media.cuts)) return [];
  return media.cuts
    .filter((cut): cut is number => typeof cut === "number" && Number.isFinite(cut) && cut > 0)
    .sort((a, b) => a - b);
}

export const choose = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: (ctx, args) => chooseCutawaysFor(ctx, args),
});

/** Queues the FFmpeg work that lays the chosen cutaways over each video. */
export const lay = internalMutation({
  args: { runStepId: v.id("runSteps"), results: v.any() },
  handler: (ctx, args) => layCutaways(ctx, args),
});
