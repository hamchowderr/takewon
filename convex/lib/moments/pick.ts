import { guessCost } from "@takewon/automation-core";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { pickQuestion, type PickStep } from "../pickAsk";
import { PickError, wordsOfVideo, questionKey, sendBatch, askModel } from "./ask";

/** What moments.loadPick returns, spelled out so this file does not type itself from the API. */
type LoadedPick = PickStep & {
  organizationId: string;
  askedBy: string;
  videos: (Parameters<typeof wordsOfVideo>[2] & Parameters<typeof pickQuestion>[1])[];
};
type Question = { url: string; key: string; body: Record<string, unknown> };

/** One question per video, each kept under its key for a saved answer. */
export async function pickQuestions(ctx: ActionCtx, loaded: LoadedPick): Promise<Question[]> {
  const questions: Question[] = [];
  for (const video of loaded.videos) {
    const words = await wordsOfVideo(ctx, loaded.organizationId, video);
    if (words.length === 0) throw new PickError("No speech was heard in the video.");
    const body = pickQuestion(loaded, video, words);
    questions.push({ url: video.url, key: await questionKey(body), body });
  }
  return questions;
}

/** Answers kept from the same questions asked before, by key. */
export async function savedAnswersOf(
  ctx: ActionCtx,
  organizationId: string,
  questions: Question[],
) {
  const saved = await ctx.runQuery(internal.library.moments.savedAnswers, {
    organizationId,
    questions: questions.map(({ key }) => key),
  });
  return new Map(saved.map(({ question, answer }) => [question, answer]));
}

export function guessOf(questions: Question[], batching: boolean) {
  return questions.reduce(
    (sum, { body }) => sum + guessCost("", JSON.stringify(body).length, batching),
    0,
  );
}

/** Sends the questions as one batch; false when the agent server cannot batch them. */
export async function batchOff(
  ctx: ActionCtx,
  runStepId: Id<"runSteps">,
  loaded: LoadedPick,
  unanswered: Question[],
) {
  const batchId = await sendBatch(unanswered, loaded.askedBy, loaded.organizationId);
  if (!batchId) return false;
  await ctx.runMutation(internal.library.moments.waitForBatch, {
    runStepId,
    organizationId: loaded.organizationId,
    batchId,
  });
  return true;
}

/** Each video's answer: saved, or asked now and saved; what was asked is settled. */
export async function answerAll(
  ctx: ActionCtx,
  runStepId: Id<"runSteps">,
  loaded: LoadedPick,
  questions: Question[],
  saved: Map<string, string>,
) {
  // What the answers asked this time really cost, in micros.
  let spent = 0;
  const answers: { url: string; answer: string; key: string }[] = [];
  try {
    for (const question of questions) {
      let answer = saved.get(question.key);
      if (answer === undefined) {
        const asked = await askModel(question.body, loaded.askedBy, loaded.organizationId);
        answer = asked.answer;
        spent += asked.cost;
        await ctx.runMutation(internal.library.moments.saveAnswers, {
          organizationId: loaded.organizationId,
          answers: [{ question: question.key, answer }],
        });
      }
      answers.push({ url: question.url, answer, key: question.key });
    }
  } finally {
    if (questions.some(({ key }) => !saved.has(key))) {
      await ctx.runMutation(internal.agent.aiSpend.settle, { runStepId, micros: spent });
    }
  }
  return answers;
}
