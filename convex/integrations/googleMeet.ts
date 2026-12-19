import { sameFileIn } from "../lib/importJobs";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { backgroundPool } from "../lib/pools";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";

import {
  beginLink,
  latestOnTeam,
  myConnection,
  requireConnection,
  takeLinkStart,
  teamConnections,
} from "../lib/connections";
import {
  finishGoogleLink,
  googleAccountRefusal,
  googleConnectionArgs,
  googleTokenArgs,
  markGoogleSignInLost,
  saveGoogleTokens,
} from "../lib/googleLink";
import { googleAuthorizeUrl, googleReady, revokeGoogleToken } from "../lib/googleOAuth";
import { GOOGLE_MEET_SCOPES, grantedAll } from "../lib/googleMeet";

import { CHECK_WINDOW_MS, redirectUri, settingsUrl } from "../lib/googleMeetApp/app";
import {
  type FoundRecording,
  sharedSince,
  recordingsSince,
  asConvexError,
} from "../lib/googleMeetApp/drive";
import {
  type StartOutcome,
  startImportArgs,
  startGoogleMeetImport,
} from "../lib/googleMeetApp/import";
import {
  type BroughtOver,
  THUMBNAILS_MAX,
  thumbnailOf,
  type Standing,
  type PastRecording,
  broughtFiles,
  pastRecordingsArgs,
  listPastRecordings,
  bringInArgs,
  bringInRecordings,
} from "../lib/googleMeetApp/past";
import { accessTokenFor } from "../lib/googleMeetApp/tokens";

/**
 * Google Meet recordings, brought in by themselves. The dashboard has ONE Google Cloud
 * app, set up once by whoever runs it (GOOGLE_MEET_CLIENT_ID and GOOGLE_MEET_CLIENT_SECRET).
 * Each team member who organizes meetings connects their own Google account from Settings.
 * Meet saves a recording to the organizer's Drive; every few minutes the dashboard asks
 * Meet for recordings that have finished saving, and the team's toolkit streams each one
 * straight from Drive into the team's folder. It then becomes an upload like any other: it
 * joins the library and starts the automations set to run on an upload. Files never pass
 * through this app, whatever their size.
 *
 * Asking every few minutes, rather than having Google push events, keeps the setup to one
 * sign-in app: Google's push needs a Pub/Sub topic and subscriptions renewed each week.
 *
 * Past recordings are listed from Drive rather than from Meet: Meet forgets a meeting after
 * 30 days, while the recording stays in Drive (the "Meet Recordings" folder) for good.
 *
 * Nothing comes in twice: a recording already brought in (by anyone on the team) is left
 * alone, and so is one whose file is already in Uploads some other way, such as uploaded by
 * hand (the same size in bytes).
 */

/** What Settings shows about Google Meet: the viewer's account, the team's, what came in. */
export const forTeam = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const team = await teamConnections(
      ctx,
      "googleMeetConnections",
      args.organizationId,
      (one) => ({
        googleName: one.googleName,
      }),
    );
    if (!team) return null;
    const { mine, others } = team;
    const imports = await latestOnTeam(ctx, "googleMeetImports", args.organizationId, 20);
    return {
      ready: googleReady(),
      me: mine
        ? {
            googleName: mine.googleName,
            googleEmail: mine.googleEmail,
            connectedAt: mine.connectedAt,
            autoImport: mine.autoImport,
            includeShared: mine.sharedFrom !== undefined,
            signInLost: mine.signInLostAt !== undefined,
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

/** Starts a Google sign-in from Settings and returns the address to open. */
export const startLink = mutation({
  args: { organizationId: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const nonce = await beginLink(ctx, "googleMeetLinkStarts", args.organizationId, {
      name: "Google Meet",
      ready: googleReady(),
    });
    return googleAuthorizeUrl(GOOGLE_MEET_SCOPES, nonce, redirectUri());
  },
});

/** Whether new recordings of the caller's meetings come in by themselves. */
export const setAutoImport = mutation({
  args: { organizationId: v.string(), autoImport: v.boolean() },
  handler: async (ctx, args) => {
    const mine = await requireConnection(ctx, "googleMeetConnections", args.organizationId);
    // Switched back on: from now, not every recording made while it was off.
    await ctx.db.patch(mine._id, {
      autoImport: args.autoImport,
      ...(args.autoImport && !mine.autoImport ? { watchFrom: Date.now() } : {}),
    });
  },
});

/** Whether recordings other people share with the caller come in by themselves too. */
export const setIncludeShared = mutation({
  args: { organizationId: v.string(), includeShared: v.boolean() },
  handler: async (ctx, args) => {
    const mine = await requireConnection(ctx, "googleMeetConnections", args.organizationId);
    // From now on: switching it on does not pull in everything ever shared. Those are
    // in "Find recordings".
    await ctx.db.patch(mine._id, {
      sharedFrom: args.includeShared ? (mine.sharedFrom ?? Date.now()) : undefined,
    });
  },
});

/** Forgets the caller's Google account on this team. Recordings already brought in stay. */
export const disconnect = mutation({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const mine = await myConnection(ctx, "googleMeetConnections", args.organizationId);
    if (!mine) return;
    await ctx.db.delete(mine._id);
    // Google is told too, so the app no longer has the account's sign-in.
    await ctx.scheduler.runAfter(0, internal.integrations.googleMeet.revoke, {
      tokenCipher: mine.refreshTokenCipher,
    });
  },
});

export const revoke = internalAction({
  args: { tokenCipher: v.string() },
  handler: async (_ctx, args) => await revokeGoogleToken(args.tokenCipher),
});

// Signing in.

/** Uses up a started sign-in. Null when it is unknown or too old. */
export const takeStart = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, args) => await takeLinkStart(ctx, "googleMeetLinkStarts", args.nonce),
});

/** Saves a Google account a member connected. Returns how it went, for the Settings page. */
export const saveConnection = internalMutation({
  args: googleConnectionArgs,
  returns: v.string(),
  handler: async (ctx, args) => {
    const refusal = await googleAccountRefusal(ctx, "googleMeetConnections", args);
    if (refusal) return refusal;
    const mine = await ctx.db
      .query("googleMeetConnections")
      .withIndex("by_member", (q) =>
        q.eq("organizationId", args.organizationId).eq("userId", args.userId),
      )
      .unique();
    const now = Date.now();
    const fields = {
      ...args,
      connectedAt: now,
      autoImport: mine?.autoImport ?? true,
      // Recordings from meetings that end after connecting come in by themselves.
      watchFrom: mine?.watchFrom ?? now,
      // Connecting again keeps whether shared recordings come in.
      ...(mine?.sharedFrom !== undefined ? { sharedFrom: mine.sharedFrom } : {}),
    };
    if (mine) await ctx.db.replace(mine._id, fields);
    else await ctx.db.insert("googleMeetConnections", fields);
    return "connected";
  },
});

/** Finishes a Google sign-in: trades the code for tokens, finds the account, saves it. */
export const finishLink = internalAction({
  args: { code: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, args): Promise<string> =>
    await finishGoogleLink(ctx, {
      code: args.code,
      redirectUri: redirectUri(),
      granted: grantedAll,
      fallbackName: "Google account",
      take: () =>
        ctx.runMutation(internal.integrations.googleMeet.takeStart, { nonce: args.state }),
      save: (account) => ctx.runMutation(internal.integrations.googleMeet.saveConnection, account),
      settingsUrl,
    }),
});

// Tokens.

export const connection = internalQuery({
  args: { connectionId: v.id("googleMeetConnections") },
  handler: async (ctx, args) => await ctx.db.get(args.connectionId),
});

export const saveTokens = internalMutation({
  args: { connectionId: v.id("googleMeetConnections"), ...googleTokenArgs },
  handler: async (ctx, { connectionId, ...tokens }) =>
    await saveGoogleTokens(ctx, connectionId, tokens),
});

/** Google no longer accepts the account's sign-in: stop asking, and say so in Settings. */
export const markSignInLost = internalMutation({
  args: { connectionId: v.id("googleMeetConnections") },
  handler: async (ctx, args) => await markGoogleSignInLost(ctx, args.connectionId),
});

export const importForJob = internalQuery({
  args: { googleMeetImportId: v.id("googleMeetImports") },
  handler: async (ctx, args) => await ctx.db.get(args.googleMeetImportId),
});

// Bringing a recording in.

/**
 * Starts bringing one recording in: records an upload that is on its way, and has the
 * toolkit stream the file from Drive into the team's folder. A recording already brought
 * in, or on its way, is left alone; one that failed is tried again. One whose file is
 * already in Uploads is marked as such and not brought in again.
 */
export const startImport = internalMutation({
  args: startImportArgs,
  handler: (ctx, args): Promise<StartOutcome> => startGoogleMeetImport(ctx, args),
});

/** The connection a member made on a team, for the actions below. */
export const mine = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const row = await requireConnection(ctx, "googleMeetConnections", args.organizationId);
    return { connectionId: row._id };
  },
});

/**
 * Where each recording stands for the team: "new" to bring in, "brought" in already (or on
 * its way), or "duplicate" when its file is already in Uploads some other way.
 */
export const standing = internalQuery({
  args: {
    organizationId: v.string(),
    files: v.array(v.object({ driveFileId: v.string(), size: v.number() })),
  },
  handler: async (ctx, args): Promise<Standing[]> => {
    const out: Standing[] = [];
    for (const file of args.files) {
      const before = await ctx.db
        .query("googleMeetImports")
        .withIndex("by_file", (q) =>
          q.eq("organizationId", args.organizationId).eq("driveFileId", file.driveFileId),
        )
        .first();
      if (before && (before.status === "importing" || before.status === "done")) {
        out.push("brought");
      } else if (await sameFileIn(ctx, args.organizationId, file.size)) {
        out.push("duplicate");
      } else {
        out.push("new");
      }
    }
    return out;
  },
});

/**
 * Every Meet recording in the caller's Drive, newest first, saying which are in Uploads
 * already. Goes back as far as Drive does, not just Meet's 30 days. `complete` is false
 * when Drive had more than one scan reads (the oldest are then left out).
 */
export const pastRecordings = action({
  args: pastRecordingsArgs,
  handler: (ctx, args): Promise<{ recordings: PastRecording[]; complete: boolean }> =>
    listPastRecordings(ctx, args),
});

/**
 * Drive's pictures of some of the caller's recordings, to show in the list. A recording
 * without one (or that Drive will not show) has a null picture.
 */
export const thumbnails = action({
  args: { organizationId: v.string(), driveFileIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<{ driveFileId: string; picture: string | null }[]> => {
    const { connectionId } = await ctx.runQuery(internal.integrations.googleMeet.mine, {
      organizationId: args.organizationId,
    });
    const ids = [...new Set(args.driveFileIds)].slice(0, THUMBNAILS_MAX);
    let token: string;
    try {
      token = await accessTokenFor(ctx, connectionId);
    } catch (error) {
      throw asConvexError(error);
    }
    const out: { driveFileId: string; picture: string | null }[] = [];
    for (let at = 0; at < ids.length; at += 6) {
      const part = ids.slice(at, at + 6);
      const pictures = await Promise.all(part.map((id) => thumbnailOf(token, id)));
      part.forEach((driveFileId, index) => out.push({ driveFileId, picture: pictures[index] }));
    }
    return out;
  },
});

/**
 * Brings over the caller's Meet recordings picked in Settings, by their files in Drive.
 * Each is looked up again rather than taken from the browser: Google's answer is the
 * truth. They queue on the team's toolkit like any other job.
 */
export const bringIn = action({
  args: bringInArgs,
  handler: (ctx, args): Promise<BroughtOver> => bringInRecordings(ctx, args),
});

// Checking for new recordings, every few minutes.

/** Every connected account that brings recordings in by itself gets a check of its own. */
export const checkAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("googleMeetConnections").take(2000);
    for (const row of rows) {
      if (!row.autoImport || row.signInLostAt !== undefined) continue;
      // A few at a time (lib/pools.ts), so many accounts do not all ask Google at once.
      await backgroundPool.enqueueAction(ctx, internal.integrations.googleMeet.checkOne, {
        connectionId: row._id,
      });
    }
  },
});

export const toCheck = internalQuery({
  args: { connectionId: v.id("googleMeetConnections") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    if (!row || !row.autoImport || row.signInLostAt !== undefined) return null;
    return {
      watchFrom: row.watchFrom,
      sharedFrom: row.sharedFrom ?? null,
      seen: await broughtFiles(ctx, row.organizationId, { failed: true }),
    };
  },
});

/**
 * Asks Google about one account's meetings that ended recently, and brings in each
 * recording that has finished saving and is not in yet; with shared recordings switched
 * on, also those others shared that Meet saved since. Older ones stay for "Find
 * recordings".
 */
export const checkOne = internalAction({
  args: { connectionId: v.id("googleMeetConnections") },
  handler: async (ctx, args): Promise<number> => {
    const state = await ctx.runQuery(internal.integrations.googleMeet.toCheck, args);
    if (!state) return 0;
    let found: FoundRecording[];
    try {
      const token = await accessTokenFor(ctx, args.connectionId);
      found = await recordingsSince(token, Math.max(state.watchFrom, Date.now() - CHECK_WINDOW_MS));
      if (state.sharedFrom !== null) {
        found.push(
          ...(await sharedSince(token, Math.max(state.sharedFrom, Date.now() - CHECK_WINDOW_MS))),
        );
      }
    } catch {
      // A lost sign-in is marked on the account (Settings says so); anything else waits
      // for the next check.
      return 0;
    }
    let started = 0;
    for (const recording of found) {
      if (state.seen.includes(recording.driveFileId)) continue;
      const outcome = await ctx.runMutation(internal.integrations.googleMeet.startImport, {
        connectionId: args.connectionId,
        recording,
      });
      if (outcome === "started") started++;
    }
    return started;
  },
});
