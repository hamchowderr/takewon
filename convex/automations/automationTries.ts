import { type AutomationDraft, triggerWithId } from "@takewon/automation-core";
import { reachedBefore } from "../lib/testFrom";
import { v } from "convex/values";
import { internalMutation, internalQuery, mutation } from "../_generated/server";
import { storageConnection } from "../lib/bucket";
import { nodeValidator } from "../tables/validators";
import { startRun } from "../lib/runStart";
import { fail, loadForMember, workingCopy } from "../lib/automationRules";
import { knownTrigger, pickUpload, withWorkingCopy } from "../lib/automationEdits";

/** The upload a try run would use, and the team's storage to make its link. Members only. */
export const tryTarget = internalQuery({
  args: {
    automationId: v.id("automations"),
    uploadId: v.optional(v.string()),
    triggerId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { automation } = await loadForMember(ctx, args.automationId);
    const working = workingCopy(automation);
    const triggerId = knownTrigger(working, args.triggerId);
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_organization", (q) => q.eq("organizationId", automation.organizationId))
      .order("desc")
      .take(100);
    const upload = pickUpload(
      uploads,
      triggerWithId(working as AutomationDraft, triggerId) ?? working.trigger,
      args.uploadId,
    );
    if (typeof upload === "string") fail("invalid_input", upload);
    const storage = await storageConnection(ctx, automation.organizationId);
    if (!storage) fail("no_storage", "Connect your toolkit first.");
    return { upload, storage };
  },
});

/** Starts the try run. Members only, checked again here. */
export const startTry = internalMutation({
  args: {
    automationId: v.id("automations"),
    trigger: v.any(),
    triggerId: v.optional(v.string()),
  },
  returns: v.id("runs"),
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    const version = withWorkingCopy(automation);
    const started = await startRun(
      ctx,
      version,
      "manual",
      args.trigger as Record<string, unknown>,
      userId,
      { triggerId: knownTrigger(version, args.triggerId) },
    );
    if (!started.ok) fail("invalid_input", started.message);
    return started.runId;
  },
});

/**
 * Tests one step on its own, as it stands in the editor (saved or not), on one file.
 * Settings that point at an earlier step's file take the chosen file instead, since the
 * steps before do not run. Returns the run, which then updates live like any other.
 */
export const testStep = mutation({
  args: {
    automationId: v.id("automations"),
    node: nodeValidator,
    fileUrl: v.optional(v.string()),
  },
  returns: v.id("runs"),
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    mustBeTestable(args.node.kind);
    const fileUrl = args.fileUrl?.trim();
    if (fileUrl && !/^https?:\/\//.test(fileUrl)) {
      fail("invalid_input", "The file address must start with http:// or https://.");
    }
    // A test is for trying the step's work, so it runs even while the step is turned off.
    const { off: _off, ...rest } = args.node;
    const node = { ...rest, input: standAlone(args.node.input) };
    const started = await startRun(
      ctx,
      { ...automation, nodes: [node], edges: [] },
      "manual",
      fileUrl ? { file_url: fileUrl } : {},
      userId,
      { test: node.id },
    );
    if (!started.ok) fail("invalid_input", started.message);
    return started.runId;
  },
});

/** The kinds of step that can be tested on their own. */
const TESTABLE = [
  "step",
  "clips",
  "moments",
  "chapters",
  "broll",
  "broll-plan",
  "motion-plan",
  "carousel",
  "motion",
  "sound-effects",
  "cleanup",
  "footage-check",
  "subtitles",
  "agent",
];

function mustBeTestable(kind: string) {
  if (!TESTABLE.includes(kind)) {
    fail("invalid_input", "Only steps that do work on a file can be tested on their own.");
  }
}

/**
 * Tests one step with what a past run of the automation made before it, or a test of an
 * earlier step did: that run's steps before this one go into the test as they were, so this step reads their files and
 * answers. Nothing before it runs again, and nothing after it runs.
 */
export const testStepFromRun = mutation({
  args: {
    automationId: v.id("automations"),
    node: nodeValidator,
    runId: v.id("runs"),
  },
  returns: v.id("runs"),
  handler: async (ctx, args) => {
    const { automation, userId } = await loadForMember(ctx, args.automationId);
    mustBeTestable(args.node.kind);
    const past = await ctx.db.get(args.runId);
    if (!past || past.automationId !== automation._id) {
      fail("not_found", "That run is not a run of this automation.");
    }
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", past._id))
      .take(200);
    const before = reachedBefore(automation, args.node.id, steps);
    if (!before.ok) fail("invalid_input", before.message);
    const { off: _off, ...node } = args.node;
    const kept = new Set(before.ids);
    const started = await startRun(
      ctx,
      {
        ...automation,
        nodes: [...automation.nodes.filter((each) => kept.has(each.id)), node],
        edges: automation.edges.filter(
          (edge) => kept.has(edge.source) && (kept.has(edge.target) || edge.target === node.id),
        ),
      },
      "manual",
      past.trigger as Record<string, unknown>,
      userId,
      {
        test: node.id,
        from: { runId: past._id, steps: steps.filter((step) => kept.has(step.nodeId)) },
      },
    );
    if (!started.ok) fail("invalid_input", started.message);
    return started.runId;
  },
});

/**
 * A step's settings with nothing pointing back at earlier steps: a file from one becomes
 * the file the test runs on, and anything else read from one is left for the step to
 * work out, as it does when nothing is set.
 */
export function standAlone(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string" && /\{\{\s*steps\./.test(value)) {
      if (/^\{\{\s*steps\.[A-Za-z0-9_]+\.url\s*\}\}$/.test(value)) {
        out[key] = "{{trigger.file_url}}";
      }
      continue;
    }
    out[key] = value;
  }
  return out;
}
