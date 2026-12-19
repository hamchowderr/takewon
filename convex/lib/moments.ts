import {
  type AutomationNode,
  durationOf,
  getPlatform,
  momentSettings,
  SCREENS_EVERY,
  type ScreenMap,
  screenMapFrom,
  sourceKey,
  type Word,
} from "@takewon/automation-core";
import { readPauses } from "@takewon/step-catalog";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { startStageWork } from "./stageWork";
import { enqueueAll } from "./stepJobs";
import { failStep } from "./stepFail";
import { stepsByNode } from "./runSteps";

/**
 * The Best Moments and Chapters steps in a run. Both start the same way: each video is
 * transcribed on the team's toolkit with word timestamps ("listen"; a video transcribed
 * before is not done again), then the model picks from the transcript ("pick", in
 * convex/library/moments.ts, which calls the agent server). Best Moments then cuts what was
 * picked ("cut") like Clips for a platform does; Chapters is done once they are placed.
 */

// One step takes this many videos at most: each one is a call to the model.
export const MAX_VIDEOS_PER_PICK_STEP = 5;
// A transcript this long, in words, is kept (about three hours of speech).
export const MAX_WORDS = 30_000;
// Words kept in one spokenWords row: a Convex list holds 8,192 items.
export const WORDS_PER_ROW = 5_000;

/**
 * Words split into lists of at most WORDS_PER_ROW, so a query or mutation can return a long
 * transcript: Convex refuses a returned list longer than 8,192 items. `joinWords` puts
 * them back together in the action that reads them.
 */
export function splitWords<T>(words: T[]): T[][] {
  const parts: T[][] = [];
  for (let at = 0; at < words.length; at += WORDS_PER_ROW) {
    parts.push(words.slice(at, at + WORDS_PER_ROW));
  }
  return parts;
}

/** The words `splitWords` split, in order. */
export function joinWords<T>(parts: T[][]): T[] {
  return parts.flat();
}

/** The request that finds a video's pauses: a third of a second of quiet or longer. */
export function silenceRequest(url: string): Record<string, unknown> {
  return { media_url: url, duration: 0.3, noise: "-35dB", mono: true };
}

/** The request that transcribes a video with each word's timing, to a file. */
export function listenRequest(url: string): Record<string, unknown> {
  return {
    media_url: url,
    include_text: false,
    include_srt: false,
    include_segments: true,
    word_timestamps: true,
    // The words of a long video are far more than a job's result can hold, so the
    // toolkit writes them to a file and hands back its link.
    response_type: "cloud",
  };
}

export async function wordsFor(
  ctx: QueryCtx,
  organizationId: string,
  url: string,
): Promise<{ words: Word[]; duration: number } | null> {
  const rows = await ctx.db
    .query("spokenWords")
    .withIndex("by_source", (q) =>
      q.eq("organizationId", organizationId).eq("source", sourceKey(url)),
    )
    .collect();
  if (rows.length === 0) return null;
  rows.sort((a, b) => (a.part ?? 0) - (b.part ?? 0));
  // A video whose parts are not all saved yet counts as not heard.
  const parts = rows[0].parts ?? 1;
  if (rows.length !== parts || rows.some((row, index) => (row.part ?? 0) !== index)) return null;
  return {
    duration: rows[0].duration,
    words: rows.flatMap((row) =>
      row.words.map((word) => ({ text: word.t, start: word.s, end: word.e })),
    ),
  };
}

/** Keeps a video's words (up to MAX_WORDS) so it is not transcribed again, in rows of WORDS_PER_ROW. */
export async function keepWords(
  ctx: ActionCtx,
  video: { organizationId: string; source: string; duration: number; words: Word[] },
): Promise<void> {
  const kept = video.words.slice(0, MAX_WORDS);
  const parts = Math.max(1, Math.ceil(kept.length / WORDS_PER_ROW));
  for (let part = 0; part < parts; part++) {
    await ctx.runMutation(internal.library.moments.saveWords, {
      organizationId: video.organizationId,
      source: video.source,
      duration: video.duration,
      part,
      parts,
      words: kept
        .slice(part * WORDS_PER_ROW, (part + 1) * WORDS_PER_ROW)
        .map((word) => ({ t: word.text, s: word.start, e: word.end })),
    });
  }
}

/** What a video shows every few seconds, when it was looked at before. */
export async function screenMapOf(
  ctx: QueryCtx,
  organizationId: string,
  url: string,
): Promise<ScreenMap | null> {
  const row = await ctx.db
    .query("screenMaps")
    .withIndex("by_source", (q) =>
      q.eq("organizationId", organizationId).eq("source", sourceKey(url)),
    )
    .first();
  return row ? { every: row.every, kinds: row.kinds } : null;
}

/** First stage: read each video's details and transcribe the ones not heard before. */
export async function startListening(
  ctx: MutationCtx,
  run: Doc<"runs">,
  node: AutomationNode,
  step: Doc<"runSteps">,
  byNode: Map<string, Doc<"runSteps">>,
  inputs: string[],
) {
  if (node.kind === "moments" && !getPlatform(node.input.platform)) {
    await failStep(ctx, run, step, byNode, "Pick a platform for the clips.");
    return;
  }
  if (inputs.length === 0) {
    await failStep(ctx, run, step, byNode, "No video reached this step.");
    return;
  }
  if (inputs.length > MAX_VIDEOS_PER_PICK_STEP) {
    await failStep(
      ctx,
      run,
      step,
      byNode,
      `${inputs.length} videos reached this step; the most it takes at once is ${MAX_VIDEOS_PER_PICK_STEP}.`,
    );
    return;
  }
  const wanted: { stepId: string; input: unknown }[] = [];
  for (const url of inputs) {
    wanted.push({ stepId: "media-metadata", input: { media_url: url } });
    // Clean Up Pauses And Retakes also needs where the toolkit hears silence.
    if (node.kind === "cleanup")
      wanted.push({ stepId: "media-silence-detect", input: silenceRequest(url) });
    if (!(await wordsFor(ctx, run.organizationId, url))) {
      wanted.push({ stepId: "media-transcribe", input: listenRequest(url) });
    }
    // Best Moments that skips crowded slides needs to know where they are, once a video.
    if (
      node.kind === "moments" &&
      momentSettings(node.input).skipCrowded &&
      !(await screenMapOf(ctx, run.organizationId, url))
    ) {
      wanted.push({ stepId: "video-screens", input: { media_url: url, every: SCREENS_EVERY } });
    }
  }
  const queued = await enqueueAll(ctx, run, step, wanted);
  if (!queued.ok) {
    await failStep(ctx, run, step, byNode, queued.message);
    return;
  }
  await ctx.db.patch(step._id, {
    status: "running",
    stage: "listen",
    jobIds: queued.jobIds,
    startedAt: Date.now(),
  });
}

/** After "listen": hands the transcripts to the model, unless a job could not be done. */
export async function finishListening(
  ctx: MutationCtx,
  run: Doc<"runs">,
  step: Doc<"runSteps">,
  jobs: Doc<"jobs">[],
) {
  // Finding slides is a help, not a need: without it the moments are picked as usual and
  // the step says why (pickFinish.ts).
  const failed = jobs.find((job) => job.status === "failed" && job.stepId !== "video-screens");
  if (failed) {
    const what = failed.stepId === "media-transcribe" ? "transcribe" : "read";
    await failStep(
      ctx,
      run,
      step,
      await stepsByNode(ctx, run._id),
      `Could not ${what} the video: ${failed.error ?? "the toolkit gave no reason."}`,
    );
    return;
  }
  const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
  if (node?.kind === "broll") {
    // Add B-Roll needs no AI: it goes on to find footage for what was said.
    await ctx.db.patch(step._id, { stage: "match" });
    await startStageWork(ctx, internal.library.broll.match, { runStepId: step._id }, false);
    return;
  }
  await keepScreenMaps(ctx, run.organizationId, jobs);
  await ctx.db.patch(step._id, { stage: "pick" });
  await startStageWork(ctx, internal.library.moments.pick, { runStepId: step._id }, false);
}

/** Keeps what each video showed, so it is not looked at again. */
async function keepScreenMaps(ctx: MutationCtx, organizationId: string, jobs: Doc<"jobs">[]) {
  for (const job of jobs) {
    if (job.stepId !== "video-screens" || job.status !== "done") continue;
    const map = screenMapFrom(job.result);
    const url = (job.input as { media_url?: unknown }).media_url;
    if (!map || typeof url !== "string") continue;
    if (await screenMapOf(ctx, organizationId, url)) continue;
    await ctx.db.insert("screenMaps", { organizationId, source: sourceKey(url), ...map });
  }
}

/** What the "listen" jobs found about one video. */
export interface Heard {
  url: string;
  duration: number | null;
  /** The file holding its words, when it was transcribed in this run. */
  wordsFile: string | null;
  /** The words, when the toolkit handed them back in its answer. */
  segments: unknown;
  metadata: unknown;
  /** Where the toolkit heard silence, when a "cleanup" step asked. */
  pauses: { start: number; end: number }[] | null;
}

/** The videos of a step at "pick", in the order they reached it, with what was heard. */
export function heardFrom(jobs: Doc<"jobs">[]): Heard[] {
  const byUrl = new Map<string, Heard>();
  for (const job of jobs) {
    const url = (job.input as { media_url?: unknown }).media_url;
    if (typeof url !== "string") continue;
    const heard = byUrl.get(url) ?? {
      url,
      duration: null,
      wordsFile: null,
      segments: null,
      metadata: null,
      pauses: null,
    };
    if (job.stepId === "media-metadata") {
      heard.metadata = job.result;
      heard.duration = durationOf(job.result);
    } else if (job.stepId === "media-transcribe") {
      const result = (job.result ?? {}) as { segments_url?: unknown; segments?: unknown };
      heard.wordsFile = typeof result.segments_url === "string" ? result.segments_url : null;
      heard.segments = result.segments ?? null;
    } else if (job.stepId === "media-silence-detect" && job.status === "done") {
      heard.pauses = readPauses(job.result);
    }
    byUrl.set(url, heard);
  }
  return [...byUrl.values()];
}

export interface PickAnswer {
  url: string;
  /** The model's answer, as text. */
  answer: string;
}
