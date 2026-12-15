import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { storageConnection } from "./lib/bucket";
import { dropboxName, sendFolderOf } from "./lib/dropbox";

/** After a run's files are kept: one send for each, when its automation is switched on. */
export const queueSends = internalMutation({
  args: { runId: v.id("runs"), keys: v.array(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run || run.status !== "done" || args.keys.length === 0) return;
    const automation = await ctx.db.get(run.automationId);
    const send = automation?.dropboxSend;
    if (!automation || !send) return;
    const target = await ctx.db.get(send.connectionId);
    if (!target || target.organizationId !== run.organizationId) return;
    // A run's files are sent once, even if they are kept again later.
    const before = await ctx.db
      .query("dropboxSends")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .first();
    if (before) return;
    const folder = sendFolderOf(send.folder, automation.name);
    for (const key of [...new Set(args.keys)].slice(0, 100)) {
      const name = dropboxName(key.split("/").pop() ?? "", "File");
      const sendId = await ctx.db.insert("dropboxSends", {
        organizationId: run.organizationId,
        connectionId: target._id,
        runId: run._id,
        automationName: automation.name,
        key,
        name,
        size: 0,
        folder,
        status: "sending",
        offset: 0,
        createdAt: Date.now(),
        ...(send.folder ? {} : { home: true }),
      });
      await ctx.scheduler.runAfter(0, internal.dropbox.sendOne, { sendId });
    }
  },
});

export const loadSend = internalQuery({
  args: { sendId: v.id("dropboxSends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.status !== "sending") return null;
    const row = await ctx.db.get(send.connectionId);
    const storage = await storageConnection(ctx, send.organizationId);
    return { send, row, storage };
  },
});

export const patchSend = internalMutation({
  args: {
    sendId: v.id("dropboxSends"),
    fields: v.object({
      size: v.optional(v.number()),
      offset: v.optional(v.number()),
      sessionId: v.optional(v.string()),
      status: v.optional(v.union(v.literal("sending"), v.literal("done"), v.literal("failed"))),
      dropboxPath: v.optional(v.string()),
      error: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { sendId, fields }) => {
    if (await ctx.db.get(sendId)) await ctx.db.patch(sendId, fields);
  },
});
