import {
  approvalProblem,
  reviewSentence,
  type WorkflowKind,
  WORKFLOW_KIND_WORDS,
  workflowReview,
  type WorkflowReview,
} from "@takewon/automation-core";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { type MutationCtx, type QueryCtx } from "../../_generated/server";

import { membersOf } from "../members";
import { type PlacedWorkflow, placedWorkflows, teamAutomations } from "../workflows";

export function fail(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

export const kindValidator = v.union(
  v.literal("client"),
  v.literal("ugc"),
  v.literal("own"),
  v.literal("quick"),
);

export const reviewValidator = v.object({
  on: v.boolean(),
  reviewers: v.array(v.string()),
  timeLimit: v.optional(v.number()),
  timeLimitUnit: v.optional(v.union(v.literal("hours"), v.literal("days"))),
  whenTimeUp: v.optional(v.union(v.literal("reject"), v.literal("approve"))),
});

export const memberValidator = v.object({
  automationId: v.id("automations"),
  name: v.string(),
  enabled: v.boolean(),
  // Its files go out from here, so the review happens at its end.
  end: v.boolean(),
  // It has an Approval step of its own, which the review covers while it is on.
  ownApproval: v.boolean(),
});

export const viewValidator = v.object({
  workflowId: v.id("workflows"),
  name: v.string(),
  kind: kindValidator,
  clientId: v.union(v.id("clients"), v.null()),
  clientName: v.union(v.string(), v.null()),
  review: reviewValidator,
  reviewWords: v.string(),
  on: v.union(v.literal("on"), v.literal("off"), v.literal("partly")),
  automations: v.array(memberValidator),
  joinedTo: v.union(v.string(), v.null()),
});

export type View = typeof viewValidator.type;

const hasOwnApproval = (automation: Doc<"automations">) =>
  automation.nodes.some((node) => node.kind === "approval" && !node.off);

export function membersView(
  ids: Id<"automations">[],
  ends: Set<string>,
  team: Doc<"automations">[],
) {
  const byId = new Map(team.map((each) => [each._id as string, each]));
  return ids.flatMap((id) => {
    const each = byId.get(id);
    return each
      ? [
          {
            automationId: each._id,
            name: each.name,
            enabled: each.enabled,
            end: ends.has(id),
            ownApproval: hasOwnApproval(each),
          },
        ]
      : [];
  });
}

function onState(automations: { enabled: boolean }[]): View["on"] {
  if (automations.length > 0 && automations.every((each) => each.enabled)) return "on";
  return automations.some((each) => each.enabled) ? "partly" : "off";
}

export async function viewOf(
  ctx: QueryCtx,
  placed: PlacedWorkflow,
  team: Doc<"automations">[],
  nameOf: (userId: string) => string | undefined,
): Promise<View> {
  const { workflow } = placed;
  const review = workflowReview(workflow.review, workflow.kind);
  const automations = membersView(placed.ids, placed.ends, team);
  const client = workflow.clientId ? await ctx.db.get(workflow.clientId) : null;
  return {
    workflowId: workflow._id,
    name: workflow.name,
    kind: workflow.kind,
    clientId: client?._id ?? null,
    clientName: client?.name ?? null,
    review,
    reviewWords: reviewSentence(review, nameOf),
    on: onState(automations),
    automations,
    joinedTo: placed.joinedTo,
  };
}

export async function namesOf(ctx: QueryCtx, organizationId: string) {
  const members = await membersOf(ctx, organizationId);
  return (userId: string) => members.find((member) => member.userId === userId)?.name;
}

export async function listFor(ctx: QueryCtx, organizationId: string): Promise<View[]> {
  const team = await teamAutomations(ctx, organizationId);
  const placed = await placedWorkflows(ctx, organizationId, team);
  if (placed.length === 0) return [];
  const nameOf = await namesOf(ctx, organizationId);
  return await Promise.all(placed.map((each) => viewOf(ctx, each, team, nameOf)));
}

export type Change = {
  name?: string;
  kind?: WorkflowKind;
  clientId?: Id<"clients"> | null;
  review?: Partial<WorkflowReview>;
};

/** The review after a change, checked. Changing the kind brings that kind's on/off. */
export function changedReview(
  current: Partial<WorkflowReview>,
  change: Partial<WorkflowReview> | undefined,
  kind: WorkflowKind,
  kindChanged: boolean,
): WorkflowReview {
  const merged: Record<string, unknown> = { ...current, ...(change ?? {}) };
  if (kindChanged && change?.on === undefined) merged.on = WORKFLOW_KIND_WORDS[kind].review;
  if (change?.timeLimit === 0) {
    delete merged.timeLimit;
    delete merged.timeLimitUnit;
    delete merged.whenTimeUp;
  }
  const problem = approvalProblem(merged);
  if (problem) fail("invalid_input", problem);
  return workflowReview(merged as Partial<WorkflowReview>, kind);
}

export async function checkedClient(
  ctx: QueryCtx,
  organizationId: string,
  clientId: Id<"clients"> | null | undefined,
) {
  if (!clientId) return;
  const client = await ctx.db.get(clientId);
  if (!client || client.organizationId !== organizationId)
    fail("not_found", "That client is gone.");
}

/** Puts every automation of the workflow to work for its client, or for the team. */
export async function applyClient(
  ctx: MutationCtx,
  ids: Id<"automations">[],
  clientId: Id<"clients"> | null,
) {
  for (const id of ids) {
    const automation = await ctx.db.get(id);
    if (automation && automation.clientId !== (clientId ?? undefined)) {
      await ctx.db.patch(id, { clientId: clientId ?? undefined });
    }
  }
}
