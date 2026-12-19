import {
  teamFolder,
  toSrt,
  translatedSubtitleCues,
  type TimedWord,
  type Word,
} from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { TranslateError, translateVideo } from "./captionTranslation";
import { BucketError, bucketOf, putText } from "../lib/bucket";
import { joinWords, splitWords, wordsFor } from "../lib/moments";
import { advance } from "../lib/runner";
import { finishSubtitles, keptTranslation } from "../lib/subtitles";
import { failStep } from "../lib/stepFail";
import { stepAt, stepsByNode } from "../lib/runSteps";

/**
 * The "translate" stage of a Translate Subtitles step (see lib/subtitles.ts): each video's
 * words translated into each language (the same kept translations "Caption video" uses),
 * cut into subtitle cues, and written as SRT files in the team's folder, under
 * Subtitles/<automation>/, where Files shows them.
 */

const FOLDER = "Subtitles/";

export const load = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "translate");
    if (!found) return null;
    const { step, run } = found;
    const files = [];
    for (const file of step.subtitles ?? []) {
      const heard = await wordsFor(ctx, run.organizationId, file.source);
      const kept = await keptTranslation(ctx, run.organizationId, file.source, file.language);
      files.push({ ...file, words: splitWords(heard?.words ?? []), kept: kept?.lines ?? null });
    }
    return {
      organizationId: run.organizationId,
      askedBy: run.startedBy ?? "automation",
      automationName: run.automationName,
      files,
    };
  },
});

const written = v.object({
  source: v.string(),
  language: v.string(),
  name: v.string(),
  key: v.optional(v.string()),
  link: v.optional(v.string()),
});

export const done = internalMutation({
  args: { runStepId: v.id("runSteps"), subtitles: v.array(written), silent: v.number() },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "translate", { live: false });
    if (!found) return;
    const { step, run } = found;
    const note =
      args.silent > 0
        ? args.silent === 1
          ? "No speech was heard in 1 video, so it has no subtitles."
          : `No speech was heard in ${args.silent} videos, so they have no subtitles.`
        : null;
    await finishSubtitles(ctx, run, step, await stepsByNode(ctx, run._id), args.subtitles, note);
    await advance(ctx, run._id);
  },
});

export const fail = internalMutation({
  args: { runStepId: v.id("runSteps"), message: v.string() },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "translate", { live: false });
    if (!found) return;
    const { step, run } = found;
    await failStep(ctx, run, step, await stepsByNode(ctx, run._id), args.message);
    await advance(ctx, run._id);
  },
});

/** The address a file in the bucket is opened by, the way the toolkit links its results. */
export function linkOfKey(
  storage: { endpoint: string | null; bucket: string; publicUrl: string | null },
  key: string,
): string | undefined {
  const path = key.split("/").map(encodeURIComponent).join("/");
  const open = storage.publicUrl?.trim().replace(/\/+$/, "");
  if (open) return `${open}/${path}`;
  const endpoint = storage.endpoint?.trim().replace(/\/+$/, "");
  return endpoint ? `${endpoint}/${storage.bucket}/${path}` : undefined;
}

export const translate = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.review.subtitleTranslation.load, args);
    if (!loaded) return;
    try {
      const connection = await ctx.runQuery(internal.library.storage.load, {
        organizationId: loaded.organizationId,
      });
      if (!connection?.storage) {
        throw new TranslateError(
          "Subtitles are kept in your team's storage, and your toolkit has none set up. Connect storage on the Toolkit page.",
        );
      }
      const bucket = await bucketOf(connection);
      const folder = `${FOLDER}${(loaded.automationName.trim() || "Automation").replace(/[/\\]/g, "-")}/`;
      const subtitles = [];
      const silent = new Set<string>();
      for (const file of loaded.files) {
        const words: Word[] = joinWords(file.words);
        const { kept, source, language, name } = file;
        const entry = { source, language, name };
        if (words.length === 0) {
          silent.add(file.source);
          subtitles.push(entry);
          continue;
        }
        let lines: TimedWord[][] | null = kept;
        if (!lines) {
          const made = await translateVideo(
            ctx,
            args.runStepId,
            loaded.organizationId,
            loaded.askedBy,
            words,
            file.language,
          );
          lines = made.lines;
          await ctx.runMutation(internal.review.captionTranslation.save, {
            organizationId: loaded.organizationId,
            video: file.source,
            language: file.language,
            lines,
            aiSpent: made.cost,
          });
        }
        const key = `${folder}${file.name}`;
        await putText(
          bucket,
          key,
          toSrt(translatedSubtitleCues(lines, file.language)),
          "application/x-subrip; charset=utf-8",
        );
        const link = linkOfKey(connection.storage, `${teamFolder(loaded.organizationId)}${key}`);
        subtitles.push({ ...entry, key, ...(link ? { link } : {}) });
      }
      await ctx.runMutation(internal.review.subtitleTranslation.done, {
        runStepId: args.runStepId,
        subtitles,
        silent: silent.size,
      });
    } catch (error) {
      await ctx.runMutation(internal.review.subtitleTranslation.fail, {
        runStepId: args.runStepId,
        message:
          error instanceof TranslateError
            ? error.message
            : error instanceof BucketError
              ? `The subtitle file could not be put in your team's storage: ${error.message}`
              : "The subtitles could not be made. Run it again in a moment.",
      });
    }
  },
});
