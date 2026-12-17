// Starts the automations that wait for a project's slot to move to a status.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { type DeliverableStatus } from "./packages";
import { projectOf } from "./projects";
import { startRun } from "./runStart";
import { teamEnabledWithTrigger, triggersOfKind } from "./triggers";

/**
 * Deciding a project's review room moves its slots that were in review: approving makes
 * them Approved, asking for changes puts them back In progress.
 */
export async function decideProjectSlots(
  ctx: MutationCtx,
  reviewId: Id<"reviews">,
  approved: boolean,
): Promise<void> {
  const project = await ctx.db
    .query("projects")
    .withIndex("by_review", (q) => q.eq("reviewId", reviewId))
    .first();
  if (!project) return;
  const slots = await ctx.db
    .query("deliverables")
    .withIndex("by_project", (q) => q.eq("projectId", project._id))
    .take(200);
  const now = Date.now();
  const status = approved ? "approved" : "in_progress";
  for (const slot of slots) {
    if (slot.status !== "review") continue;
    await ctx.db.patch(slot._id, { status, updatedAt: now });
    await slotMoved(ctx, { ...slot, status }, status);
  }
}

/**
 * Starts the team's switched-on automations that wait for a slot of this kind to move to
 * this status. Each gets the slot's newest file and works for the project's client.
 */
export async function slotMoved(
  ctx: MutationCtx,
  slot: Doc<"deliverables">,
  status: DeliverableStatus,
): Promise<void> {
  const waiting = await teamEnabledWithTrigger(ctx, slot.organizationId, "slot");
  const starting = waiting.flatMap((automation) =>
    automation.organizationId === slot.organizationId
      ? triggersOfKind(automation, "slot")
          .filter(
            ({ trigger }) =>
              trigger.status === status &&
              (trigger.slotKind === "any" || trigger.slotKind === slot.kind),
          )
          .map(({ id }) => ({ automation, triggerId: id }))
      : [],
  );
  if (starting.length === 0) return;
  const project = await ctx.db.get(slot.projectId);
  if (!project) return;
  const newest = slot.versions[slot.versions.length - 1]?.url;
  for (const { automation, triggerId } of starting) {
    await startRun(
      ctx,
      automation,
      "slot",
      {
        ...(newest ? { file_url: newest } : {}),
        project: project.name,
        slot: slot.label,
        status,
      },
      null,
      { project: projectOf(project, slot._id), triggerId },
    );
  }
}
