// "Insert data" beside a step's prompt: the automation's last run, as the values each
// placeholder would read (automation-core insert-data.ts builds the rows from it).
import { flattenForInsert, type LastRunData, transcriptText } from "@takewon/automation-core";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { query } from "./_generated/server";
import { isMember } from "./lib/authz";
import { wordsFor } from "./lib/moments";

export const lastRun = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args): Promise<LastRunData | null> => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation || !(await isMember(ctx, automation.organizationId))) return null;
    const run = await ctx.db
      .query("runs")
      .withIndex("by_automation", (q) => q.eq("automationId", args.automationId))
      .order("desc")
      .first();
    if (!run) return null;

    const started = { ...((run.trigger ?? {}) as Record<string, unknown>) };
    if (typeof started.file_url === "string") {
      const heard = await wordsFor(ctx, run.organizationId, started.file_url);
      if (heard) started.transcript = transcriptText(heard.words);
    }
    const trigger = flattenForInsert(started, "");

    const client = run.clientId ? await ctx.db.get(run.clientId) : null;
    const team = client
      ? null
      : await ctx.runQuery(components.betterAuth.deletion.teamName, {
          organizationId: run.organizationId,
        });
    const project = run.projectId ? await ctx.db.get(run.projectId) : null;
    const slot = run.deliverableId ? await ctx.db.get(run.deliverableId) : null;
    const filled: Record<string, string> = {
      "run.automation": run.automationName,
      "run.started_at": new Date(run._creationTime).toISOString(),
      "client.name": client?.name ?? `${team ?? "The team"}'s own brand`,
      ...(project ? { "project.name": project.name } : {}),
      ...(slot ? { "project.slot": slot.label } : {}),
    };

    const steps: LastRunData["steps"] = {};
    const runSteps = await ctx.db
      .query("runSteps")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .take(200);
    for (const step of runSteps) {
      if (step.status !== "done") continue;
      const only =
        step.answer === undefined && step.jobIds.length === 1
          ? await ctx.db.get(step.jobIds[0])
          : null;
      const made: Record<string, string> = {};
      if (step.outputs.length) {
        made.urls = `${step.outputs.length} file${step.outputs.length === 1 ? "" : "s"}`;
      }
      flattenForInsert(step.answer ?? only?.result, "result", made);
      steps[step.nodeId] = made;
    }
    return { trigger, run: filled, steps };
  },
});
