import { sameSecret } from "../lib/hmac";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import {} from "../lib/microsoft";
import { type EventAnswer } from "../lib/microsoftGraph";

export const saveChannel = internalMutation({
  args: {
    connectionId: v.id("microsoftConnections"),
    teamId: v.string(),
    teamName: v.string(),
    channelId: v.string(),
    channelName: v.string(),
    driveId: v.string(),
    folderId: v.string(),
  },
  handler: async (ctx, args) => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) return;
    const watching = await ctx.db
      .query("microsoftChannels")
      .withIndex("by_connection", (q) => q.eq("connectionId", args.connectionId))
      .take(100);
    if (watching.some((one) => one.channelId === args.channelId)) return;
    await ctx.db.insert("microsoftChannels", {
      ...args,
      organizationId: connection.organizationId,
      since: Date.now(),
    });
  },
});

export const channelsOf = internalQuery({
  args: { connectionId: v.id("microsoftConnections") },
  handler: async (ctx, args) =>
    await ctx.db
      .query("microsoftChannels")
      .withIndex("by_connection", (q) => q.eq("connectionId", args.connectionId))
      .take(100),
});

export const watched = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("microsoftConnections").take(500),
});

export const bySubscription = internalQuery({
  args: { subscriptionId: v.string() },
  handler: async (ctx, args) =>
    await ctx.db
      .query("microsoftConnections")
      .withIndex("by_subscription", (q) => q.eq("subscriptionId", args.subscriptionId))
      .take(5),
});

/**
 * Change notices from Microsoft. Each names the watch it is for and carries the secret
 * the dashboard gave that watch; a notice that does not match is ignored. Notices say
 * only that something changed, so the Recordings folder is looked in.
 */
export const takeEvent = internalAction({
  args: { body: v.string() },
  handler: async (ctx, args): Promise<EventAnswer> => {
    let event: { value?: { subscriptionId?: string; clientState?: string }[] };
    try {
      event = JSON.parse(args.body);
    } catch {
      return { status: 400 };
    }
    const seen = new Set<string>();
    for (const notice of event.value ?? []) {
      if (!notice.subscriptionId || seen.has(notice.subscriptionId)) continue;
      seen.add(notice.subscriptionId);
      const rows = await ctx.runQuery(internal.integrations.microsoftEvents.bySubscription, {
        subscriptionId: notice.subscriptionId,
      });
      // The watch's own secret decides which connection it is, should two share an id.
      const row = rows.find(
        (one) => one.clientState && sameSecret(one.clientState, notice.clientState ?? ""),
      );
      if (!row) continue;
      await ctx.scheduler.runAfter(0, internal.integrations.microsoft.check, {
        connectionId: row._id,
      });
    }
    // Answered quickly whatever happened, so Microsoft does not send it again.
    return { status: 202 };
  },
});
