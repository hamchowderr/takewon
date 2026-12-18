// Page recordings: a storyboard take marked "Page recording" made into a video of a web
// page by the agent. Someone gives the page and, if they like, what to show and a saved
// sign-in; the recording waits its turn in recordingPool (one at a time), the agent server
// works out the clicks and records them (packages/agent/src/mastra/takewon/page-recording.ts),
// the toolkit turns the video into MP4, and it is kept in the team's folder like an upload
// and put into the take. The clicks are kept, so the take can be recorded again the same
// way after the page changes, with no AI.
//
// Saved sign-ins (recordingSignIns): a site someone signed in to once in a Firecrawl
// browser they drove themselves, kept as a Firecrawl profile that recordings open.

import { vOnCompleteArgs } from "@convex-dev/workpool";
import { uploadRef } from "@takewon/automation-core";
import { v } from "convex/values";

import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "../_generated/server";
import { requireMember } from "../lib/teamAuthz";
import { storageConnection } from "../lib/bucket";
import { addUploadToLibrary } from "../lib/library";
import { cleanPageUrl, isUnderWay, profileName, RECORDING_LIMITS } from "../lib/pageRecording";
import { walkStepValidator } from "../tables/validators";
import { fail, aspectOf } from "../lib/pageRecordingTakes/common";
import { makeArgs, makeRecording } from "../lib/pageRecordingTakes/make";
import { scriptAround, recordArgs, recordTake } from "../lib/pageRecordingTakes/record";
import {
  signInView,
  canUseSignIn,
  teamSignIns,
  askAgent,
  startSignInArgs,
  startSiteSignIn,
} from "../lib/pageRecordingTakes/signIns";

// ---------------------------------------------------------------------------------------
// Reading

const recordingView = v.object({
  _id: v.id("takeRecordings"),
  takeId: v.id("storyboardTakes"),
  url: v.string(),
  notes: v.string(),
  signInId: v.union(v.null(), v.id("recordingSignIns")),
  steps: v.array(walkStepValidator),
  status: v.union(
    v.literal("queued"),
    v.literal("finding"),
    v.literal("found"),
    v.literal("asking"),
    v.literal("recording"),
    v.literal("saving"),
    v.literal("done"),
    v.literal("failed"),
  ),
  problem: v.union(v.null(), v.string()),
  uploadId: v.union(v.null(), v.id("uploads")),
  durationMs: v.union(v.null(), v.number()),
  /** For a page the agent found by searching: a picture of it, and its title. */
  previewUrl: v.union(v.null(), v.string()),
  pageTitle: v.union(v.null(), v.string()),
  /** Where it is in the line: 1 for next. Only while it waits. */
  place: v.union(v.null(), v.number()),
  updatedAt: v.number(),
});

/** Every take's latest page recording on a storyboard. */
export const forStoryboard = query({
  args: { storyboardId: v.id("storyboards") },
  returns: v.array(recordingView),
  handler: async (ctx, args) => {
    const board = await ctx.db.get(args.storyboardId);
    if (!board) return [];
    await requireMember(ctx, board.organizationId);
    const rows = await ctx.db
      .query("takeRecordings")
      .withIndex("by_storyboard", (q) => q.eq("storyboardId", args.storyboardId))
      .take(500);
    // Recordings wait in one line for the whole dashboard; a place in it helps the wait.
    const waiting = rows.some((row) => row.status === "queued")
      ? await ctx.db
          .query("takeRecordings")
          .withIndex("by_organization", (q) => q.eq("organizationId", board.organizationId))
          .take(500)
      : [];
    const line = waiting
      .filter((row) => row.status === "queued")
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .map((row) => row._id);
    return await Promise.all(
      rows.map(async (row) => ({
        _id: row._id,
        takeId: row.takeId,
        url: row.url,
        notes: row.notes,
        signInId: row.signInId ?? null,
        steps: row.steps ?? [],
        status: row.status,
        problem: row.problem ?? null,
        uploadId: row.uploadId ?? null,
        durationMs: row.durationMs ?? null,
        previewUrl: row.previewId ? await ctx.storage.getUrl(row.previewId) : null,
        pageTitle: row.pageTitle ?? null,
        place: row.status === "queued" ? line.indexOf(row._id) + 1 || null : null,
        updatedAt: row.updatedAt,
      })),
    );
  },
});

// ---------------------------------------------------------------------------------------
// Recording a take

/**
 * Puts a take's page recording in line. `again` plays the clicks the last recording kept;
 * otherwise the agent works out new ones from the line, the page and the notes. With no
 * page address the agent finds the page itself and stops at "found", for the person to
 * check it; `again` then records it. `findAnother` searches again, leaving that page out.
 */
export const record = mutation({
  args: recordArgs,
  returns: v.id("takeRecordings"),
  handler: (ctx, args): Promise<Id<"takeRecordings">> => recordTake(ctx, args),
});

/** Everything making a recording needs, read in one go. */
export const forMaking = internalQuery({
  args: { recordingId: v.id("takeRecordings") },
  handler: async (ctx, args) => {
    const recording = await ctx.db.get(args.recordingId);
    if (!recording) return null;
    const take = await ctx.db.get(recording.takeId);
    const board = await ctx.db.get(recording.storyboardId);
    if (!take || !board) return null;
    // The take's number through the whole video, for the file's name.
    const chapters = await ctx.db
      .query("storyboardChapters")
      .withIndex("by_storyboard", (q) => q.eq("storyboardId", board._id))
      .take(100);
    const takes = await ctx.db
      .query("storyboardTakes")
      .withIndex("by_storyboard", (q) => q.eq("storyboardId", board._id))
      .take(500);
    const order = new Map(chapters.map((chapter) => [chapter._id, chapter.order]));
    takes.sort(
      (a, b) => (order.get(a.chapterId) ?? 0) - (order.get(b.chapterId) ?? 0) || a.order - b.order,
    );
    const signIn = recording.signInId ? await ctx.db.get(recording.signInId) : null;
    return {
      recording,
      line: take.line,
      number: takes.findIndex((one) => one._id === take._id) + 1,
      // The whole script, so a line like "his book" or "the docs" is read in its context.
      script: scriptAround(takes, take._id),
      aspect: aspectOf(board.aspect),
      // Only a sign-in the person who asked may use: their own, or one shared with the team.
      profile:
        signIn?.status === "saved" && canUseSignIn(signIn, recording.requestedBy)
          ? signIn.profile
          : null,
      connection: await storageConnection(ctx, recording.organizationId),
    };
  },
});

export const setStatus = internalMutation({
  args: {
    recordingId: v.id("takeRecordings"),
    status: v.union(v.literal("finding"), v.literal("recording"), v.literal("saving")),
    steps: v.optional(v.array(walkStepValidator)),
  },
  handler: async (ctx, args) => {
    const recording = await ctx.db.get(args.recordingId);
    if (!recording) return;
    await ctx.db.patch(recording._id, {
      status: args.status,
      updatedAt: Date.now(),
      ...(args.steps ? { steps: args.steps } : {}),
    });
  },
});

export const failed = internalMutation({
  args: { recordingId: v.id("takeRecordings"), problem: v.string() },
  handler: async (ctx, args) => {
    const recording = await ctx.db.get(args.recordingId);
    if (!recording || !isUnderWay(recording.status)) return;
    await ctx.db.patch(recording._id, {
      status: "failed",
      problem: args.problem.slice(0, 500),
      updatedAt: Date.now(),
    });
  },
});

/** Called by the pool when making a recording ended: one that crashed says so. */
export const ended = internalMutation({
  args: vOnCompleteArgs(v.object({ recordingId: v.id("takeRecordings") })),
  handler: async (ctx, { context, result }) => {
    if (result.kind === "success") return;
    const recording = await ctx.db.get(context.recordingId);
    if (!recording || !isUnderWay(recording.status)) return;
    await ctx.db.patch(recording._id, {
      status: "failed",
      problem:
        result.kind === "canceled"
          ? "The recording was stopped."
          : "The recording stopped part-way. Record it again.",
      updatedAt: Date.now(),
    });
  },
});

/** The page the agent found by searching, waiting for the person to check it. */
export const found = internalMutation({
  args: {
    recordingId: v.id("takeRecordings"),
    url: v.string(),
    title: v.string(),
    steps: v.array(walkStepValidator),
    previewId: v.union(v.null(), v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const recording = await ctx.db.get(args.recordingId);
    if (!recording || recording.status !== "finding") {
      if (args.previewId) await ctx.storage.delete(args.previewId);
      return;
    }
    await ctx.db.patch(recording._id, {
      status: "found",
      url: args.url,
      pageTitle: args.title || undefined,
      steps: args.steps,
      previewId: args.previewId ?? undefined,
      problem: undefined,
      site: undefined,
      updatedAt: Date.now(),
    });
  },
});

/** The agent cannot tell whose site the line is about: the take asks the person. */
export const asking = internalMutation({
  args: { recordingId: v.id("takeRecordings"), question: v.string() },
  handler: async (ctx, args) => {
    const recording = await ctx.db.get(args.recordingId);
    if (!recording || recording.status !== "finding") return;
    await ctx.db.patch(recording._id, {
      status: "asking",
      problem: args.question.slice(0, 500),
      updatedAt: Date.now(),
    });
  },
});

/** Keeps the finished video as one of the team's uploads and puts it into the take. */
export const saved = internalMutation({
  args: {
    recordingId: v.id("takeRecordings"),
    key: v.string(),
    fileName: v.string(),
    size: v.number(),
    durationMs: v.number(),
  },
  handler: async (ctx, args) => {
    const recording = await ctx.db.get(args.recordingId);
    if (!recording) return;
    const uploadId = await ctx.db.insert("uploads", {
      organizationId: recording.organizationId,
      key: args.key,
      fileName: args.fileName,
      contentType: "video/mp4",
      size: args.size,
      status: "ready",
      createdBy: recording.requestedBy,
      purpose: "recording",
    });
    const upload = (await ctx.db.get(uploadId))!;
    await addUploadToLibrary(ctx, upload);
    // Its length and picture size, read by the toolkit like any upload's.
    await ctx.scheduler.runAfter(0, internal.library.storage.readDetails, { uploadId });
    const take = await ctx.db.get(recording.takeId);
    if (take?.parts.includes("recording")) {
      await ctx.db.patch(take._id, { files: { ...take.files, recording: uploadRef(uploadId) } });
      await ctx.db.patch(take.storyboardId, { updatedAt: Date.now() });
    }
    if (recording.previewId) await ctx.storage.delete(recording.previewId);
    await ctx.db.patch(recording._id, {
      status: "done",
      problem: undefined,
      previewId: undefined,
      uploadId,
      durationMs: args.durationMs,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Makes one recording, from recordingPool: the agent server records the take and sends
 * the video into the bucket, the toolkit turns it into MP4, and the MP4 is kept in the
 * team's "Page Recordings" folder.
 */
export const make = internalAction({
  args: makeArgs,
  handler: (ctx, args): Promise<void> => makeRecording(ctx, args),
});

// ---------------------------------------------------------------------------------------
// Saved sign-ins

/**
 * The sign-ins a person may record with: their own, and the ones teammates shared with
 * the team. A teammate's own sign-in is never listed: it is theirs.
 */
export const signIns = query({
  args: { organizationId: v.string() },
  returns: v.array(signInView),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const rows = (await teamSignIns(ctx, args.organizationId)).filter((row) =>
      canUseSignIn(row, userId),
    );
    return rows
      .map((row) => ({
        _id: row._id,
        name: row.name,
        url: row.url,
        status: row.status,
        savedAt: row.savedAt ?? null,
        mine: row.createdBy === userId,
        shared: row.shared === true,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const addSignIn = internalMutation({
  args: {
    organizationId: v.string(),
    name: v.string(),
    url: v.string(),
    shared: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<{ signInId: Id<"recordingSignIns">; profile: string }> => {
    const { userId } = await requireMember(ctx, args.organizationId);
    const name = args.name.trim().replace(/\s+/g, " ");
    if (!name) return fail("invalid_input", "Give the sign-in a name, such as the site's.");
    if (name.length > RECORDING_LIMITS.signInName) {
      return fail("invalid_input", `Keep the name to ${RECORDING_LIMITS.signInName} letters.`);
    }
    const url = cleanPageUrl(args.url);
    if (!url)
      return fail("invalid_input", "Give the sign-in page's web address, starting https://.");
    const team = await teamSignIns(ctx, args.organizationId);
    if (team.filter((row) => row.createdBy === userId).length >= RECORDING_LIMITS.signIns) {
      return fail("limit", `You can keep up to ${RECORDING_LIMITS.signIns} sign-ins.`);
    }
    // Names are told apart among the sign-ins this person sees.
    const seen = team.filter((row) => canUseSignIn(row, userId));
    if (seen.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      return fail("exists", `There is already a sign-in called ${name}.`);
    }
    const signInId = await ctx.db.insert("recordingSignIns", {
      organizationId: args.organizationId,
      name,
      url,
      profile: "",
      status: "signing_in",
      createdBy: userId,
      shared: args.shared === true,
    });
    const profile = profileName(args.organizationId, signInId);
    await ctx.db.patch(signInId, { profile });
    return { signInId, profile };
  },
});

/** A sign-in its owner is changing: signing in to it again, or saving it. */
export const signInFor = internalQuery({
  args: { signInId: v.id("recordingSignIns") },
  handler: async (ctx, args) => {
    const signIn = await ctx.db.get(args.signInId);
    if (!signIn) return null;
    const { userId } = await requireMember(ctx, signIn.organizationId);
    if (signIn.createdBy !== userId) {
      return fail("forbidden", `Only the person who saved ${signIn.name} can change it.`);
    }
    return { signIn, userId };
  },
});

export const signInStarted = internalMutation({
  args: { signInId: v.id("recordingSignIns"), sessionId: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.signInId, { sessionId: args.sessionId });
  },
});

export const signInSaved = internalMutation({
  args: { signInId: v.id("recordingSignIns") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.signInId, {
      status: "saved",
      sessionId: undefined,
      savedAt: Date.now(),
    });
  },
});

/**
 * Opens a browser on a site for someone to sign in to, saving into the team's sign-in.
 * A new sign-in is made when no `signInId` is given; with one, its saved sign-in is done
 * again (after a password change, say). Answers the link they sign in from.
 */
export const startSignIn = action({
  args: startSignInArgs,
  returns: v.object({ signInId: v.id("recordingSignIns"), liveViewUrl: v.string() }),
  handler: (ctx, args): Promise<{ signInId: Id<"recordingSignIns">; liveViewUrl: string }> =>
    startSiteSignIn(ctx, args),
});

/** A new sign-in whose browser never opened. */
export const dropSignIn = internalMutation({
  args: { signInId: v.id("recordingSignIns") },
  handler: async (ctx, args) => {
    const signIn = await ctx.db.get(args.signInId);
    if (signIn?.status === "signing_in") await ctx.db.delete(signIn._id);
  },
});

/** Someone says they are signed in: the browser is closed, which is when it is saved. */
export const finishSignIn = action({
  args: { signInId: v.id("recordingSignIns") },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const found = await ctx.runQuery(internal.library.pageRecordings.signInFor, args);
    if (!found) return fail("not_found", "That saved sign-in is gone.");
    if (!found.signIn.sessionId) {
      return fail("invalid_input", "Open the sign-in browser first.");
    }
    await askAgent("/takewon/sign-in/finish", found.userId, { sessionId: found.signIn.sessionId });
    await ctx.runMutation(internal.library.pageRecordings.signInSaved, args);
    return null;
  },
});

/** Its owner shares a sign-in with the team, as a team account, or stops sharing it. */
export const shareSignIn = mutation({
  args: { signInId: v.id("recordingSignIns"), shared: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const signIn = await ctx.db.get(args.signInId);
    if (!signIn) return fail("not_found", "That saved sign-in is gone.");
    const { userId } = await requireMember(ctx, signIn.organizationId);
    if (signIn.createdBy !== userId) {
      return fail("forbidden", `Only the person who saved ${signIn.name} can share it.`);
    }
    await ctx.db.patch(signIn._id, { shared: args.shared });
    return null;
  },
});

/** Its owner forgets a saved sign-in. Recordings that used it record without signing in. */
export const removeSignIn = mutation({
  args: { signInId: v.id("recordingSignIns") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const signIn = await ctx.db.get(args.signInId);
    if (!signIn) return null;
    const { userId } = await requireMember(ctx, signIn.organizationId);
    if (signIn.createdBy !== userId) {
      return fail("forbidden", `Only the person who saved ${signIn.name} can remove it.`);
    }
    const using = await ctx.db
      .query("takeRecordings")
      .withIndex("by_organization", (q) => q.eq("organizationId", signIn.organizationId))
      .take(500);
    for (const row of using) {
      if (row.signInId === signIn._id) await ctx.db.patch(row._id, { signInId: undefined });
    }
    await ctx.db.delete(signIn._id);
    return null;
  },
});

// Kept for the details read after a recording is saved (storage.readDetails reads them).
