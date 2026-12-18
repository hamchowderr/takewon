// Starting a run from outside the run engine; lib/runCreate.ts creates it.
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { startRunWith } from "./runCreate";
import type { RunOptions, TriggerKind } from "./runRecord";
import { advance } from "./runner";

/**
 * True when `automationId` already has a run on `uploadId` that a trigger of `kind` started.
 * A file uploaded into a watched folder reaches an automation both as an upload and as a
 * new file in the folder; each automation starts once for it, whichever came first.
 */
export async function startedForUpload(
  ctx: MutationCtx,
  automationId: Id<"automations">,
  uploadId: Id<"uploads">,
  kind: "upload" | "folder",
): Promise<boolean> {
  const runs = await ctx.db
    .query("runs")
    .withIndex("by_upload", (q) => q.eq("uploadId", uploadId))
    .take(200);
  return runs.some((run) => run.automationId === automationId && run.triggerKind === kind);
}

/** Starts a run of an automation and its first steps: see startRunWith. */
export function startRun(
  ctx: MutationCtx,
  automation: Doc<"automations">,
  triggerKind: TriggerKind,
  trigger: Record<string, unknown>,
  startedBy: string | null,
  options: RunOptions = {},
) {
  return startRunWith(advance, ctx, automation, triggerKind, trigger, startedBy, options);
}
