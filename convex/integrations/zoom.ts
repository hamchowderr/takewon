import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
} from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import type { WithoutSystemFields } from "convex/server";
import { isMember, MANAGER_ROLES, requireMember, type TeamRole } from "../lib/teamAuthz";
import { latestOnTeam } from "../lib/connections";
import { getCaller } from "../lib/caller";
import { accessTokenOf, newestAccountOf } from "../lib/accountTokens";
import { type ZoomMe, zoomNameOf } from "../lib/linkProviders/zoom";
import { ZOOM, ZOOM_ACCOUNT } from "../lib/linkProviders/shared";

import { pickRecordingFile, startOf } from "../lib/zoom";
import { apiBase, ready, personalOf, wholeOf } from "../lib/zoomApp/app";
import { takeEventArgs, takeZoomEvent, type EventAnswer } from "../lib/zoomApp/events";
import { type StartOutcome, startImportArgs, startZoomImport } from "../lib/zoomApp/import";
import { pastMeetings, type PastRecording, type Mine } from "../lib/zoomApp/past";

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

/**
 * Puts the Zoom account the member just linked (Better Auth, provider "zoom", or
 * "zoom-account" for a whole account) on the team. Returns how it went, for Settings.
 */
export const attach = action({
  args: { organizationId: v.string(), wholeAccount: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> => {
    // Whether they are on the team (and may connect a whole account) is checked when the
    // connection is saved, which says so to Settings.
    const caller = await getCaller(ctx);
    if (!caller) throw new ConvexError({ code: "unauthenticated", message: "Sign in first." });
    const userId = caller._id;
    if (!ready(args.wholeAccount)) return "not_ready";
    const linked = await newestAccountOf(ctx, userId, args.wholeAccount ? ZOOM_ACCOUNT : ZOOM);
    if (!linked) return "refused";
    let me: ZoomMe | null;
    try {
      const response = await fetch(`${apiBase()}/users/me`, {
        headers: { authorization: `Bearer ${await accessTokenOf(ctx, linked._id)}` },
      });
      me = response.ok ? ((await response.json()) as ZoomMe) : null;
    } catch {
      return "unreachable";
    }
    if (!me?.id) return "unreachable";
    const saved = await ctx.runMutation(internal.integrations.zoom.saveConnection, {
      organizationId: args.organizationId,
      userId,
      authAccountId: linked._id,
      zoomUserId: me.id,
      zoomAccountId: me.account_id ?? "",
      zoomEmail: me.email ?? "",
      zoomName: zoomNameOf(me),
      ...(args.wholeAccount ? { wholeAccount: true } : {}),
    });
    if (!saved.kept) {
      await ctx.scheduler.runAfter(0, internal.integrations.zoom.letGoLater, {
        authAccountId: linked._id,
        ...(args.wholeAccount ? { wholeAccount: true } : {}),
      });
    }
    return saved.result;
  },
});

/** Lets go of a linked Zoom account once nothing uses it (see zoomAccount.letGo). */
export const letGoLater = internalAction({
  args: { authAccountId: v.string(), wholeAccount: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await ctx.runAction(internal.integrations.zoomAccount.letGo, args);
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
    await forgetZoom(ctx, row);
  },
});

/** Removes a Zoom connection; Zoom is told too, so the app no longer has its sign-in. */
export async function forgetZoom(ctx: MutationCtx, row: Doc<"zoomConnections">) {
  await ctx.db.delete(row._id);
  await letGo(ctx, row);
}

/** Lets go of a removed connection's linked account; `revoke` false when Zoom did it. */
async function letGo(ctx: MutationCtx, row: Doc<"zoomConnections">, revoke = true) {
  if (!row.authAccountId) return;
  await ctx.scheduler.runAfter(0, internal.integrations.zoomAccount.letGo, {
    authAccountId: row.authAccountId,
    ...(row.wholeAccount ? { wholeAccount: true } : {}),
    ...(revoke ? {} : { revoke: false }),
  });
}

/**
 * Saves a Zoom account a member connected. Returns how it went, for the Settings page,
 * and whether the linked account is kept. Lets go of an account it replaces.
 */
export const saveConnection = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    authAccountId: v.string(),
    zoomUserId: v.string(),
    zoomAccountId: v.string(),
    zoomEmail: v.string(),
    zoomName: v.string(),
    wholeAccount: v.optional(v.boolean()),
  },
  returns: v.object({ result: v.string(), kept: v.boolean() }),
  handler: async (ctx, args) => {
    const result = await saveZoom(ctx, args);
    return { result, kept: result === "connected" || result === "account_connected" };
  },
});

type ZoomFields = Omit<WithoutSystemFields<Doc<"zoomConnections">>, "connectedAt" | "autoImport">;

async function saveZoom(ctx: MutationCtx, args: ZoomFields): Promise<string> {
  const role = await ctx.runQuery(components.betterAuth.members.roleFor, {
    userId: args.userId,
    organizationId: args.organizationId,
  });
  if (!role) return "not_member";
  if (!args.wholeAccount) return await savePersonal(ctx, args);
  if (!MANAGER_ROLES.includes(role as TeamRole)) return "not_manager";
  return await saveWhole(ctx, args);
}

/** A whole Zoom account, connected by a team owner or admin. */
async function saveWhole(ctx: MutationCtx, args: ZoomFields): Promise<string> {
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
  if (before) {
    await ctx.db.delete(before._id);
    if (before.authAccountId !== args.authAccountId) await letGo(ctx, before);
  }
  await ctx.db.insert("zoomConnections", {
    ...args,
    wholeAccount: true,
    connectedAt: Date.now(),
    autoImport: true,
  });
  return "account_connected";
}

/** A member's own Zoom. */
async function savePersonal(ctx: MutationCtx, args: ZoomFields): Promise<string> {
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
  if (!mine) {
    await ctx.db.insert("zoomConnections", fields);
    return "connected";
  }
  await ctx.db.replace(mine._id, fields);
  if (mine.authAccountId !== args.authAccountId) await letGo(ctx, mine);
  return "connected";
}

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("zoomConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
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
      for (const row of rows) {
        if (!row.wholeAccount) continue;
        await ctx.db.delete(row._id);
        await letGo(ctx, row, false);
      }
      return;
    }
    const rows = await ctx.db
      .query("zoomConnections")
      .withIndex("by_zoom_user", (q) => q.eq("zoomUserId", args.zoomUserId))
      .take(10);
    for (const row of rows) {
      if (row.wholeAccount) continue;
      await ctx.db.delete(row._id);
      await letGo(ctx, row, false);
    }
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
