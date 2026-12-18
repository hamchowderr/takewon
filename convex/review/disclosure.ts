import { type AutomationNode, type Word, wordsFromSegments } from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "../_generated/server";

import { heardFrom, keepWords, MAX_WORDS, wordsFor } from "../lib/moments";
import { readWordsFile } from "../lib/moments/ask";
import { advance } from "../lib/runner";
import { stepAt, stepsByNode } from "../lib/runSteps";
import { startToolkitStep } from "../lib/runToolkitStep";
import { startSubtitles } from "../lib/subtitles";

/**
 * The "hear" stage of a step that keeps a paid creator's ad disclosure in every cut (see
 * lib/disclosure.ts): reads in the words the toolkit heard in each video and keeps them,
 * then queues the step's jobs. A video whose words cannot be read is cut as if nothing
 * was said in it, and the run page says no disclosure was heard.
 */

export const loadHear = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "hear");
    if (!found) return null;
    const { step, run } = found;
    const jobs = (await Promise.all(step.jobIds.map((id) => ctx.db.get(id)))).filter(
      (job) => job !== null,
    );
    const videos = [];
    for (const heard of heardFrom(jobs)) {
      if (await wordsFor(ctx, run.organizationId, heard.url)) continue;
      videos.push({ url: heard.url, wordsFile: heard.wordsFile, segments: heard.segments });
    }
    return { organizationId: run.organizationId, videos };
  },
});

export const finishHear = internalMutation({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "hear");
    if (!found) return;
    const { step, run } = found;
    await finishHearing(ctx, run, step);
  },
});

export const hear = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.review.disclosure.loadHear, args);
    if (!loaded) return;
    for (const video of loaded.videos) {
      const words: Word[] | null =
        (Array.isArray(video.segments) ? wordsFromSegments(video.segments) : null) ??
        (video.wordsFile ? await readWordsFile(video.wordsFile) : null);
      if (!words) continue;
      const kept = words.slice(0, MAX_WORDS);
      await keepWords(ctx, {
        organizationId: loaded.organizationId,
        source: video.url,
        duration: kept[kept.length - 1]?.end ?? 0,
        words: kept,
      });
    }
    await ctx.runMutation(internal.review.disclosure.finishHear, args);
  },
});

/**
 * After a step's videos were transcribed to find a paid-ad disclosure ("hear", see
 * lib/disclosure.ts): queues its jobs, which now get the words.
 */
async function finishHearing(ctx: MutationCtx, run: Doc<"runs">, step: Doc<"runSteps">) {
  const byNode = await stepsByNode(ctx, run._id);
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  if (!node) return;
  if (node.kind === "subtitles") await startSubtitles(ctx, run, node, step, byNode);
  else await startToolkitStep(ctx, run, node, step, byNode, undefined, true);
  await advance(ctx, run._id);
}
