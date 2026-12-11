import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import { action, internalAction, mutation, query } from "./_generated/server";
import { isMember, requireMember } from "./lib/authz";
import { decryptSecret } from "./lib/crypto";
import { type DriveItem, pickRecording, RENEW_WATCH_MS, WATCH_MS } from "./lib/microsoft";
import {
  GRACE_MS,
  type Mine,
  type PastRecording,
  type StartOutcome,
  accessTokenFor,
  channelRecordingsIn,
  eventsUrl,
  findMine,
  forgetChannels,
  graph,
  graphBase,
  itemKey,
  loginBase,
  mineFor,
  pastRecordingsOf,
  randomText,
  ready,
  recordingsIn,
  redirectUri,
  scopesFor,
  sharedRecordingsIn,
  tokens,
} from "./lib/microsoftGraph";

/** What Settings shows: the viewer's own account, the team's, and what came in. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { userId } = await requireMember(ctx, args.organizationId);
    const connections = await ctx.db
      .query("microsoftConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(50);
    const mine = connections.find((one) => one.userId === userId) ?? null;
    const others = [];
    for (const one of connections) {
      if (one.userId === userId) continue;
      const by = await ctx.runQuery(components.betterAuth.members.contact, { userId: one.userId });
      others.push({ msName: one.msName, memberName: by?.name ?? null });
    }
    const imports = await ctx.db
      .query("microsoftImports")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(20);
    return {
      ready: ready(),
      me: mine
        ? {
            msName: mine.msName,
            msEmail: mine.msEmail,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
            needsReconnect: mine.needsReconnect ?? false,
            includeShared: mine.includeShared ?? false,
            sharedGranted: mine.sharedGranted ?? false,
            channelsGranted: mine.channelsGranted ?? false,
          }
        : null,
      channels: mine
        ? (
            await ctx.db
              .query("microsoftChannels")
              .withIndex("by_connection", (q) => q.eq("connectionId", mine._id))
              .take(50)
          ).map((one) => ({
            _id: one._id,
            teamName: one.teamName,
            channelName: one.channelName,
            since: one.since,
          }))
        : [],
      others,
      imports: imports.map((one) => ({
        _id: one._id,
        topic: one.topic,
        startTime: one.startTime,
        status: one.status,
        error: one.error ?? null,
      })),
    };
  },
});

/**
 * Starts a Microsoft sign-in from Settings and returns the address to open. With shared,
 * it also asks to read files shared with the member, and switches those on once done.
 */
export const startLink = mutation({
  args: {
    organizationId: v.string(),
    shared: v.optional(v.boolean()),
    channels: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    if (!ready()) {
      throw new ConvexError({
        code: "not_ready",
        message: "Microsoft 365 is not set up on this dashboard yet.",
      });
    }
    const nonce = randomText();
    await ctx.db.insert("microsoftLinkStarts", {
      nonce,
      organizationId: args.organizationId,
      userId,
      createdAt: Date.now(),
      ...(args.shared ? { shared: true } : {}),
      ...(args.channels ? { channels: true } : {}),
    });
    // Someone who already allowed shared files or channels keeps that when they sign in again.
    const mine = await findMine(ctx, args.organizationId, userId);
    const url = new URL(`${loginBase()}/oauth2/v2.0/authorize`);
    url.searchParams.set("client_id", process.env.MICROSOFT_CLIENT_ID!);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", redirectUri());
    url.searchParams.set("response_mode", "query");
    url.searchParams.set(
      "scope",
      scopesFor({
        shared: args.shared || mine?.sharedGranted,
        channels: args.channels || mine?.channelsGranted,
      }),
    );
    url.searchParams.set("state", nonce);
    url.searchParams.set("prompt", "select_account");
    return url.toString();
  },
});

/** Whether new recordings of the caller's Microsoft account come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) {
      throw new ConvexError({
        code: "not_connected",
        message: "Connect your Microsoft account first.",
      });
    }
    // Switched back on: only recordings from now on come in by themselves.
    await ctx.db.patch(mine._id, {
      autoImport: args.autoImport,
      ...(args.autoImport && !mine.autoImport ? { connectedAt: Date.now() } : {}),
    });
  },
});

/**
 * Whether recordings of other people's meetings, shared with the caller, come in too.
 * Switching it on the first time needs Microsoft's say-so (startLink with shared).
 */
export const setIncludeShared = mutation({
  args: { organizationId: v.string(), includeShared: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) {
      throw new ConvexError({
        code: "not_connected",
        message: "Connect your Microsoft account first.",
      });
    }
    if (args.includeShared && !mine.sharedGranted) {
      throw new ConvexError({
        code: "needs_permission",
        message: "Microsoft needs to allow reading files shared with you first.",
      });
    }
    // Switched on: only recordings shared from now on come in by themselves.
    await ctx.db.patch(mine._id, {
      includeShared: args.includeShared,
      ...(args.includeShared && !mine.includeShared ? { sharedSince: Date.now() } : {}),
    });
    if (args.includeShared) {
      await ctx.scheduler.runAfter(0, internal.microsoft.check, { connectionId: mine._id });
    }
  },
});

/** Forgets the caller's Microsoft account on this team. Recordings brought in stay. */
export const disconnect = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    if (!mine) return;
    await forgetChannels(ctx, mine._id);
    await ctx.db.delete(mine._id);
    // Microsoft is asked to stop watching the OneDrive too.
    if (mine.subscriptionId) {
      await ctx.scheduler.runAfter(0, internal.microsoft.unwatch, {
        subscriptionId: mine.subscriptionId,
        refreshTokenCipher: mine.refreshTokenCipher,
      });
    }
  },
});

export const unwatch = internalAction({
  args: { subscriptionId: v.string(), refreshTokenCipher: v.string() },
  handler: async (_ctx, args) => {
    if (!ready()) return;
    try {
      const token = await tokens({
        grant_type: "refresh_token",
        refresh_token: await decryptSecret(args.refreshTokenCipher),
      });
      if (!token) return;
      await fetch(`${graphBase()}/subscriptions/${encodeURIComponent(args.subscriptionId)}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${token.access_token}` },
      });
    } catch {
      // A watch nobody renews ends by itself within 30 days.
    }
  },
});

/** The Teams teams the caller is in, each with its channels, to pick from in Settings. */
export const teamChannels = action({
  args: { organizationId: v.string() },
  handler: async (
    ctx,
    args,
  ): Promise<{ teamId: string; teamName: string; channels: { id: string; name: string }[] }[]> => {
    const found = await mineFor(ctx, args.organizationId);
    const token = await accessTokenFor(ctx, found._id);
    const teams = await graph(token, "/me/joinedTeams?$select=id,displayName");
    if (!teams.ok) {
      throw new ConvexError({
        code: "microsoft_refused",
        message: `Microsoft did not list your teams (HTTP ${teams.status}).`,
      });
    }
    const joined = ((await teams.json()) as { value?: { id?: string; displayName?: string }[] })
      .value;
    const listed = [];
    for (const team of (joined ?? []).slice(0, 50)) {
      if (!team.id) continue;
      const response = await graph(
        token,
        `/teams/${encodeURIComponent(team.id)}/channels?$select=id,displayName`,
      );
      if (!response.ok) continue;
      const channels = (
        (await response.json()) as {
          value?: { id?: string; displayName?: string }[];
        }
      ).value;
      listed.push({
        teamId: team.id,
        teamName: team.displayName || "Team",
        channels: (channels ?? [])
          .filter((one): one is { id: string; displayName?: string } => Boolean(one.id))
          .map((one) => ({ id: one.id, name: one.displayName || "Channel" })),
      });
    }
    return listed;
  },
});

/**
 * Starts bringing in the recordings of a channel's meetings. Only meetings recorded from
 * now on come in by themselves.
 */
export const watchChannel = action({
  args: {
    organizationId: v.string(),
    teamId: v.string(),
    teamName: v.string(),
    channelId: v.string(),
    channelName: v.string(),
  },
  handler: async (ctx, args): Promise<{ ok: true } | { ok: false; detail: string }> => {
    const found = await mineFor(ctx, args.organizationId);
    const token = await accessTokenFor(ctx, found._id);
    const response = await graph(
      token,
      `/teams/${encodeURIComponent(args.teamId)}/channels/${encodeURIComponent(args.channelId)}` +
        "/filesFolder",
    );
    if (!response.ok) {
      return {
        ok: false,
        detail: "Microsoft did not open that channel's files. Check you are still in the team.",
      };
    }
    const folder = (await response.json()) as DriveItem & {
      parentReference?: { driveId?: string };
    };
    const driveId = folder.parentReference?.driveId;
    if (!folder.id || !driveId) {
      return { ok: false, detail: "That channel has no files folder yet. Try again later." };
    }
    await ctx.runMutation(internal.microsoftEvents.saveChannel, {
      connectionId: found._id,
      teamId: args.teamId,
      teamName: args.teamName.slice(0, 200),
      channelId: args.channelId,
      channelName: args.channelName.slice(0, 200),
      driveId,
      folderId: folder.id,
    });
    return { ok: true };
  },
});

/** Stops bringing in a channel's recordings. Recordings already in Uploads stay. */
export const unwatchChannel = mutation({
  args: { organizationId: v.string(), channelRowId: v.id("microsoftChannels") },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await findMine(ctx, args.organizationId, userId);
    const row = await ctx.db.get(args.channelRowId);
    if (!mine || !row || row.connectionId !== mine._id) return;
    await ctx.db.delete(row._id);
  },
});

// Watching the OneDrive.

/**
 * Asks Microsoft to tell the dashboard when files in the member's OneDrive change, or
 * renews the watch it already has, then looks for new recordings.
 */
export const watch = internalAction({
  args: { connectionId: v.id("microsoftConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.microsoftLink.connection, args);
    if (!row) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    const until = new Date(Date.now() + WATCH_MS).toISOString();
    if (row.subscriptionId) {
      const renewed = await graph(
        token,
        `/subscriptions/${encodeURIComponent(row.subscriptionId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ expirationDateTime: until }),
        },
      );
      if (renewed.ok) {
        await ctx.runMutation(internal.microsoftLink.patchConnection, {
          connectionId: row._id,
          fields: { subscriptionExpiresAt: Date.parse(until) },
        });
      } else {
        await ctx.runMutation(internal.microsoftLink.patchConnection, {
          connectionId: row._id,
          fields: { subscriptionId: undefined, subscriptionExpiresAt: undefined },
        });
        row.subscriptionId = undefined;
      }
    }
    if (!row.subscriptionId) {
      const clientState = randomText();
      // Microsoft checks the address answers before it agrees (see http.ts).
      const made = await graph(token, "/subscriptions", {
        method: "POST",
        body: JSON.stringify({
          changeType: "updated",
          notificationUrl: eventsUrl(),
          resource: "/me/drive/root",
          expirationDateTime: until,
          clientState,
        }),
      });
      if (made.ok) {
        const subscription = (await made.json()) as { id?: string; expirationDateTime?: string };
        if (subscription.id) {
          await ctx.runMutation(internal.microsoftLink.patchConnection, {
            connectionId: row._id,
            fields: {
              subscriptionId: subscription.id,
              subscriptionExpiresAt: Date.parse(subscription.expirationDateTime ?? until),
              clientState,
            },
          });
        }
      }
      // Without a watch, the check every 15 minutes still brings recordings in.
    }
    await ctx.runAction(internal.microsoft.check, { connectionId: row._id });
  },
});

/**
 * Looks in the member's Recordings folder and brings in what is new since they connected,
 * and, when they switched it on, recordings of other people's meetings shared with them.
 */
export const check = internalAction({
  args: { connectionId: v.id("microsoftConnections") },
  handler: async (ctx, args) => {
    if (!ready()) return;
    const row = await ctx.runQuery(internal.microsoftLink.connection, args);
    if (!row || row.needsReconnect) return;
    const withShared = Boolean(row.includeShared && row.sharedGranted);
    const channels = row.channelsGranted
      ? await ctx.runQuery(internal.microsoftEvents.channelsOf, { connectionId: row._id })
      : [];
    if (!row.autoImport && !withShared && channels.length === 0) return;
    let token: string;
    try {
      token = await accessTokenFor(ctx, row._id);
    } catch {
      return;
    }
    const items = row.autoImport ? await recordingsIn(ctx, row, token).catch(() => null) : null;
    const shared = withShared ? await sharedRecordingsIn(token).catch(() => null) : null;
    await ctx.runMutation(internal.microsoftLink.patchConnection, {
      connectionId: row._id,
      fields: { lastCheckedAt: Date.now() },
    });
    const sharedSince = (row.sharedSince ?? Date.now()) - GRACE_MS;
    for (const { item, driveId } of shared ?? []) {
      if (Date.parse(item.createdDateTime ?? "") < sharedSince) continue;
      const picked = pickRecording(item, Date.now(), driveId);
      if (!picked) continue;
      await ctx.runMutation(internal.microsoftImport.startImport, {
        connectionId: row._id,
        recording: picked,
      });
    }
    for (const channel of channels) {
      const found = await channelRecordingsIn(token, channel).catch(() => null);
      for (const item of found ?? []) {
        if (Date.parse(item.createdDateTime ?? "") < channel.since - GRACE_MS) continue;
        const picked = pickRecording(item, Date.now(), channel.driveId);
        if (!picked) continue;
        await ctx.runMutation(internal.microsoftImport.startImport, {
          connectionId: row._id,
          recording: picked,
        });
      }
    }
    const since = row.connectedAt - GRACE_MS;
    for (const item of items ?? []) {
      if (Date.parse(item.createdDateTime ?? "") < since) continue;
      const picked = pickRecording(item, Date.now());
      if (!picked) continue;
      await ctx.runMutation(internal.microsoftImport.startImport, {
        connectionId: row._id,
        recording: picked,
      });
    }
  },
});

/**
 * Every 15 minutes: renews watches that are running out, and looks in each Recordings
 * folder in case a notice from Microsoft was lost.
 */
export const sweep = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!ready()) return;
    const rows = await ctx.runQuery(internal.microsoftEvents.watched, {});
    for (const row of rows) {
      if (row.needsReconnect) continue;
      const running =
        row.subscriptionId && (row.subscriptionExpiresAt ?? 0) - Date.now() > RENEW_WATCH_MS;
      if (!running)
        await ctx.scheduler.runAfter(0, internal.microsoft.watch, { connectionId: row._id });
      else if (row.autoImport || row.includeShared || row.channelsGranted) {
        await ctx.scheduler.runAfter(0, internal.microsoft.check, { connectionId: row._id });
      }
    }
  },
});

/** The caller's recent Teams recordings, saying which have been brought in already. */
export const pastRecordings = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<PastRecording[]> => {
    const found: Mine = await ctx.runQuery(internal.microsoftLink.mine, args);
    return (await pastRecordingsOf(ctx, found)).map((one) => ({
      itemId: one.itemId,
      ...(one.driveId ? { driveId: one.driveId } : {}),
      shared: Boolean(one.driveId),
      topic: one.topic,
      startTime: one.startTime,
      minutes: one.minutes,
      size: one.size,
      brought: found.brought.includes(itemKey(one.itemId, one.driveId)),
    }));
  },
});

/** Brings in one of the caller's recent recordings, by the file OneDrive listed. */
export const bringIn = action({
  args: { organizationId: v.string(), itemId: v.string(), driveId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<StartOutcome> => {
    const found: Mine = await ctx.runQuery(internal.microsoftLink.mine, {
      organizationId: args.organizationId,
    });
    // Looked up again rather than taken from the browser: OneDrive's list is the truth.
    const recording = (await pastRecordingsOf(ctx, found)).find(
      (one) => one.itemId === args.itemId && (one.driveId ?? "") === (args.driveId ?? ""),
    );
    if (!recording) {
      throw new ConvexError({
        code: "not_found",
        message: "OneDrive no longer has that recording.",
      });
    }
    const outcome = await ctx.runMutation(internal.microsoftImport.startImport, {
      connectionId: found.row._id,
      recording,
    });
    if (outcome === "no_toolkit") {
      throw new ConvexError({
        code: "no_toolkit",
        message: "Connect your toolkit first, so there is somewhere for recordings to go.",
      });
    }
    return outcome;
  },
});
