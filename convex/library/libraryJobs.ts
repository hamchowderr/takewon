import { readShortId } from "@takewon/automation-core";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, internalQuery } from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { type StoredOn } from "../lib/bucket";
import {} from "../lib/library";
import { startRun } from "../lib/runStart";
import { addRunFiles, fail, loadItem } from "../lib/libraryItems";

/** After a run's finished files are kept in the team's folder: adds them to the library. */
export const addFinished = internalMutation({
  args: {
    runId: v.id("runs"),
    kept: v.array(v.object({ link: v.string(), key: v.string() })),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return;
    await addRunFiles(ctx, run, new Map(args.kept.map(({ link, key }) => [link, key])));
    // Remembered so a later keep of the same run (after it is picked up) skips them.
    const keptLinks = [
      ...new Set([...(run.keptLinks ?? []), ...args.kept.map(({ link }) => link)]),
    ];
    await ctx.db.patch(run._id, { keptLinks, keepPending: undefined });
  },
});

/** A run with nothing to keep: its files are dealt with. */
export const keepEnded = internalMutation({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (run?.keepPending) await ctx.db.patch(run._id, { keepPending: undefined });
  },
});

/** Where the given library files are, for signing links. Members of the team only. */
export const locate = internalQuery({
  args: { organizationId: v.string(), itemIds: v.array(v.id("libraryItems")) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const found: {
      itemId: Id<"libraryItems">;
      key: string | null;
      url: string | null;
      storedOn?: StoredOn;
    }[] = [];
    for (const itemId of new Set(args.itemIds)) {
      const item = await ctx.db.get(itemId);
      if (!item || item.organizationId !== args.organizationId) continue;
      found.push({
        itemId,
        key: item.key ?? null,
        url: item.url ?? null,
        ...(item.storedOn ? { storedOn: item.storedOn } : {}),
      });
    }
    return found;
  },
});

/** Library files by short ID, for sharing in a chat app. Members of the team only. */
export const sharedByShortIds = internalQuery({
  args: { organizationId: v.string(), shortIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const found: {
      itemId: Id<"libraryItems">;
      shortId: string;
      title: string;
      kind: "video" | "audio" | "image" | "other";
      size: number | null;
    }[] = [];
    for (const raw of new Set(args.shortIds)) {
      const shortId = readShortId(raw);
      if (!shortId) continue;
      const item = await ctx.db
        .query("libraryItems")
        .withIndex("by_organization_and_shortId", (q) =>
          q.eq("organizationId", args.organizationId).eq("shortId", shortId),
        )
        .first();
      if (!item) continue;
      found.push({
        itemId: item._id,
        shortId: item.shortId,
        title: item.title,
        kind: item.kind,
        size: item.details?.filesize ?? null,
      });
    }
    return found;
  },
});

/** The automation and file to start a run with, checked against the caller's team. */
export const runTarget = internalQuery({
  args: { itemId: v.id("libraryItems"), automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const { item } = await loadItem(ctx, args.itemId);
    const automation = await ctx.db.get(args.automationId);
    if (!automation || automation.organizationId !== item.organizationId) {
      fail("not_found", "That automation is not on your team.");
    }
    return { item };
  },
});

export const startRunOn = internalMutation({
  args: {
    itemId: v.id("libraryItems"),
    automationId: v.id("automations"),
    fileUrl: v.string(),
  },
  returns: v.id("runs"),
  handler: async (ctx, args) => {
    const { item, userId } = await loadItem(ctx, args.itemId);
    const automation = await ctx.db.get(args.automationId);
    if (!automation || automation.organizationId !== item.organizationId) {
      fail("not_found", "That automation is not on your team.");
    }
    const started = await startRun(
      ctx,
      automation,
      "manual",
      {
        file_url: args.fileUrl,
        file_name: item.title,
        details: item.details ?? null,
        library_item: item._id,
        ...(item.uploadId ? { upload_id: item.uploadId } : {}),
      },
      userId,
    );
    if (!started.ok) fail("invalid_input", started.message);
    return started.runId;
  },
});
