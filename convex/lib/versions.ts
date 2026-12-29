import { type AutomationDraft, draftChanges } from "@takewon/automation-core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getCaller } from "./caller";

/** How many versions of one automation are kept. The oldest go first. */
export const VERSIONS_KEPT = 100;

/**
 * The editor saves by itself a moment after each change, so one person's saves in this
 * long make one version, the way a document's history groups an editing session.
 */
export const SAVES_GROUPED_FOR = 10 * 60_000;

/** Whether a save by this person folds into the newest version instead of adding one. */
function foldsInto(
  latest: Doc<"automationVersions">,
  by: { userId: string; source: VersionSource },
) {
  return (
    by.source === "saved" &&
    latest.source === "saved" &&
    latest.byId === by.userId &&
    latest.restoredFrom === undefined &&
    Date.now() - latest._creationTime < SAVES_GROUPED_FOR
  );
}

export type Content = Pick<
  Doc<"automations">,
  "name" | "trigger" | "moreTriggers" | "triggerStarts" | "nodes" | "edges"
>;
export type VersionSource = Doc<"automationVersions">["source"];

/**
 * What changed from one version to the next, in plain words. Moving steps around on the
 * canvas is not a change: it runs the same.
 */
export function changesBetween(before: Content, after: Content): string[] {
  return draftChanges(before as AutomationDraft, after as AutomationDraft);
}

export function runsTheSame(a: Content, b: Content): boolean {
  return changesBetween(a, b).length === 0;
}

export async function latestVersion(
  ctx: QueryCtx | MutationCtx,
  automationId: Id<"automations">,
): Promise<Doc<"automationVersions"> | null> {
  return await ctx.db
    .query("automationVersions")
    .withIndex("by_automation_and_number", (q) => q.eq("automationId", automationId))
    .order("desc")
    .first();
}

/**
 * Keeps what just became the live version as a new numbered version. Nothing is kept
 * when it runs the same as the newest one, so moving steps around does not add one, and
 * a person's saves close together are folded into one (SAVES_GROUPED_FOR).
 * Returns the number it was kept as, or null when nothing was kept.
 */
export async function recordVersion(
  ctx: MutationCtx,
  automation: { _id: Id<"automations">; organizationId: string },
  content: Content,
  by: { userId: string; source: VersionSource; restoredFrom?: number },
): Promise<number | null> {
  const latest = await latestVersion(ctx, automation._id);
  if (latest && runsTheSame(latest, content)) return null;
  if (latest && foldsInto(latest, by)) {
    await ctx.db.patch(latest._id, {
      name: content.name,
      trigger: content.trigger,
      moreTriggers: content.moreTriggers?.length ? content.moreTriggers : undefined,
      triggerStarts: content.triggerStarts,
      nodes: content.nodes,
      edges: content.edges,
      updatedAt: Date.now(),
    });
    return latest.number;
  }
  const user = await getCaller(ctx);
  const number = (latest?.number ?? 0) + 1;
  await ctx.db.insert("automationVersions", {
    automationId: automation._id,
    organizationId: automation.organizationId,
    number,
    name: content.name,
    trigger: content.trigger,
    ...(content.moreTriggers?.length ? { moreTriggers: content.moreTriggers } : {}),
    ...(content.triggerStarts ? { triggerStarts: content.triggerStarts } : {}),
    nodes: content.nodes,
    edges: content.edges,
    source: by.source,
    ...(by.restoredFrom !== undefined ? { restoredFrom: by.restoredFrom } : {}),
    byId: by.userId,
    byName: user?.name?.trim() || "Someone",
  });
  const old = await ctx.db
    .query("automationVersions")
    .withIndex("by_automation_and_number", (q) =>
      q.eq("automationId", automation._id).lte("number", number - VERSIONS_KEPT),
    )
    .take(50);
  for (const version of old) await ctx.db.delete(version._id);
  return number;
}

/** Removes every kept version of an automation that is being deleted. */
export async function deleteVersions(ctx: MutationCtx, automationId: Id<"automations">) {
  const versions = await ctx.db
    .query("automationVersions")
    .withIndex("by_automation_and_number", (q) => q.eq("automationId", automationId))
    .take(VERSIONS_KEPT + 50);
  for (const version of versions) await ctx.db.delete(version._id);
}
