// "Insert data" beside a step's prompt: the automation's last run, as the values each
// placeholder would read (automation-core insert-data.ts builds the rows from it).
import { flattenForInsert, type LastRunData, transcriptText } from "@takewon/automation-core";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { query } from "./_generated/server";
import { isMember } from "./lib/teamAuthz";
import { wordsFor } from "./lib/moments";

// How many recent runs a step's values are looked for in, newest first.
const RECENT_RUNS = 10;

/**
 * The automation's last run, and for each step the values from the newest run that
 * finished it. A test of one step counts, so an Agent step's tested answer shows for the
 * steps after it until a real run gets that far.
 */
export const lastRun = query({
  args: { automationId: v.id("automations") },
  handler: async (ctx, args): Promise<LastRunData | null> => {
    const automation = await ctx.db.get(args.automationId);
    if (!automation || !(await isMember(ctx, automation.organizationId))) return null;
    const recent = await ctx.db
      .query("runs")
      .withIndex("by_automation", (q) => q.eq("automationId", args.automationId))
      .order("desc")
      .take(RECENT_RUNS);
    const run = recent[0];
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
    for (const each of recent) {
      const runSteps = await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", each._id))
        .take(200);
      for (const step of runSteps) {
        if (step.status !== "done" || steps[step.nodeId]) continue;
        const only =
          step.answer === undefined && step.jobIds.length === 1
            ? await ctx.db.get(step.jobIds[0])
            : null;
        const made: Record<string, string> = {};
        if (step.outputs.length) {
          made.urls = `${step.outputs.length} file${step.outputs.length === 1 ? "" : "s"}`;
        }
        flattenForInsert(step.answer ?? only?.result, "result", made);
        // An Agent step's answer for a file: with once per file, the first file's.
        if (step.answer !== undefined) {
          const files = (step.answer as { files?: unknown }).files;
          const first = Array.isArray(files) ? (files[0] as Record<string, unknown>) : null;
          const answer = first
            ? Object.fromEntries(Object.entries(first).filter(([key]) => key !== "file"))
            : step.answer;
          flattenForInsert(answer, "answer", made);
        }
        steps[step.nodeId] = made;
      }
    }
    return { trigger, run: filled, steps };
  },
});
