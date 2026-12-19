import {
  baseName,
  followFolder,
  followMoves,
  fileNameOfLink,
  isFolderKey,
  type BrandFileKey,
  teamFolder,
} from "@takewon/automation-core";
import { v } from "convex/values";
import { teamKitRows } from "../lib/brandKits";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { storageConnection } from "../lib/bucket";
import { finishedFiles } from "../lib/exports";
import { deliveryFolderOf } from "../lib/clients";
import { followLibraryKey } from "../lib/library";
import { outputNamesOf, outputPlatformsOf } from "../lib/outputs";
import { hasTriggerOf } from "../lib/triggers";
import {
  MAX_OBJECTS,
  RECENT_JOBS,
  RECENT_REVIEWS,
  RECENT_RUNS,
  RECENT_STEPS,
  brandUploads,
  creatorOf,
  followUploadRename,
} from "../lib/teamFiles";

/** What this app knows about the files at these keys: the upload behind each, if any. */
export const uploadsAt = internalQuery({
  args: { organizationId: v.string(), keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const used = await brandUploads(ctx, args.organizationId);
    const known: Record<
      string,
      {
        uploadId: Id<"uploads">;
        details: Doc<"uploads">["details"] | null;
        usedAs: BrandFileKey | null;
      }
    > = {};
    for (const key of args.keys) {
      const upload = await ctx.db
        .query("uploads")
        .withIndex("by_organization_and_key", (q) =>
          q.eq("organizationId", args.organizationId).eq("key", key),
        )
        .first();
      if (!upload) continue;
      known[key] = {
        uploadId: upload._id,
        details: upload.details ?? null,
        usedAs: used.get(upload._id) ?? null,
      };
    }
    return known;
  },
});

/** The platform each of these files was made for, by key, for the clips that have one. */
export const platformsAt = internalQuery({
  args: { organizationId: v.string(), keys: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, args) => {
    const found: Record<string, string> = {};
    for (const key of args.keys) {
      const item = await ctx.db
        .query("libraryItems")
        .withIndex("by_organization_and_key", (q) =>
          q.eq("organizationId", args.organizationId).eq("key", key),
        )
        .first();
      if (item?.platform) found[key] = item.platform;
    }
    return found;
  },
});

/** The keys among these that are the team's logo or one of its music tracks. */
export const brandFilesAmong = internalQuery({
  args: { organizationId: v.string(), keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const used = await brandUploads(ctx, args.organizationId);
    if (used.size === 0) return [];
    const wanted = new Set(args.keys);
    const found: string[] = [];
    for (const uploadId of used.keys()) {
      const id = ctx.db.normalizeId("uploads", uploadId);
      const upload = id ? await ctx.db.get(id) : null;
      if (upload && upload.organizationId === args.organizationId && wanted.has(upload.key)) {
        found.push(upload.key);
      }
    }
    return found;
  },
});

export const followRecords = internalMutation({
  args: {
    organizationId: v.string(),
    moves: v.array(
      v.object({ from: v.string(), to: v.union(v.null(), v.string()), etag: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    const automations = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(500);
    const watchers = automations.filter((automation) => hasTriggerOf(automation, "folder"));

    for (const { from, to, etag } of args.moves) {
      const uploads = await ctx.db
        .query("uploads")
        .withIndex("by_organization_and_key", (q) =>
          q.eq("organizationId", args.organizationId).eq("key", from),
        )
        .take(10);
      for (const upload of uploads) {
        if (to === null) await ctx.db.delete(upload._id);
        else {
          const renamed = baseName(to) !== baseName(from);
          await ctx.db.patch(upload._id, {
            key: to,
            ...(renamed ? { fileName: baseName(to) } : {}),
          });
          // Its library title follows, unless it was renamed there, and so does what was
          // made from it.
          if (renamed) await followUploadRename(ctx, upload, baseName(to));
        }
      }

      // The library follows the file too; a deleted file leaves it.
      await followLibraryKey(ctx, args.organizationId, from, to);

      // Details read for a file that did not come through this app go with it.
      const read = await ctx.db
        .query("bucketFiles")
        .withIndex("by_organization_and_key", (q) =>
          q.eq("organizationId", args.organizationId).eq("key", from),
        )
        .take(10);
      for (const row of read) {
        if (to === null) await ctx.db.delete(row._id);
        else await ctx.db.patch(row._id, { key: to, etag: etag || row.etag });
      }

      for (const watcher of watchers) {
        const seen = await ctx.db
          .query("watchedFiles")
          .withIndex("by_automation_and_key", (q) =>
            q.eq("automationId", watcher._id).eq("key", from),
          )
          .first();
        if (!seen) continue;
        await ctx.db.delete(seen._id);
        if (to === null) continue;
        const already = await ctx.db
          .query("watchedFiles")
          .withIndex("by_automation_and_key", (q) =>
            q.eq("automationId", watcher._id).eq("key", to),
          )
          .first();
        if (!already) {
          await ctx.db.insert("watchedFiles", { automationId: watcher._id, key: to, etag });
        }
      }
    }
  },
});

/**
 * Moves the plain links that name a file by its address: the outputs of recent jobs and
 * run steps (what Files under Recently Made and a run show), the clips in recent review rooms, a
 * brand file kept as an address, and
 * the folder a watched-folder automation looks in. A link to a deleted file leaves the
 * outputs. Only links to this bucket at its own address are followed; a signed link, or
 * one through an address the storage settings do not name, cannot be told apart from any
 * other address. A public address (the toolkit's S3_PUBLIC_URL) is followed once it is set.
 */
export const followLinks = internalMutation({
  args: {
    organizationId: v.string(),
    moves: v.array(v.object({ from: v.string(), to: v.union(v.null(), v.string()) })),
    folders: v.array(v.object({ from: v.string(), to: v.string() })),
  },
  handler: async (ctx, args) => {
    const connection = await storageConnection(ctx, args.organizationId);
    if (!connection?.storage?.endpoint) return;
    const storage = {
      endpoint: connection.storage.endpoint,
      bucket: connection.storage.bucket,
      ...(connection.storage.publicUrl ? { publicUrl: connection.storage.publicUrl } : {}),
      root: teamFolder(args.organizationId),
    };
    const moved = new Map(args.moves.map(({ from, to }) => [from, to]));
    const following: Following = { ctx, organizationId: args.organizationId, storage, moved };
    await followJobs(following);
    await followRuns(following);
    await followReviews(following);
    await followKits(following);
    if (args.folders.length > 0) await followFolders(ctx, args.organizationId, args.folders);
  },
});

type Following = {
  ctx: MutationCtx;
  organizationId: string;
  storage: Parameters<typeof followMoves>[0];
  moved: Map<string, string | null>;
};

/** The team's recent jobs: their files and results. */
async function followJobs({ ctx, organizationId, storage, moved }: Following) {
  const jobs = await ctx.db
    .query("jobs")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    .take(RECENT_JOBS);
  for (const job of jobs) {
    const outputs = followMoves(storage, job.outputs, moved);
    const result = followMoves(storage, job.result, moved);
    if (outputs !== job.outputs || result !== job.result) {
      await ctx.db.patch(job._id, { outputs, ...(result !== job.result ? { result } : {}) });
    }
  }
}

/** Recent runs: the file that started each, and what each step made. */
async function followRuns(following: Following) {
  const { ctx, organizationId } = following;
  // By run, newest first: run steps listed by status would put the finished ones, which
  // hold the files, behind every step still waiting or skipped.
  const runs = await ctx.db
    .query("runs")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    .take(RECENT_RUNS);
  let stepsSeen = 0;
  for (const run of runs) {
    if (stepsSeen >= RECENT_STEPS) break;
    stepsSeen += await followRun(following, run);
  }
}

/** One run's starting file and its steps' files; says how many steps it had. */
async function followRun({ ctx, storage, moved }: Following, run: Doc<"runs">) {
  // The file that started the run, so running it again finds the file.
  const trigger = followMoves(storage, run.trigger, moved);
  if (trigger !== run.trigger) await ctx.db.patch(run._id, { trigger });
  const steps = await ctx.db
    .query("runSteps")
    .withIndex("by_run", (q) => q.eq("runId", run._id))
    .take(200);
  for (const step of steps) {
    const outputs = followMoves(storage, step.outputs, moved);
    const branches = step.branches && followMoves(storage, step.branches, moved);
    if (outputs !== step.outputs || branches !== step.branches) {
      await ctx.db.patch(step._id, { outputs, ...(branches ? { branches } : {}) });
    }
  }
  return steps.length;
}

/** Review rooms: the link each version of a clip plays from. */
async function followReviews({ ctx, organizationId, storage, moved }: Following) {
  // Review rooms play each version of a clip from its link. A deleted file's version
  // stays, so the comments made on it keep their place.
  const reviews = await ctx.db
    .query("reviews")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .order("desc")
    .take(RECENT_REVIEWS);
  for (const review of reviews) {
    const clips = await ctx.db
      .query("reviewClips")
      .withIndex("by_review", (q) => q.eq("reviewId", review._id))
      .take(100);
    for (const clip of clips) {
      let changed = false;
      const versions = clip.versions.map((version) => {
        const url = followMoves(storage, version.url, moved);
        if (url === version.url) return version;
        changed = true;
        return { ...version, url };
      });
      if (changed) await ctx.db.patch(clip._id, { versions });
    }
  }
}

/** Brand kits. */
async function followKits({ ctx, organizationId, storage, moved }: Following) {
  // Brand kits follow too.
  for (const row of await teamKitRows(ctx, organizationId)) {
    // Never a list here, so a deleted file's address is left for the Brand page to show.
    const kit = followMoves(storage, row.kit, moved);
    if (kit !== row.kit) await ctx.db.patch(row._id, { kit });
  }
}

/** Watched folders on every trigger of every automation. */
async function followFolders(
  ctx: MutationCtx,
  organizationId: string,
  folders: { from: string; to: string }[],
) {
  const automations = await ctx.db
    .query("automations")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .take(500);
  for (const automation of automations) {
    // Every watched folder follows, the first trigger's and any other's.
    const moved = (trigger: Doc<"automations">["trigger"]) => {
      if (trigger.kind !== "folder") return trigger;
      const prefix = followFolder(trigger.prefix, folders);
      return prefix === trigger.prefix ? trigger : { ...trigger, prefix };
    };
    const trigger = moved(automation.trigger);
    const more = automation.moreTriggers?.map((each) => ({
      ...each,
      trigger: moved(each.trigger),
    }));
    const changed =
      trigger !== automation.trigger ||
      more?.some((each, index) => each.trigger !== automation.moreTriggers![index].trigger);
    if (changed) {
      await ctx.db.patch(automation._id, { trigger, ...(more ? { moreTriggers: more } : {}) });
    }
  }
}

export const teamsWithStorage = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const connections = await ctx.db.query("toolkitConnections").take(1000);
    return [...new Set(connections.filter((one) => one.storage).map((one) => one.organizationId))];
  },
});

/** Every file key the team's uploads point at (what `settleTeamFolder` brings in). */
export const uploadKeys = internalQuery({
  args: { organizationId: v.string() },
  returns: v.array(v.string()),
  handler: async (ctx, args) => {
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_organization_and_key", (q) => q.eq("organizationId", args.organizationId))
      .take(MAX_OBJECTS);
    return [...new Set(uploads.map((upload) => upload.key))].filter(
      (key) => key && !isFolderKey(key),
    );
  },
});

/** A finished run's last files with their readable names, for `keepFinished`. */
export const finishedOfRun = internalQuery({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    // A failed run keeps the files of the branches that finished (see `partly`).
    if (!run || (run.status !== "done" && !(run.status === "failed" && run.partly))) return null;
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    const names = outputNamesOf(run, steps);
    const platforms = outputPlatformsOf(run, steps);
    // The code each ad file carries, such as "h02_c01_15s_9x16"; a later step's code wins.
    const labels = new Map<string, string>();
    for (const step of steps) for (const one of step.labels ?? []) labels.set(one.url, one.label);
    const client = run.clientId ? await ctx.db.get(run.clientId) : null;
    return {
      organizationId: run.organizationId,
      automationName: run.automationName,
      deliveryFolder:
        client && client.organizationId === run.organizationId ? deliveryFolderOf(client) : null,
      creator:
        creatorOf(run) ??
        steps.flatMap((step) => step.cleaned ?? []).find((one) => one.creator)?.creator ??
        null,
      files: finishedFiles(run, steps)
        // A run picked up after it was partly done already kept what it finished then.
        .filter((link) => !(run.pickedUp && run.keptLinks?.includes(link)))
        .map((link) => ({
          link,
          name: names[link] ?? fileNameOfLink(link),
          label: labels.get(link) ?? null,
          platform: platforms[link] ?? null,
        })),
    };
  },
});
