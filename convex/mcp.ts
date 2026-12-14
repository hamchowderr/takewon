import {
  applyOperations,
  type AutomationDraft,
  draftProblems,
  getNodeType,
  OperationError,
  readShortId,
} from "@takewon/automation-core";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import { CHATGPT_EDITS, CHATGPT_STEPS, NOT_IN_CHATGPT } from "./lib/mcpChatgpt";
import { membersOf } from "./lib/members";

import { brandOf } from "./lib/queue";
import { cancelRun } from "./runs";
import { withTeamSteps } from "./lib/teamSteps";
import {
  STARTS,
  approvalLine,
  automationLink,
  editingStepsOnly,
  fileNames,
  fileOfRun,
  ownAutomation,
  runLine,
  runLink,
  said,
  stepName,
  storyboardLink,
  waitingApproval,
} from "./lib/mcpViews";
import { decideApproval } from "./lib/runFinish";
import { startRun } from "./lib/runStart";
import { createAutomation } from "./lib/automationEdits";
import { publishDraft } from "./lib/automationEdits";
import { switchAutomation } from "./lib/automationEdits";

export const automations = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const list = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(200);
    return await Promise.all(
      list.map(async (automation) => {
        const last = await ctx.db
          .query("runs")
          .withIndex("by_automation", (q) => q.eq("automationId", automation._id))
          .order("desc")
          .first();
        return {
          automation_id: automation._id,
          name: automation.name,
          on: automation.enabled,
          starts_with: [
            automation.trigger,
            ...(automation.moreTriggers ?? []).map((each) => each.trigger),
          ]
            .map((trigger) => STARTS[trigger.kind] ?? trigger.kind)
            .join(", or "),
          steps: automation.nodes.length,
          has_draft: automation.draft !== undefined,
          address: automationLink(automation._id),
          latest_run: last ? runLine(last) : null,
        };
      }),
    );
  },
});

/** The team's projects, for the storyboard tools. */
export const projects = internalQuery({
  args: { organizationId: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    const list = await ctx.db
      .query("projects")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
    const recent = list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, args.limit);
    const shown = [];
    for (const project of recent) {
      const board = await ctx.db
        .query("storyboards")
        .withIndex("by_project", (q) => q.eq("projectId", project._id))
        .first();
      shown.push({
        project_id: project._id,
        name: project.name,
        has_storyboard: !!board,
        address: storyboardLink(project._id),
      });
    }
    return shown;
  },
});

/** Library items by their short IDs (V12), for the storyboard tools. */
export const libraryByShortId = internalQuery({
  args: { organizationId: v.string(), shortIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const found: Id<"libraryItems">[] = [];
    for (const asked of args.shortIds) {
      const shortId = readShortId(asked);
      const item = shortId
        ? await ctx.db
            .query("libraryItems")
            .withIndex("by_organization_and_shortId", (q) =>
              q.eq("organizationId", args.organizationId).eq("shortId", shortId),
            )
            .first()
        : null;
      if (!item) said(`There is no file ${asked} in the Library.`);
      found.push(item!._id);
    }
    return found;
  },
});

export const uploads = internalQuery({
  args: { organizationId: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    const list = await ctx.db
      .query("uploads")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(200);
    return list
      .filter(
        (upload) => upload.status === "ready" && (!upload.purpose || upload.purpose === "chat"),
      )
      .slice(0, args.limit)
      .map((upload) => ({
        upload_id: upload._id,
        name: upload.fileName,
        type: upload.contentType,
        size_bytes: upload.size,
        seconds: upload.details?.duration ?? null,
        uploaded_at: new Date(upload._creationTime).toISOString(),
      }));
  },
});

export const start = internalMutation({
  args: {
    organizationId: v.string(),
    startedBy: v.string(),
    automationId: v.string(),
    uploadId: v.optional(v.string()),
    fileUrl: v.optional(v.string()),
    draft: v.optional(v.boolean()),
    /** ChatGPT: only an automation made of editing steps runs (lib/mcpChatgpt.ts). */
    editingOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const automation = await ownAutomation(ctx, args.organizationId, args.automationId);
    if (args.draft && !automation.draft) {
      said("This automation has no draft. Leave version out to run the published version.");
    }
    await withTeamSteps(ctx, args.organizationId);
    if (args.editingOnly) {
      editingStepsOnly(
        automation.name,
        args.draft && automation.draft ? automation.draft.nodes : automation.nodes,
        "run",
      );
    }
    const fileUrl = await fileOfRun(ctx, args.organizationId, args.uploadId, args.fileUrl);
    const started = await startRun(
      ctx,
      args.draft && automation.draft ? { ...automation, ...automation.draft } : automation,
      "manual",
      fileUrl ? { file_url: fileUrl } : {},
      args.startedBy,
    );
    if (!started.ok) said(started.message);
    return {
      run_id: started.runId,
      automation: automation.name,
      status: "running",
      address: runLink(automation._id, started.runId),
    };
  },
});

/**
 * ChatGPT's step tools: does one editing step on one file now. The run is kept under the
 * team's "Edits From ChatGPT" automation (made, switched off, on first use) and named
 * after the step, so it shows with the team's other runs.
 */
export const startStep = internalMutation({
  args: {
    organizationId: v.string(),
    startedBy: v.string(),
    type: v.string(),
    settings: v.record(v.string(), v.any()),
    uploadId: v.optional(v.string()),
    fileUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const nodeType = getNodeType(args.type);
    if (!nodeType || !CHATGPT_STEPS.some((step) => step.type === args.type)) {
      said(`${NOT_IN_CHATGPT} ${args.type} is not one of them.`);
    }
    await withTeamSteps(ctx, args.organizationId);
    const fileUrl = await fileOfRun(ctx, args.organizationId, args.uploadId, args.fileUrl);
    if (!fileUrl) said("Give it a file: upload_id from list_uploads, or file_url.");
    let draft: AutomationDraft;
    try {
      draft = applyOperations(
        { name: nodeType.title, trigger: { kind: "manual" }, nodes: [], edges: [] },
        [{ op: "add", type: args.type, id: "step", settings: args.settings }],
      );
    } catch (caught) {
      if (caught instanceof OperationError) said(caught.message);
      throw caught;
    }
    const kept = await ctx.db
      .query("automations")
      .withIndex("by_organization_and_enabled_and_trigger_kind", (q) =>
        q
          .eq("organizationId", args.organizationId)
          .eq("enabled", false)
          .eq("trigger.kind", "manual"),
      )
      .filter((q) => q.eq(q.field("name"), CHATGPT_EDITS))
      .first();
    const automationId =
      kept?._id ??
      (await createAutomation(ctx, args.organizationId, args.startedBy, CHATGPT_EDITS));
    const automation = (await ctx.db.get(automationId))!;
    const problem = draftProblems(
      draft,
      await brandOf(ctx, args.organizationId, automation.clientId, args.startedBy),
    )[0];
    if (problem) said(problem.message);
    const started = await startRun(
      ctx,
      { ...automation, name: nodeType.title, nodes: draft.nodes, edges: draft.edges },
      "manual",
      { file_url: fileUrl },
      args.startedBy,
    );
    if (!started.ok) said(started.message);
    return {
      run_id: started.runId,
      automation: nodeType.title,
      status: "running",
      address: runLink(automation._id, started.runId),
    };
  },
});

export const run = internalQuery({
  args: { organizationId: v.string(), runId: v.string(), userId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("runs", args.runId);
    const found = id ? await ctx.db.get(id) : null;
    if (!found || found.organizationId !== args.organizationId) {
      said("There is no run with that id on this team.");
    }
    const steps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", found._id))
      .take(200);
    const byNode = new Map(steps.map((step) => [step.nodeId, step]));
    // The finished files are those of the steps nothing comes after.
    const leads = new Set(found.edges.map((edge) => edge.source));
    const files = found.nodes
      .filter((node) => !leads.has(node.id))
      .flatMap((node) => {
        const step = byNode.get(node.id);
        return step?.status === "done" ? step.outputs : [];
      });
    return {
      ...runLine(found),
      steps: found.nodes.map((node) => {
        const step = byNode.get(node.id);
        return {
          step: stepName(node),
          status: step?.status ?? "pending",
          error: step?.error ?? null,
          files: step?.outputs.length ?? 0,
        };
      }),
      files: fileNames(files).slice(0, 100),
      approval: await waitingApproval(ctx, found, steps, args.userId ?? ""),
    };
  },
});

export const approvals = internalQuery({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const waiting = await ctx.db
      .query("runSteps")
      .withIndex("by_organization_and_status", (q) =>
        q.eq("organizationId", args.organizationId).eq("status", "waiting_approval"),
      )
      .take(50);
    if (waiting.length === 0) return { approvals: [] };
    const members = await membersOf(ctx, args.organizationId);
    const found = [];
    for (const step of waiting) {
      const run = await ctx.db.get(step.runId);
      if (!run || (run.status !== "running" && run.status !== "waiting")) continue;
      const steps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", run._id))
        .take(200);
      const byNode = new Map(steps.map((each) => [each.nodeId, each]));
      found.push({
        ...approvalLine(step, run, byNode, members, args.userId),
        run_id: run._id,
        automation: run.automationName,
        address: runLink(run.automationId, run._id),
      });
    }
    return { approvals: found };
  },
});

export const decide = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    approvalId: v.string(),
    approve: v.boolean(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("runSteps", args.approvalId);
    const step = id ? await ctx.db.get(id) : null;
    if (!step || step.organizationId !== args.organizationId) {
      said("There is no approval with that id on this team. list_approvals gives the ids.");
    }
    if (step.status !== "waiting_approval") said("Someone has already decided this.");
    await decideApproval(ctx, step, args.approve, args.userId, args.reason);
    return {
      approval_id: step._id,
      run_id: step.runId,
      decided: args.approve ? "approved" : "sent back",
    };
  },
});

export const publish = internalMutation({
  args: {
    organizationId: v.string(),
    userId: v.string(),
    automationId: v.string(),
    editingOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const automation = await ownAutomation(ctx, args.organizationId, args.automationId);
    if (!automation.draft) said("This automation has no draft to publish.");
    await withTeamSteps(ctx, args.organizationId);
    if (args.editingOnly) editingStepsOnly(automation.name, automation.draft.nodes, "published");
    await publishDraft(ctx, automation, args.userId);
    return {
      automation_id: automation._id,
      published: true,
      on: automation.enabled,
      address: automationLink(automation._id),
    };
  },
});

export const setOn = internalMutation({
  args: {
    organizationId: v.string(),
    automationId: v.string(),
    on: v.boolean(),
    editingOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const automation = await ownAutomation(ctx, args.organizationId, args.automationId);
    await withTeamSteps(ctx, args.organizationId);
    if (args.editingOnly && args.on) {
      editingStepsOnly(automation.name, automation.nodes, "switched on");
    }
    await switchAutomation(ctx, automation, args.on);
    return { automation_id: automation._id, on: args.on, address: automationLink(automation._id) };
  },
});

/** What a form about an automation shows: its name, what starts it, and the latest uploads. */
export const brief = internalQuery({
  args: { organizationId: v.string(), automationId: v.string() },
  handler: async (ctx, args) => {
    const automation = await ownAutomation(ctx, args.organizationId, args.automationId);
    const uploads = await ctx.db
      .query("uploads")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(60);
    return {
      name: automation.name,
      on: automation.enabled,
      starts_with: [
        automation.trigger,
        ...(automation.moreTriggers ?? []).map((each) => each.trigger),
      ]
        .map((trigger) => STARTS[trigger.kind] ?? trigger.kind)
        .join(", or "),
      uploads: uploads
        .filter(
          (upload) => upload.status === "ready" && (!upload.purpose || upload.purpose === "chat"),
        )
        .slice(0, 20)
        .map((upload) => ({ id: upload._id as string, name: upload.fileName })),
    };
  },
});

/** Which approval, by name, for the form that asks why it is sent back. */
export const approvalBrief = internalQuery({
  args: { organizationId: v.string(), approvalId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("runSteps", args.approvalId);
    const step = id ? await ctx.db.get(id) : null;
    if (!step || step.organizationId !== args.organizationId) {
      said("There is no approval with that id on this team. list_approvals gives the ids.");
    }
    if (step.status !== "waiting_approval") said("Someone has already decided this.");
    const run = await ctx.db.get(step.runId);
    const node = run?.nodes.find((each) => each.id === step.nodeId);
    return {
      automation: run?.automationName ?? "The run",
      step: node ? stepName(node) : "Approval",
    };
  },
});

/** Stops one of the team's runs, for a chat app cancelling its task. */
export const cancel = internalMutation({
  args: { organizationId: v.string(), runId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("runs", args.runId);
    const found = id ? await ctx.db.get(id) : null;
    if (!found || found.organizationId !== args.organizationId) {
      said("There is no run with that id on this team.");
    }
    await cancelRun(ctx, found);
  },
});

/** The team's automations, as resources an app can attach to the chat. */
export const automationEntries = internalQuery({
  args: { organizationId: v.string() },
  handler: async (ctx, args) => {
    const list = await ctx.db
      .query("automations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(200);
    return list.map((automation) => ({
      automation_id: automation._id as string,
      name: automation.name,
      starts_with: [
        automation.trigger,
        ...(automation.moreTriggers ?? []).map((each) => each.trigger),
      ]
        .map((trigger) => STARTS[trigger.kind] ?? trigger.kind)
        .join(", or "),
    }));
  },
});

/** Names to suggest as someone types: the team's automations, uploads or latest runs. */
export const suggestions = internalQuery({
  args: { organizationId: v.string(), of: v.union(v.literal("uploads"), v.literal("runs")) },
  handler: async (ctx, args) => {
    if (args.of === "uploads") {
      const uploads = await ctx.db
        .query("uploads")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .order("desc")
        .take(200);
      return uploads
        .filter(
          (upload) => upload.status === "ready" && (!upload.purpose || upload.purpose === "chat"),
        )
        .map((upload) => upload.fileName);
    }
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(100);
    return runs.map((run) => run._id as string);
  },
});

/** Runs that ended after a moment, oldest first, as run.finished events. */
export const finishedRuns = internalQuery({
  args: {
    organizationId: v.string(),
    after: v.number(),
    automationId: v.optional(v.string()),
    most: v.number(),
  },
  handler: async (ctx, args) => {
    const ended = await ctx.db
      .query("runs")
      .withIndex("by_organization_and_finishedAt", (q) =>
        q.eq("organizationId", args.organizationId).gt("finishedAt", args.after),
      )
      .take(500);
    const wanted = ended
      .filter((run) => !run.test && (!args.automationId || run.automationId === args.automationId))
      .slice(0, args.most + 1);
    return await Promise.all(
      wanted.map(async (run) => {
        const steps = await ctx.db
          .query("runSteps")
          .withIndex("by_run", (q) => q.eq("runId", run._id))
          .take(200);
        const byNode = new Map(steps.map((step) => [step.nodeId, step]));
        const leads = new Set(run.edges.map((edge) => edge.source));
        const files = run.nodes
          .filter((node) => !leads.has(node.id))
          .flatMap((node) => {
            const step = byNode.get(node.id);
            return step?.status === "done" ? step.outputs : [];
          });
        return {
          ...runLine(run),
          finished: run.finishedAt ?? 0,
          files: fileNames(files).slice(0, 50),
        };
      }),
    );
  },
});

export const runs = internalQuery({
  args: { organizationId: v.string(), automationId: v.optional(v.string()), limit: v.number() },
  handler: async (ctx, args) => {
    if (args.automationId) {
      const automation = await ownAutomation(ctx, args.organizationId, args.automationId);
      const list = await ctx.db
        .query("runs")
        .withIndex("by_automation", (q) => q.eq("automationId", automation._id))
        .order("desc")
        .take(args.limit);
      return list.map(runLine);
    }
    const list = await ctx.db
      .query("runs")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(args.limit);
    return list.map(runLine);
  },
});
