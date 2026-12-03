// What a step's placeholders can read about the run itself, beyond files and earlier
// results (automation-core templates.ts lists them all). Each part is read only when the
// step's settings use it, so a step without these placeholders costs nothing extra.
import { readsPlaceholder, type TemplateContext, transcriptText } from "@takewon/automation-core";
import { components } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { wordsFor } from "./moments";

// A transcript longer than this is cut; a prompt has its own limit downstream.
const MAX_TRANSCRIPT = 200_000;

export async function runPlaceholders(
  ctx: QueryCtx,
  run: Doc<"runs">,
  settings: unknown,
): Promise<Pick<TemplateContext, "trigger" | "run" | "client" | "project">> {
  const trigger = { ...((run.trigger ?? {}) as Record<string, unknown>) };
  const filled: Pick<TemplateContext, "trigger" | "run" | "client" | "project"> = {
    trigger,
    run: {
      id: run._id,
      automation: run.automationName,
      started_at: new Date(run._creationTime).toISOString(),
    },
  };

  if (readsPlaceholder(settings, "trigger.transcript") && typeof trigger.file_url === "string") {
    const heard = await wordsFor(ctx, run.organizationId, trigger.file_url);
    if (heard) trigger.transcript = transcriptText(heard.words).slice(0, MAX_TRANSCRIPT);
  }

  if (readsPlaceholder(settings, "client")) {
    const client = run.clientId ? await ctx.db.get(run.clientId) : null;
    const team = client
      ? null
      : await ctx.runQuery(components.betterAuth.deletion.teamName, {
          organizationId: run.organizationId,
        });
    filled.client = { name: client?.name ?? `${team ?? "The team"}'s own brand` };
  }

  if (readsPlaceholder(settings, "project") && run.projectId) {
    const project = await ctx.db.get(run.projectId);
    const slot = run.deliverableId ? await ctx.db.get(run.deliverableId) : null;
    if (project) filled.project = { name: project.name, ...(slot ? { slot: slot.label } : {}) };
  }

  return filled;
}
