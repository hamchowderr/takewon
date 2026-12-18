import {
  type AutomationDraft,
  automationFileName,
  getNodeType,
  exportAutomation,
  MAX_AUTOMATION_FILE_CHARS,
  withinLength,
  platformGuideText,
  motionGuideText,
  nodeTypeIndex,
  readAutomationFile,
} from "@takewon/automation-core";
import { RUNS_AT_ONCE, startWaitingRuns } from "./lib/runLimit";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { getCaller } from "./lib/caller";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { isMember, requireMember } from "./lib/teamAuthz";

import { deleteVersions, recordVersion } from "./lib/versions";
import { deleteNotes, notesOf } from "./notes";
import { bucketForFile, presign, storageConnection } from "./lib/bucket";
import {
  edgeValidator,
  moreTriggersValidator,
  nodeValidator,
  operationValidator,
  triggerValidator,
} from "./tables/validators";
import { sameSecret } from "./lib/hmac";
import { HOOK_KEY_MS, hookTrigger, readHookCall } from "./lib/hooks";
import {
  dueSchedules,
  multiTriggerOf,
  scheduleTimesOf,
  teamEnabledWithTrigger,
  triggersOfKind,
} from "./lib/triggers";
import { startRun, startedForUpload } from "./lib/runStart";
import {
  READ_LINK_SECONDS,
  type Version,
  checked,
  fail,
  linkProblem,
  loadForMember,
  randomToken,
  versionOf,
  workingCopy,
} from "./lib/automationRules";
import {
  changeAutomation,
  createAutomation,
  knownTrigger,
  publishDraft,
  savedValidator,
  storeChanges,
  switchAutomation,
  withWorkingCopy,
  withoutReservedKeys,
} from "./lib/automationEdits";
import { describeAutomation, describedValidator } from "./automationsForAgent";
import { madeFollowOnValidator, makeFollowOn } from "./automationFollowOns";

/** A team's automations with the state of each one's latest run. */
export const list = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const automations = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(100);
    return await Promise.all(
      automations.map(async (automation) => {
        const lastRun = await ctx.db
          .query("runs")
          .withIndex("by_automation", (q) => q.eq("automationId", automation._id))
          .order("desc")
          .first();
        return {
          _id: automation._id,
          name: automation.name,
          enabled: automation.enabled,
          // True when there are changes that have not been published yet.
          hasDraft: automation.draft !== undefined,
          trigger: automation.trigger,
          // The other triggers, when it has more than one.
          moreTriggers: automation.moreTriggers?.map(({ trigger }) => trigger) ?? [],
          stepCount: automation.nodes.length,
          nodes: automation.nodes,
          edges: automation.edges,
          nextRunAt: automation.nextRunAt,
          // The latest change, published or still a draft.
          updatedAt: Math.max(automation.updatedAt, automation.draft?.updatedAt ?? 0),
          createdAt: automation._creationTime,
          clientId: automation.clientId ?? null,
          // The folder it sits in on the Automations page.
          folderId: automation.folderId ?? null,
          lastRun: lastRun
            ? { _id: lastRun._id, status: lastRun.status, startedAt: lastRun._creationTime }
            : null,
        };
      }),
    );
  },
});

export const get = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation) return null;
    // Someone who is not on the team sees the same as for a deleted automation.
    if (!(await isMember(ctx, automation.organizationId))) return null;
    const draft = automation.draft;
    return {
      _id: automation._id,
      // The version being worked on: the draft when there is one, else the live version.
      ...workingCopy(automation),
      enabled: automation.enabled,
      // The client it works for; null when it is for the team itself.
      clientId: automation.clientId ?? null,
      // "Brand: Me": whose own kit its runs use, when it is not for a client.
      brandUserId: automation.brandUserId ?? null,
      // The version triggers run, when the canvas is showing a draft of something else.
      // Null when what is above is the live version.
      live: draft ? versionOf(automation) : null,
      // When the draft began as an earlier version brought back, that version's number.
      restoredFrom: draft?.restoredFrom ?? null,
      // Team members need the full address to give to whatever calls it.
      hookToken: automation.hookToken,
      nextRunAt: automation.nextRunAt,
      updatedAt: automation.updatedAt,
      // How many of its runs go at once; null for no limit.
      runsAtOnce: automation.runsAtOnce ?? null,
    };
  },
});

export const create = mutation({
  args: { organizationId: v.string(), name: v.string(), starterId: v.optional(v.string()) },
  returns: v.id("automations"),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    return await createAutomation(ctx, args.organizationId, userId, args.name, args.starterId);
  },
});

/**
 * An automation as a file: its name, what starts it, its steps and their connections.
 * Settings that point at the team's own uploads are left out, and `notes` says so.
 */
export const exportFile = query({
  args: { automationId: v.id("automations") },
  returns: v.object({ fileName: v.string(), file: v.any(), notes: v.array(v.string()) }),
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    const { file, notes } = exportAutomation(
      automation as AutomationDraft,
      await notesOf(ctx, automation._id),
    );
    return { fileName: automationFileName(automation.name), file, notes };
  },
});

/**
 * Makes a new automation from the contents of an exported file. Nothing in the file is
 * trusted: it is checked and rebuilt, and the automation starts switched off. `notes`
 * says what was changed or left out on the way.
 */
export const importFile = mutation({
  args: { organizationId: v.string(), file: v.any() },
  returns: v.object({ automationId: v.id("automations"), notes: v.array(v.string()) }),
  handler: async (ctx, args) => {
    const { userId } = await requireMember(ctx, args.organizationId);
    if (JSON.stringify(args.file ?? null).length > MAX_AUTOMATION_FILE_CHARS) {
      fail("invalid_input", "This file is too large to be an automation.");
    }
    const read = readAutomationFile(args.file);
    if (!read.ok) fail("invalid_input", read.message);
    const automationId = await ctx.db.insert("automations", {
      organizationId: args.organizationId,
      enabled: false,
      ...versionOf(read.draft as Version),
      multiTrigger: multiTriggerOf(read.draft as Version),
      hookToken: randomToken(),
      nextRunAt: null,
      createdBy: userId,
      updatedAt: Date.now(),
    });
    await recordVersion(
      ctx,
      { _id: automationId, organizationId: args.organizationId },
      read.draft,
      { userId, source: "imported" },
    );
    for (const note of read.canvasNotes) {
      await ctx.db.insert("automationNotes", {
        organizationId: args.organizationId,
        automationId,
        ...note,
        createdBy: userId,
        updatedAt: Date.now(),
      });
    }
    return { automationId, notes: read.notes };
  },
});

/**
 * Saves the canvas. A half-built automation can be saved; it only has to be complete to
 * be switched on, run or published. While the automation is on, or once it has a draft,
 * what is saved is the draft: the live version keeps running until `publish`.
 */
export const save = mutation({
  args: {
    automationId: v.id("automations"),
    name: v.string(),
    trigger: triggerValidator,
    moreTriggers: v.optional(moreTriggersValidator),
    triggerStarts: v.optional(v.array(v.string())),
    nodes: v.array(nodeValidator),
    edges: v.array(edgeValidator),
  },
  returns: savedValidator,
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    const saved = await storeChanges(ctx, automation, args, userId);
    return { ...saved, links: await linkProblem(ctx, automation, checked(args)) };
  },
});

/**
 * Makes the draft the live version. An automation that is on stays on, so a draft that
 * could not run is refused and the live version carries on untouched.
 */
export const publish = mutation({
  args: { automationId: v.id("automations") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    await publishDraft(ctx, automation, userId);
    return null;
  },
});

/** Throws the draft away. The canvas goes back to the live version. */
export const discardDraft = mutation({
  args: { automationId: v.id("automations") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await loadForMember(ctx, args.automationId);
    await ctx.db.patch(args.automationId, { draft: undefined });
    return null;
  },
});

/**
 * An automation as text, with what is still missing. This is what the agent reads before
 * it changes anything; the node types it can use are NODE_TYPES in automation-core.
 */
export const describe = query({
  args: { automationId: v.id("automations") },
  returns: describedValidator,
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    return await describeAutomation(ctx, automation);
  },
});

/**
 * Makes changes to an automation, in order, and saves the result. All of them are made or
 * none: the first change that cannot be made is reported and nothing is saved. The canvas
 * makes the same changes locally before it saves, so both build the same way. Like `save`,
 * changes to an automation that is on go to its draft; `publish` makes them live.
 */
export const change = mutation({
  args: { automationId: v.id("automations"), operations: v.array(operationValidator) },
  returns: describedValidator,
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    return await changeAutomation(ctx, automation, userId, args.operations);
  },
});

export const setEnabled = mutation({
  args: { automationId: v.id("automations"), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    await switchAutomation(ctx, automation, args.enabled);
  },
});

/**
 * How many of its runs go at once. Runs started while that many are under way wait their
 * turn. Null takes the limit away; waiting runs then start.
 */
export const setRunsAtOnce = mutation({
  args: { automationId: v.id("automations"), runsAtOnce: v.union(v.null(), v.number()) },
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    const limit = args.runsAtOnce;
    if (limit !== null && !(RUNS_AT_ONCE as readonly number[]).includes(limit)) {
      fail("invalid_input", `Choose ${RUNS_AT_ONCE.join(", ")} runs at once, or no limit.`);
    }
    await ctx.db.patch(automation._id, { runsAtOnce: limit ?? undefined });
    // A higher limit, or none, lets runs waiting for their turn start.
    await startWaitingRuns(ctx, automation._id);
  },
});

/** Deletes the automation. Its past runs stay in the run history. */
export const remove = mutation({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args) => {
    await loadForMember(ctx, args.automationId);
    await deleteVersions(ctx, args.automationId);
    await deleteNotes(ctx, args.automationId);
    await ctx.db.delete(args.automationId);
  },
});

/**
 * Starts a run by hand, optionally on a file. Works whether or not the automation is on.
 * It runs what the canvas shows, so a draft can be tried before it is published; pass
 * `version: "live"` to run the published version instead.
 */
export const runNow = mutation({
  args: {
    automationId: v.id("automations"),
    fileUrl: v.optional(v.string()),
    // The upload the file is, when one was picked: what the run makes is then named after
    // it and joins the library as made from it.
    uploadId: v.optional(v.id("uploads")),
    version: v.optional(v.union(v.literal("draft"), v.literal("live"))),
    // With several triggers: which one's steps to run, as if it had started it. The first
    // when left out.
    triggerId: v.optional(v.string()),
  },
  returns: v.id("runs"),
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    const fileUrl = args.fileUrl?.trim();
    if (fileUrl && !/^https?:\/\//.test(fileUrl)) {
      fail("invalid_input", "The file address must start with http:// or https://.");
    }
    const version = args.version === "live" ? automation : withWorkingCopy(automation);
    const triggerId = knownTrigger(version, args.triggerId);
    const upload = args.uploadId ? await ctx.db.get(args.uploadId) : null;
    const picked =
      fileUrl && upload && upload.organizationId === automation.organizationId
        ? {
            file_name: upload.fileName,
            content_type: upload.contentType,
            size: upload.size,
            details: upload.details ?? null,
            upload_id: upload._id,
          }
        : {};
    const started = await startRun(
      ctx,
      version,
      "manual",
      fileUrl ? { file_url: fileUrl, ...picked } : {},
      userId,
      { triggerId },
    );
    if (!started.ok) fail("invalid_input", started.message);
    return started.runId;
  },
});

// Internal: the triggers that start runs with nobody logged in.

/**
 * Called from the webhook address. Says why when it cannot start a run. A call that sent
 * an Idempotency-Key it already sent in the last day answers with the run it started then.
 */
export const startFromHook = internalMutation({
  args: {
    automationId: v.string(),
    token: v.string(),
    body: v.any(),
    key: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("automations", args.automationId);
    const automation = id ? await ctx.db.get(id) : null;
    if (!automation) return { outcome: "not_found" as const };
    if (!sameSecret(args.token, automation.hookToken)) return { outcome: "forbidden" as const };
    const hook = triggersOfKind(automation, "webhook")[0];
    if (!automation.enabled || !hook) {
      return { outcome: "off" as const };
    }
    const now = Date.now();
    if (args.key !== undefined) {
      const earlier = await ctx.db
        .query("hookCalls")
        .withIndex("by_automation_and_key", (q) =>
          q.eq("automationId", automation._id).eq("key", args.key!),
        )
        .first();
      if (earlier && earlier.at > now - HOOK_KEY_MS) {
        return { outcome: "repeat" as const, runId: earlier.runId };
      }
      if (earlier) await ctx.db.delete(earlier._id);
    }
    const body = (args.body ?? {}) as Record<string, unknown>;
    const read = readHookCall(body);
    if (!read.ok) return { outcome: "invalid" as const, message: read.message };
    const started = await startRun(ctx, automation, "webhook", hookTrigger(read.call, body), null, {
      triggerId: hook.id,
      ...(read.call.callbackUrl ? { callbackUrl: read.call.callbackUrl } : {}),
    });
    if (!started.ok) return { outcome: "invalid" as const, message: started.message };
    if (args.key !== undefined) {
      await ctx.db.insert("hookCalls", {
        automationId: automation._id,
        key: args.key,
        runId: started.runId,
        at: now,
      });
    }
    return { outcome: "started" as const, runId: started.runId };
  },
});

/** Runs every minute: starts each schedule that has come due. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("automations")
      .withIndex("by_enabled_and_nextRunAt", (q) =>
        q.eq("enabled", true).gt("nextRunAt", 0).lte("nextRunAt", now),
      )
      .take(50);
    for (const automation of due) {
      const fired = dueSchedules(automation, now);
      // Each schedule that came due moves on to its next time; the others keep theirs.
      await ctx.db.patch(
        automation._id,
        scheduleTimesOf(
          automation,
          automation,
          true,
          now,
          fired.map((each) => each.id),
        ),
      );
      if (fired.length === 0) continue;
      // If the last run is still going, skip this turn so runs never pile up.
      const lastRun = await ctx.db
        .query("runs")
        .withIndex("by_automation", (q) => q.eq("automationId", automation._id))
        .order("desc")
        .first();
      if (lastRun && (lastRun.status === "running" || lastRun.status === "waiting")) continue;
      for (const { id, at } of fired) {
        await startRun(ctx, automation, "schedule", { scheduled_for: at }, null, {
          triggerId: id,
        });
      }
    }
  },
});

export const loadUploadForTrigger = internalQuery({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const upload = await ctx.db.get(args.uploadId);
    if (!upload || upload.status !== "ready") return null;
    const automations = await teamEnabledWithTrigger(ctx, upload.organizationId, "upload");
    const family = upload.contentType.split("/")[0];
    const skipped = new Set<string>(upload.skipAutomations ?? []);
    // One run for each upload trigger that wants the file; an automation with two that
    // both want it runs both branches. One set to ask first only shows on the file, and
    // one unticked when the file was sent sits this one out.
    const matching = automations.flatMap((automation) =>
      automation.enabled && !skipped.has(automation._id)
        ? triggersOfKind(automation, "upload")
            .filter(
              ({ trigger }) =>
                !trigger.ask &&
                (trigger.fileType === "any" || trigger.fileType === family) &&
                withinLength(trigger, upload.details),
            )
            .map(({ id }) => ({ automationId: automation._id, triggerId: id }))
        : [],
    );
    if (matching.length === 0) return null;
    const storage = await storageConnection(ctx, upload.organizationId);
    if (!storage) return null;
    return { upload, storage, starts: matching };
  },
});

/** After an upload finishes: makes a link to the file and starts the automations that want it. */
export const uploadFinished = internalAction({
  args: { uploadId: v.id("uploads") },
  handler: async (ctx, args) => {
    const found = await ctx.runQuery(internal.automations.loadUploadForTrigger, args);
    if (!found) return;
    const { upload, storage } = found;
    const fileUrl = await presign(
      await bucketForFile(storage, upload),
      "GET",
      upload.key,
      READ_LINK_SECONDS,
    );
    const trigger = {
      file_url: fileUrl,
      file_name: upload.fileName,
      content_type: upload.contentType,
      size: upload.size,
      // What the toolkit read from the file: duration, width, height and so on.
      details: upload.details ?? null,
      // So what the run makes joins the content library as made from this upload.
      upload_id: upload._id,
    };
    // Each automation starts in its own small mutation, scheduled rather than called. One
    // mutation starting them all read so much (the file's known words among it) that the
    // words of the file, saved by its transcript at the same moment, kept conflicting with it until
    // Convex gave up, and none of them started. A scheduled mutation runs exactly once.
    for (const start of found.starts) {
      await ctx.scheduler.runAfter(0, internal.automations.startFromUpload, {
        starts: [start],
        trigger,
      });
    }
  },
});

export const startFromUpload = internalMutation({
  args: {
    starts: v.array(v.object({ automationId: v.id("automations"), triggerId: v.string() })),
    trigger: v.any(),
  },
  handler: async (ctx, args) => {
    for (const { automationId, triggerId } of args.starts) {
      const automation = await ctx.db.get(automationId);
      if (!automation || !automation.enabled) continue;
      if (!triggersOfKind(automation, "upload").some((each) => each.id === triggerId)) continue;
      // Already started for this file by a folder it watches (the file was uploaded there).
      const uploadId = ctx.db.normalizeId("uploads", String(args.trigger?.upload_id ?? ""));
      if (uploadId && (await startedForUpload(ctx, automationId, uploadId, "folder"))) continue;
      await startRun(ctx, automation, "upload", args.trigger, null, { triggerId });
    }
  },
});

/**
 * The automations that run by themselves on an upload, for "On this upload" where each can
 * be unticked for one file. Those set to ask first are left out: they never run by
 * themselves. Members only.
 */
export const runOnUpload = query({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    await requireMember(ctx, args.organizationId);
    const automations = await teamEnabledWithTrigger(ctx, args.organizationId, "upload");
    return automations
      .flatMap((automation) => {
        const fits = triggersOfKind(automation, "upload").filter(({ trigger }) => !trigger.ask);
        if (fits.length === 0) return [];
        const types = [...new Set(fits.map(({ trigger }) => trigger.fileType))];
        return [
          {
            _id: automation._id,
            name: automation.name,
            fileTypes: types.includes("any") ? ["any" as const] : types,
          },
        ];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const nodeTypes = query({
  // With a team, its own steps (teamSteps.ts) are listed too.
  args: { type: v.optional(v.string()), organizationId: v.optional(v.string()) },
  returns: v.object({ index: v.optional(v.string()), type: v.optional(v.any()) }),
  handler: async (ctx, args) => {
    const user = await getCaller(ctx);
    if (!user) fail("unauthenticated", "Sign in first.");
    if (args.organizationId) await requireMember(ctx, args.organizationId);
    if (!args.type) return { index: nodeTypeIndex() };
    const found = getNodeType(args.type);
    if (!found) fail("not_found", `There is no step type called ${args.type}.`);
    return { type: withoutReservedKeys(found) };
  },
});

/**
 * What the agent knows about each place content goes (automation-core's platform guide):
 * lengths, shapes, files, text limits and tips. Kept here, not in the agent, so it is
 * always the running dashboard's own.
 */
export const platformGuide = query({
  args: { platforms: v.optional(v.array(v.string())) },
  returns: v.object({ text: v.string(), unknown: v.array(v.string()) }),
  handler: async (ctx, args) => {
    const user = await getCaller(ctx);
    if (!user) fail("unauthenticated", "Sign in first.");
    return platformGuideText(args.platforms?.slice(0, 30));
  },
});

/**
 * What the agent knows about motion graphics (automation-core's motion guide): the preset
 * styles a Motion Graphics step can pick by id, and the pieces they draw.
 */
export const motionGuide = query({
  args: {},
  returns: v.object({ text: v.string() }),
  handler: async (ctx) => {
    const user = await getCaller(ctx);
    if (!user) fail("unauthenticated", "Sign in first.");
    return { text: motionGuideText() };
  },
});

export const setUpFollowOn = mutation({
  args: { automationId: v.id("automations"), starterId: v.string() },
  returns: madeFollowOnValidator,
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    return await makeFollowOn(ctx, automation, userId, args.starterId);
  },
});

/**
 * Tries an automation on one of the team's uploads, as that upload would start it,
 * whether or not the automation is on. Runs what the canvas shows. With no upload named,
 * takes the newest one the automation's trigger would take.
 */
export const tryOnUpload = action({
  args: {
    automationId: v.id("automations"),
    uploadId: v.optional(v.string()),
    triggerId: v.optional(v.string()),
  },
  returns: v.object({ runId: v.id("runs"), fileName: v.string() }),
  handler: async (ctx, args): Promise<{ runId: Id<"runs">; fileName: string }> => {
    const { upload, storage } = await ctx.runQuery(internal.automationTries.tryTarget, args);
    const fileUrl = await presign(
      await bucketForFile(storage, upload),
      "GET",
      upload.key,
      READ_LINK_SECONDS,
    );
    const runId: Id<"runs"> = await ctx.runMutation(internal.automationTries.startTry, {
      automationId: args.automationId,
      ...(args.triggerId ? { triggerId: args.triggerId } : {}),
      trigger: {
        file_url: fileUrl,
        file_name: upload.fileName,
        content_type: upload.contentType,
        size: upload.size,
        details: upload.details ?? null,
        upload_id: upload._id,
      },
    });
    return { runId, fileName: upload.fileName };
  },
});
