import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { placeOf } from "./lib/chatUploadPlaces";
import { arrivedText, sayArrived } from "./lib/chatUploadPosts";
import { decryptSecret } from "./lib/crypto";
import { signingSecretOf } from "./lib/slackApp";
import { emailOf, fileInfo, readSlackFile, type SlackFile } from "./lib/slackApi";
import { slackSigned } from "./lib/slackSignature";
import { cancelUploadOf, copyIntoUpload, finishReady, startUploadAs } from "./storage";

/**
 * # Videos sent to the Slack app
 *
 * Someone drops a video or a recording into a direct message with the team's Slack app, or
 * into a message that mentions it. Slack keeps the file (up to 1 GB, Slack's own limit) and
 * lets the app fetch it with its bot token. The file is copied from Slack into the team's
 * bucket a part at a time, as that person's upload: it joins the Library, the upload
 * automations start, and the thread hears it arrived. Other files (images, documents) are
 * left to the agent. Bigger files, or from other chat apps, go through the upload page
 * (chatUploads.ts).
 *
 * Only people the team knows from Slack count: matched by email, or linked by hand.
 */

const COPIED_TYPES = /^(video|audio)\//;

/** The message in a Slack event that shares files with the app, or null. */
export function sharedFiles(body: string): {
  slackTeamId: string;
  slackUserId: string;
  channel: string;
  threadTs: string;
  files: unknown[];
} | null {
  try {
    const parsed = JSON.parse(body) as {
      type?: string;
      team_id?: string;
      event?: {
        type?: string;
        subtype?: string;
        channel_type?: string;
        user?: string;
        bot_id?: string;
        channel?: string;
        ts?: string;
        thread_ts?: string;
        files?: unknown[];
      };
    };
    const event = parsed.event;
    if (parsed.type !== "event_callback" || !parsed.team_id || !event) return null;
    if (event.bot_id || !event.user || !event.channel || !event.ts) return null;
    if (!Array.isArray(event.files) || event.files.length === 0) return null;
    if (event.subtype && event.subtype !== "file_share") return null;
    // A direct message to the app, or a message anywhere that mentions it (Slack sends
    // that one as app_mention too; only that copy is taken, so nothing is copied twice).
    const forUs =
      event.type === "app_mention" || (event.type === "message" && event.channel_type === "im");
    if (!forUs) return null;
    return {
      slackTeamId: parsed.team_id,
      slackUserId: event.user,
      channel: event.channel,
      threadTs: event.thread_ts ?? event.ts,
      files: event.files.slice(0, 10),
    };
  } catch {
    return null;
  }
}

/**
 * Takes a Slack event passed on from /api/slack/events. Checked with the workspace's own
 * signing secret. Answers at once; each file is copied on its own afterwards.
 */
export const takeEvent = internalAction({
  args: { body: v.string(), timestamp: v.string(), signature: v.string(), now: v.number() },
  returns: v.number(),
  handler: async (ctx, args): Promise<number> => {
    const shared = sharedFiles(args.body);
    if (!shared) return 200;
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.slack.bySlackTeam,
      { slackTeamId: shared.slackTeamId },
    );
    if (!connection) return 404;
    const secret = await signingSecretOf(connection);
    if (!(await slackSigned(secret, args))) return 401;
    const media = shared.files
      .map(readSlackFile)
      .filter((file): file is SlackFile => !!file && !file.external)
      // Events can carry only the id; the type is checked once the rest is read.
      .filter((file) => !file.mimetype || COPIED_TYPES.test(file.mimetype));
    if (media.length === 0) return 200;

    const token = await decryptSecret(connection.botTokenCipher);
    const userId = await memberFor(ctx, connection, shared.slackUserId, token);
    // Someone the team does not know: the agent tells them how to be known.
    if (!userId) return 200;
    for (const file of media) {
      const claimed = await ctx.runMutation(internal.slackFiles.claim, {
        slackTeamId: shared.slackTeamId,
        fileId: file.id,
        organizationId: connection.organizationId,
      });
      if (!claimed) continue;
      await ctx.scheduler.runAfter(0, internal.slackFiles.copy, {
        organizationId: connection.organizationId,
        userId,
        fileId: file.id,
        chatRef: `slack:${shared.channel}:${shared.threadTs}`,
      });
    }
    return 200;
  },
});

/** The member a Slack user is on the connected team, as the agent finds them. */
async function memberFor(
  ctx: ActionCtx,
  connection: Doc<"slackConnections">,
  slackUserId: string,
  token: string,
): Promise<string | null> {
  const team = await ctx.runQuery(components.betterAuth.members.contactsFor, {
    organizationId: connection.organizationId,
  });
  const known: Doc<"slackPeople"> | null = await ctx.runQuery(internal.slack.knownPerson, {
    slackTeamId: connection.slackTeamId,
    slackUserId,
  });
  if (known && known.organizationId === connection.organizationId) {
    const member = team.members.find((one) => one.userId === known.userId);
    if (member) return member.userId;
  }
  const email = await emailOf(token, slackUserId);
  if (!email) return null;
  return team.members.find((one) => one.email.toLowerCase() === email)?.userId ?? null;
}

/** Marks a Slack file as being copied; false when it already was (Slack sent it again). */
export const claim = internalMutation({
  args: { slackTeamId: v.string(), fileId: v.string(), organizationId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const earlier = await ctx.db
      .query("slackFileCopies")
      .withIndex("by_file", (q) => q.eq("slackTeamId", args.slackTeamId).eq("fileId", args.fileId))
      .first();
    if (earlier) return false;
    await ctx.db.insert("slackFileCopies", { ...args, at: Date.now() });
    return true;
  },
});

export const copied = internalMutation({
  args: { slackTeamId: v.string(), fileId: v.string(), uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("slackFileCopies")
      .withIndex("by_file", (q) => q.eq("slackTeamId", args.slackTeamId).eq("fileId", args.fileId))
      .first();
    if (row) await ctx.db.patch(row._id, { uploadId: args.uploadId });
    const upload = await ctx.db.get(args.uploadId);
    if (upload) await finishReady(ctx, upload);
  },
});

export const uploadById = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => await ctx.db.get(args.uploadId),
});

/** What the thread is told once a file is in: its name and where it is in the Library. */
export const arrival = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload) return null;
    const item = await ctx.db
      .query("libraryItems")
      .withIndex("by_upload", (q) => q.eq("uploadId", args.uploadId))
      .first();
    return {
      fileName: upload.fileName,
      shortId: item?.shortId ?? null,
      libraryPath: item ? `/library/${item._id}` : null,
    };
  },
});

/** Copies one Slack file into the team's bucket, then says so in the thread. */
export const copy = internalAction({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    fileId: v.string(),
    chatRef: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const place = placeOf(args.chatRef);
    const connection: Doc<"slackConnections"> | null = await ctx.runQuery(
      internal.chatAlertPresses.slackConnectionOf,
      { organizationId: args.organizationId },
    );
    if (!connection || place?.app !== "slack") return null;
    const say = (text: string) =>
      sayArrived(ctx, { organizationId: args.organizationId, place, text });
    const token = await decryptSecret(connection.botTokenCipher);
    const file = await fileInfo(token, args.fileId);
    if (!file?.download || !COPIED_TYPES.test(file.mimetype)) return null;

    let uploadId: Id<"uploads"> | null = null;
    try {
      const started = await startUploadAs(ctx, {
        organizationId: args.organizationId,
        userId: args.userId,
        fileName: file.name,
        contentType: file.mimetype,
        size: Math.max(file.size, 1),
        source: "slack",
        inParts: true,
      });
      uploadId = started.uploadId;
      const response = await fetch(file.download, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(9 * 60_000),
      });
      if (!response.ok || !response.body) {
        throw new ConvexError({
          code: "slack_refused",
          message: "Slack did not hand the file over. The app may need the files:read permission.",
        });
      }
      const upload: Doc<"uploads"> | null = await ctx.runQuery(internal.slackFiles.uploadById, {
        uploadId,
      });
      if (!upload) throw new ConvexError({ code: "not_found", message: "The upload went." });
      await copyIntoUpload(ctx, upload, response.body);
      await ctx.runMutation(internal.slackFiles.copied, {
        slackTeamId: connection.slackTeamId,
        fileId: file.id,
        uploadId,
      });
    } catch (caught) {
      if (uploadId) {
        const upload: Doc<"uploads"> | null = await ctx.runQuery(internal.slackFiles.uploadById, {
          uploadId,
        });
        if (upload) await cancelUploadOf(ctx, upload).catch(() => null);
      }
      const why =
        caught instanceof ConvexError && typeof caught.data?.message === "string"
          ? ` ${caught.data.message}`
          : "";
      await say(
        `${file.name} could not be saved to the Library.${why} Ask me for an upload page to send it another way.`,
      );
      return null;
    }

    const found = await ctx.runQuery(internal.slackFiles.arrival, { uploadId });
    const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
    if (found) {
      await say(
        arrivedText("slack", {
          fileName: found.fileName,
          shortId: found.shortId,
          libraryUrl: found.libraryPath && site ? `${site}${found.libraryPath}` : null,
        }),
      );
    }
    return null;
  },
});
