import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { isMember, MANAGER_ROLES, requireMember, type TeamRole } from "../lib/teamAuthz";
import { latestOnTeam, spendLinkStart } from "../lib/connections";
import { decryptSecret, encryptSecret, randomHex } from "../lib/crypto";

import { pickRecordingFile, startOf } from "../lib/zoom";
import {
  appFor,
  oauthBase,
  apiBase,
  redirectUri,
  ready,
  settingsUrl,
  basicAuth,
  personalOf,
  wholeOf,
} from "../lib/zoomApp/app";
import { takeEventArgs, takeZoomEvent, type EventAnswer } from "../lib/zoomApp/events";
import { type StartOutcome, startImportArgs, startZoomImport } from "../lib/zoomApp/import";
import { pastMeetings, type PastRecording, type Mine } from "../lib/zoomApp/past";
import { type ZoomTokens } from "../lib/zoomApp/tokens";

/**
 * Zoom meetings, brought in by themselves. The dashboard has ONE Zoom app, set up once by
 * whoever runs it (ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET and ZOOM_WEBHOOK_SECRET). Each team
 * member who hosts meetings connects their own Zoom account from Settings. When Zoom
 * finishes a cloud recording it tells the dashboard (recording.completed), and the team's
 * toolkit streams the best file of it straight from Zoom into the team's folder. It then
 * becomes an upload like any other: it joins the library and starts the automations set
 * to run on an upload. Files never pass through this app, whatever their size.
 *
 * Optionally the dashboard has a SECOND, admin-managed Zoom app (ZOOM_ACCOUNT_CLIENT_ID,
 * ZOOM_ACCOUNT_CLIENT_SECRET and ZOOM_ACCOUNT_WEBHOOK_SECRET). Zoom only lets an
 * admin-managed app see a whole account's recordings, and only an account admin can add
 * one, so it sits beside the per-person app rather than replacing it. An admin connects
 * the whole Zoom account once and every host's recordings in it come to the team.
 */

/** What Settings shows about Zoom: the viewer's own account, the team's, and what came in. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    if (!(await isMember(ctx, args.organizationId))) return null;
    const { userId, role } = await requireMember(ctx, args.organizationId);
    const connections = await ctx.db
      .query("zoomConnections")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(100);
    const people = connections.filter((one) => !one.wholeAccount);
    const mine = people.find((one) => one.userId === userId) ?? null;
    const others = [];
    for (const one of people) {
      if (one.userId === userId) continue;
      const by = await ctx.runQuery(components.betterAuth.members.contact, { userId: one.userId });
      others.push({ zoomName: one.zoomName, memberName: by?.name ?? null });
    }
    const imports = await latestOnTeam(ctx, "zoomImports", args.organizationId, 20);
    const whole = connections.find((one) => one.wholeAccount) ?? null;
    const wholeBy = whole
      ? await ctx.runQuery(components.betterAuth.members.contact, { userId: whole.userId })
      : null;
    return {
      ready: ready(),
      accountReady: ready(true),
      // Owners and admins may connect the whole account; whoever connected it may remove it.
      canManage: MANAGER_ROLES.includes(role),
      wholeAccount: whole
        ? {
            zoomName: whole.zoomName,
            zoomEmail: whole.zoomEmail,
            connectedAt: whole.connectedAt,
            memberName: wholeBy?.name ?? null,
            mine: whole.userId === userId,
          }
        : null,
      me: mine
        ? {
            zoomName: mine.zoomName,
            zoomEmail: mine.zoomEmail,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
          }
        : null,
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

/** Starts a Zoom sign-in from Settings and returns the address to open. */
export const startLink = mutation({
  args: { organizationId: v.string(), wholeAccount: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, args) => {
    // Bringing in everyone's meetings is a team setting, so only its owners and admins.
    const { userId } = await requireMember(
      ctx,
      args.organizationId,
      args.wholeAccount ? MANAGER_ROLES : undefined,
    );
    if (!ready(args.wholeAccount)) {
      throw new ConvexError({
        code: "not_ready",
        message: args.wholeAccount
          ? "Connecting a whole Zoom account is not set up on this dashboard yet."
          : "Zoom is not set up on this dashboard yet.",
      });
    }
    const nonce = randomHex();
    await ctx.db.insert("zoomLinkStarts", {
      nonce,
      organizationId: args.organizationId,
      userId,
      ...(args.wholeAccount ? { wholeAccount: true } : {}),
      createdAt: Date.now(),
    });
    const url = new URL(`${oauthBase()}/oauth/authorize`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", appFor(args.wholeAccount).clientId);
    url.searchParams.set("redirect_uri", redirectUri());
    url.searchParams.set("state", nonce);
    return url.toString();
  },
});

/** Whether new recordings of the caller's Zoom come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const mine = await personalOf(ctx, args.organizationId, userId);
    if (!mine)
      throw new ConvexError({ code: "not_connected", message: "Connect your Zoom first." });
    await ctx.db.patch(mine._id, { autoImport: args.autoImport });
  },
});

/** Forgets the caller's Zoom on this team. Recordings already brought in stay. */
/**
 * Forgets the caller's Zoom on this team, or with wholeAccount the whole Zoom account
 * (the team's owners and admins, or whoever connected it). Recordings already brought in
 * stay.
 */
export const disconnect = mutation({
  args: { organizationId: v.string(), wholeAccount: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const { userId, role } = await requireMember(ctx, args.organizationId);
    const row = args.wholeAccount
      ? await wholeOf(ctx, args.organizationId)
      : await personalOf(ctx, args.organizationId, userId);
    if (!row) return;
    if (args.wholeAccount && row.userId !== userId && !MANAGER_ROLES.includes(role)) {
      throw new ConvexError({
        code: "forbidden",
        message: "Only a team owner or admin, or whoever connected it, can do this.",
      });
    }
    await ctx.db.delete(row._id);
    // Zoom is told too, so the app no longer has the account's sign-in.
    await ctx.scheduler.runAfter(0, internal.integrations.zoom.revoke, {
      tokenCipher: row.refreshTokenCipher,
      ...(row.wholeAccount ? { wholeAccount: true } : {}),
    });
  },
});

export const revoke = internalAction({
  args: { tokenCipher: v.string(), wholeAccount: v.optional(v.boolean()) },
  handler: async (_ctx, args) => {
    if (!ready(args.wholeAccount)) return;
    try {
      const token = await decryptSecret(args.tokenCipher);
      await fetch(`${oauthBase()}/oauth/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { authorization: basicAuth(args.wholeAccount) },
      });
    } catch {
      // Zoom forgets an unused sign-in after 90 days anyway.
    }
  },
});

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => {
    const row = await spendLinkStart(ctx, "zoomLinkStarts", args.nonce);
    return (
      row && {
        organizationId: row.organizationId,
        userId: row.userId,
        wholeAccount: row.wholeAccount ?? false,
      }
    );
  },
});

/** Saves a Zoom account a member connected. Returns how it went, for the Settings page. */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    zoomUserId: v.string(),
    zoomAccountId: v.string(),
    zoomEmail: v.string(),
    zoomName: v.string(),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    expiresAt: v.number(),
    wholeAccount: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
      userId: args.userId,
      organizationId: args.organizationId,
    });
    if (!role) return "not_member";
    if (args.wholeAccount) {
      if (!MANAGER_ROLES.includes(role as TeamRole)) return "not_manager";
      if (!args.zoomAccountId) return "refused";
      // A whole Zoom account belongs to one team, so each recording has one home.
      const elsewhere = await ctx.db
        .query("zoomConnections")
        .withIndex("by_zoom_account", (q) => q.eq("zoomAccountId", args.zoomAccountId))
        .take(50);
      if (elsewhere.some((one) => one.wholeAccount && one.organizationId !== args.organizationId))
        return "account_taken";
      const before = await wholeOf(ctx, args.organizationId);
      // One whole account per team: connecting again (or another account) replaces it.
      if (before) await ctx.db.delete(before._id);
      await ctx.db.insert("zoomConnections", {
        ...args,
        wholeAccount: true,
        connectedAt: Date.now(),
        autoImport: true,
      });
      return "account_connected";
    }
    // One Zoom account belongs to one team, so each recording has one home.
    const elsewhere = await ctx.db
      .query("zoomConnections")
      .withIndex("by_zoom_user", (q) => q.eq("zoomUserId", args.zoomUserId))
      .take(10);
    for (const one of elsewhere) {
      if (one.wholeAccount) continue;
      if (one.organizationId !== args.organizationId) return "taken";
      if (one.userId !== args.userId) return "taken_here";
    }
    const mine = await personalOf(ctx, args.organizationId, args.userId);
    const fields = {
      ...args,
      wholeAccount: undefined,
      connectedAt: Date.now(),
      autoImport: mine?.autoImport ?? true,
    };
    if (mine) await ctx.db.replace(mine._id, fields);
    else await ctx.db.insert("zoomConnections", fields);
    return "connected";
  },
});

/** Finishes a Zoom sign-in: trades the code for tokens, finds the account, saves it. */
export const finishLink = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    const start = await ctx.runMutation(internal.integrations.zoom.takeStart, {
      nonce: args.state,
    });
    if (!start) return settingsUrl("expired");
    if (!ready(start.wholeAccount)) return settingsUrl("not_ready");
    try {
      const tokenResponse = await fetch(`${oauthBase()}/oauth/token`, {
        method: "POST",
        headers: {
          authorization: basicAuth(start.wholeAccount),
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: args.code,
          redirect_uri: redirectUri(),
        }).toString(),
      });
      if (!tokenResponse.ok) return settingsUrl("refused");
      const token = (await tokenResponse.json()) as Partial<ZoomTokens>;
      if (!token.access_token || !token.refresh_token) return settingsUrl("refused");
      const meResponse = await fetch(`${apiBase()}/users/me`, {
        headers: { authorization: `Bearer ${token.access_token}` },
      });
      if (!meResponse.ok) return settingsUrl("refused");
      const me = (await meResponse.json()) as {
        id?: string;
        account_id?: string;
        email?: string;
        display_name?: string;
        first_name?: string;
        last_name?: string;
      };
      if (!me.id) return settingsUrl("refused");
      const name =
        me.display_name || [me.first_name, me.last_name].filter(Boolean).join(" ") || me.email;
      const result = await ctx.runMutation(internal.integrations.zoom.saveConnection, {
        organizationId: start.organizationId,
        userId: start.userId,
        zoomUserId: me.id,
        zoomAccountId: me.account_id ?? "",
        zoomEmail: me.email ?? "",
        zoomName: name || "Zoom account",
        accessTokenCipher: await encryptSecret(token.access_token),
        refreshTokenCipher: await encryptSecret(token.refresh_token),
        expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
        ...(start.wholeAccount ? { wholeAccount: true } : {}),
      });
      return settingsUrl(result);
    } catch {
      return settingsUrl("unreachable");
    }
  },
});

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("zoomConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const saveTokens = internalMutation({
  args: {
    connectionId: v.id("zoomConnections"),
    accessTokenCipher: v.string(),
    refreshTokenCipher: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, { connectionId, ...tokens }) => {
    if (await ctx.db.get(connectionId)) await ctx.db.patch(connectionId, tokens);
  },
});

export const importForJob = internalQuery({
  args: { zoomImportId: v.id("zoomImports") },
  handler: async (ctx, args) => await ctx.db.get(args.zoomImportId),
});

// Bringing a recording in.

/**
 * Starts bringing one recording in: records an upload that is on its way, and has the
 * toolkit stream the file from Zoom into the team's folder. A recording already brought
 * in, or on its way, is left alone; one that failed is tried again.
 */
export const startImport = internalMutation({
  args: startImportArgs,
  handler: (ctx, args): Promise<StartOutcome> => startZoomImport(ctx, args),
});

/**
 * Where past recordings are listed from, for the actions below: the team's whole Zoom
 * account when one is connected (it has everyone's), otherwise the caller's own Zoom.
 */
export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const row =
      (await wholeOf(ctx, args.organizationId)) ??
      (await personalOf(ctx, args.organizationId, userId));
    if (!row) throw new ConvexError({ code: "not_connected", message: "Connect your Zoom first." });
    const imports = await latestOnTeam(ctx, "zoomImports", args.organizationId, 500);
    return {
      connectionId: row._id,
      wholeAccount: row.wholeAccount ?? false,
      brought: imports.filter((one) => one.status !== "failed").map((one) => one.recordingFileId),
    };
  },
});

/** The caller's recent Zoom recordings, saying which have been brought in already. */
export const pastRecordings = action({
  args: { organizationId: v.string() },
  handler: async (ctx, args): Promise<PastRecording[]> => {
    const found: Mine = await ctx.runQuery(internal.integrations.zoom.mine, args);
    const meetings = await pastMeetings(ctx, found.connectionId, found.wholeAccount);
    const shown: PastRecording[] = [];
    for (const meeting of meetings) {
      const file = pickRecordingFile(meeting.recording_files);
      if (!meeting.uuid || !file) continue;
      shown.push({
        meetingUuid: meeting.uuid,
        topic: meeting.topic || "Zoom meeting",
        startTime: startOf(meeting, Date.now()),
        minutes: meeting.duration ?? null,
        size: file.size,
        brought: found.brought.includes(file.id),
      });
    }
    return shown;
  },
});

/** Brings in one of the caller's recent recordings, by the meeting Zoom listed. */
export const bringIn = action({
  args: { organizationId: v.string(), meetingUuid: v.string() },
  handler: async (ctx, args): Promise<StartOutcome> => {
    const found: Mine = await ctx.runQuery(internal.integrations.zoom.mine, {
      organizationId: args.organizationId,
    });
    // Looked up again rather than taken from the browser: Zoom's list is the truth.
    const meeting = (await pastMeetings(ctx, found.connectionId, found.wholeAccount)).find(
      (one) => one.uuid === args.meetingUuid,
    );
    const file = meeting ? pickRecordingFile(meeting.recording_files) : null;
    if (!meeting || !file) {
      throw new ConvexError({ code: "not_found", message: "Zoom no longer has that recording." });
    }
    const outcome = await ctx.runMutation(internal.integrations.zoom.startImport, {
      connectionId: found.connectionId,
      meeting: {
        uuid: meeting.uuid!,
        topic: meeting.topic || "Zoom meeting",
        startTime: startOf(meeting, Date.now()),
        file,
      },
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

// Zoom's events.

/** The connections a finished recording goes to: its host's own, or its whole account's. */
export const connectionsOf = internalQuery({
  args: { zoomUserId: v.string(), zoomAccountId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (args.zoomAccountId !== undefined) {
      const rows = await ctx.db
        .query("zoomConnections")
        .withIndex("by_zoom_account", (q) => q.eq("zoomAccountId", args.zoomAccountId!))
        .take(50);
      return rows.filter((one) => one.wholeAccount);
    }
    const rows = await ctx.db
      .query("zoomConnections")
      .withIndex("by_zoom_user", (q) => q.eq("zoomUserId", args.zoomUserId))
      .take(10);
    return rows.filter((one) => !one.wholeAccount);
  },
});

/** Someone removed one of the apps from their Zoom: forget what it connected. */
export const forgetZoomUser = internalMutation({
  args: { zoomUserId: v.string(), zoomAccountId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (args.zoomAccountId !== undefined) {
      const rows = await ctx.db
        .query("zoomConnections")
        .withIndex("by_zoom_account", (q) => q.eq("zoomAccountId", args.zoomAccountId!))
        .take(50);
      for (const row of rows) if (row.wholeAccount) await ctx.db.delete(row._id);
      return;
    }
    const rows = await ctx.db
      .query("zoomConnections")
      .withIndex("by_zoom_user", (q) => q.eq("zoomUserId", args.zoomUserId))
      .take(10);
    for (const row of rows) if (!row.wholeAccount) await ctx.db.delete(row._id);
  },
});

/**
 * One event from Zoom, checked against the app's secret token: the check Zoom makes when
 * the address is saved, a finished recording, or someone removing the app.
 */
export const takeEvent = internalAction({
  args: takeEventArgs,
  handler: (ctx, args): Promise<EventAnswer> => takeZoomEvent(ctx, args),
});
