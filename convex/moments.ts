import {
  type AiUsage,
  type AutomationEdge,
  type AutomationNode,
  costOfUsage,
  crowdedStretches,
  guessCost,
  momentSettings,
  sourceKey,
  type Word,
  wordsFromSegments,
  businessText,
} from "@takewon/automation-core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { advance, bookAgentRetry } from "./lib/runner";
import {
  heardFrom,
  joinWords,
  keepWords,
  MAX_WORDS,
  screenMapOf,
  splitWords,
  wordsFor,
} from "./lib/moments";
import { finishPicking } from "./lib/pickFinish";
import { carriedOutByOf, isPickKind, type PickStep, pickQuestion } from "./lib/pickAsk";
import { motionPlanOf } from "./lib/motion";
import { briefOf, startingItemOf } from "./lib/library";
import { startingFileName } from "./lib/outputs";
import { signAgentToken } from "./reviewAgent";
import { failStep } from "./lib/runNodes";
import { stepAt, stepsByNode } from "./lib/runSteps";

/**
 * The "pick" stage of the Best Moments and Chapters steps (see lib/moments.ts): gets each
 * video's words, asks the agent server's model to pick from the transcript, and hands the
 * answers back to the run, which checks every pick against the words itself.
 *
 * What a pick costs:
 * - The same question asked again (same transcript, settings and house rules, such as a
 *   run tried again or a rerun on the same upload) is answered from `pickAnswers`.
 * - A run nobody is watching (a trigger started it, not a person, and it is not a test)
 *   sends its questions as one batch at half the price (agent takewon/moments-batch.ts), and
 *   `checkBatch` looks for the answers, sooner at first and then less often. If the agent
 *   server cannot batch, or the batch fails or takes over a day, the pick asks the usual
 *   way.
 */

// The model reads a long transcript; give it time.
const AGENT_TIMEOUT_MS = 240_000;
const WORDS_FILE_TIMEOUT_MS = 60_000;
const WORDS_FILE_LIMIT = 50_000_000;
// A batch is usually answered within minutes; Anthropic gives up on one after 24 hours.
const FIRST_CHECK_MS = 60_000;
const LONGEST_CHECK_GAP_MS = 15 * 60_000;
const BATCH_GIVE_UP_MS = 25 * 60 * 60_000;
const MAX_BATCH = 20;
// Saved answers are forgotten after this long.
const ANSWER_DAYS = 30;

/** What the pick needs to know about a step waiting at "pick". */
export const loadPick = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "pick");
    if (!found) return null;
    const { step, run } = found;
    const node = (run.nodes as AutomationNode[]).find((candidate) => candidate.id === step.nodeId);
    if (!node || !isPickKind(node.kind)) return null;
    const jobs = (await Promise.all(step.jobIds.map((id) => ctx.db.get(id)))).filter(
      (job) => job !== null,
    );
    const videos = await videosToPick(ctx, run.organizationId, node, jobs);
    const settings = await ctx.db
      .query("teamSettings")
      .withIndex("by_organization", (q) => q.eq("organizationId", run.organizationId))
      .first();
    const fileName = startingFileName(run.trigger);
    const nodes = run.nodes as AutomationNode[];
    const edges = run.edges as AutomationEdge[];
    const asked: PickStep = {
      kind: node.kind,
      input: node.input,
      carriedOutBy: carriedOutByOf(node, nodes, edges),
      // For Plan Motion Graphics: the style of the Add Motion Graphics that will draw the plan.
      motion:
        node.kind === "motion-plan" ? await motionPlanOf(ctx, run, node.id, nodes, edges) : null,
      title: fileName ?? run.automationName,
      houseRules: houseRulesOf(settings),
      // The model the team picked in Settings > Agent; the agent server decides whether
      // picks can run on it.
      model: settings?.agent?.model ?? null,
      // The brief of the video the run started from (or of the file that was made from).
      brief: await briefOf(ctx, await startingItemOf(ctx, run)),
    };
    return {
      ...asked,
      organizationId: run.organizationId,
      askedBy: run.startedBy ?? "automation",
      unattended: run.startedBy === null && run.test === undefined,
      videos,
    };
  },
});

/** The house rules, then what the team said about its business. */
function houseRulesOf(settings: Doc<"teamSettings"> | null) {
  return [settings?.agent?.houseRules ?? "", businessText(settings?.business) ?? ""]
    .filter((part) => part.trim())
    .join("\n\n");
}

/** Each video the toolkit heard, with its words when kept, and moments already picked. */
async function videosToPick(
  ctx: QueryCtx,
  organizationId: string,
  node: AutomationNode,
  jobs: Doc<"jobs">[],
) {
  const settings = node.kind === "moments" ? momentSettings(node.input) : null;
  const skipPicked = settings?.skipPicked === true;
  const videos = [];
  for (const heard of heardFrom(jobs)) {
    const known = await wordsFor(ctx, organizationId, heard.url);
    const avoid = skipPicked
      ? await ctx.db
          .query("pickedMoments")
          .withIndex("by_source", (q) =>
            q.eq("organizationId", organizationId).eq("source", sourceKey(heard.url)),
          )
          .take(500)
      : [];
    // Busy slides are left for the model to pick around, like parts already used.
    const map = settings?.skipCrowded ? await screenMapOf(ctx, organizationId, heard.url) : null;
    const crowded = map ? crowdedStretches(map) : [];
    videos.push({
      url: heard.url,
      duration: heard.duration ?? known?.duration ?? 0,
      wordsFile: heard.wordsFile,
      segments: known ? null : heard.segments,
      words: known ? splitWords(known.words) : null,
      avoid: [...avoid.map(({ start, end }) => ({ start, end })), ...crowded].slice(0, 500),
    });
  }
  return videos;
}

/**
 * Keeps one part of a video's words (lib/moments.ts keepWords splits them). Part 0 clears
 * what was kept before, so a video heard again does not mix old and new parts.
 */
export const saveWords = internalMutation({
  args: {
    organizationId: v.string(),
    source: v.string(),
    duration: v.number(),
    words: v.array(v.object({ t: v.string(), s: v.number(), e: v.number() })),
    part: v.optional(v.number()),
    parts: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const source = sourceKey(args.source);
    const part = args.part ?? 0;
    const parts = args.parts ?? 1;
    const found = await ctx.db
      .query("spokenWords")
      .withIndex("by_source", (q) =>
        q.eq("organizationId", args.organizationId).eq("source", source),
      )
      .collect();
    for (const row of found) {
      if (part === 0 || (row.part ?? 0) === part) await ctx.db.delete(row._id);
    }
    await ctx.db.insert("spokenWords", { ...args, source, part, parts });
  },
});

/** Hands the model's answers back to the run, or fails the step with a plain reason. */
export const finishPick = internalMutation({
  args: {
    runStepId: v.id("runSteps"),
    answers: v.array(v.object({ url: v.string(), answer: v.string() })),
    // The saved answers' keys: forgotten when the step fails on them, so a retry asks anew.
    keys: v.optional(v.array(v.string())),
    error: v.optional(v.string()),
    // True when the failure may pass, so the step tries again while it has tries left.
    tryAgain: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const found = await stepAt(ctx, args.runStepId, "pick");
    if (!found) return;
    const { step, run } = found;
    if (args.error !== undefined && args.tryAgain) {
      if (await bookAgentRetry(ctx, run, step, args.error, "pick")) return;
    }
    if (args.error !== undefined) {
      const byNode = await stepsByNode(ctx, run._id);
      await failStep(ctx, run, step, byNode, args.error);
      await advance(ctx, run._id);
      return;
    }
    await finishPicking(ctx, run, step, args.answers);
    // An answer the step could not use is not kept: asked again, the model may do better.
    if ((await ctx.db.get(step._id))?.status === "failed") {
      await forgetAnswers(ctx, run.organizationId, args.keys ?? []);
    }
  },
});

async function forgetAnswers(ctx: MutationCtx, organizationId: string, keys: string[]) {
  for (const question of keys) {
    const found = await ctx.db
      .query("pickAnswers")
      .withIndex("by_question", (q) =>
        q.eq("organizationId", organizationId).eq("question", question),
      )
      .first();
    if (found) await ctx.db.delete(found._id);
  }
}

/** Saved answers to these questions (by SHA-256), from the last 30 days. */
export const savedAnswers = internalQuery({
  args: { organizationId: v.string(), questions: v.array(v.string()) },
  handler: async (ctx, args) => {
    const since = Date.now() - ANSWER_DAYS * 86_400_000;
    const found: { question: string; answer: string }[] = [];
    for (const question of args.questions) {
      const row = await ctx.db
        .query("pickAnswers")
        .withIndex("by_question", (q) =>
          q.eq("organizationId", args.organizationId).eq("question", question),
        )
        .first();
      if (row && row.savedAt >= since) found.push({ question, answer: row.answer });
    }
    return found;
  },
});

/** Keeps the model's answers, so the same questions are not paid for again. */
export const saveAnswers = internalMutation({
  args: {
    organizationId: v.string(),
    answers: v.array(v.object({ question: v.string(), answer: v.string() })),
  },
  handler: async (ctx, args) => {
    for (const { question, answer } of args.answers) {
      const found = await ctx.db
        .query("pickAnswers")
        .withIndex("by_question", (q) =>
          q.eq("organizationId", args.organizationId).eq("question", question),
        )
        .first();
      const row = { organizationId: args.organizationId, question, answer, savedAt: Date.now() };
      if (found) await ctx.db.replace(found._id, row);
      else await ctx.db.insert("pickAnswers", row);
    }
  },
});

/** Forgets saved answers more than 30 days old, a few hundred at a time. */
export const forgetOldAnswers = internalMutation({
  args: {},
  handler: async (ctx) => {
    const before = Date.now() - ANSWER_DAYS * 86_400_000;
    const old = await ctx.db
      .query("pickAnswers")
      .withIndex("by_saved", (q) => q.lt("savedAt", before))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    if (old.length === 500) await ctx.scheduler.runAfter(0, internal.moments.forgetOldAnswers, {});
  },
});

/** Notes the batch a step's questions went in, and when to look for its answers. */
export const waitForBatch = internalMutation({
  args: { runStepId: v.id("runSteps"), organizationId: v.string(), batchId: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.insert("pickBatches", { ...args, sentAt: Date.now(), checks: 0 });
    await ctx.scheduler.runAfter(FIRST_CHECK_MS, internal.moments.checkBatch, {
      runStepId: args.runStepId,
    });
  },
});

/** The batch a step waits on, and whether the step still waits for it. */
export const loadBatch = internalQuery({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const batch = await ctx.db
      .query("pickBatches")
      .withIndex("by_step", (q) => q.eq("runStepId", args.runStepId))
      .first();
    if (!batch) return null;
    const step = await ctx.db.get(args.runStepId);
    const run = step ? await ctx.db.get(step.runId) : null;
    const waiting =
      !!step &&
      step.status === "running" &&
      step.stage === "pick" &&
      !!run &&
      (run.status === "running" || run.status === "waiting");
    return {
      batchId: batch.batchId,
      organizationId: batch.organizationId,
      sentAt: batch.sentAt,
      waiting,
    };
  },
});

/** Looks again later, waiting twice as long each time up to 15 minutes. */
export const checkLater = internalMutation({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const batch = await ctx.db
      .query("pickBatches")
      .withIndex("by_step", (q) => q.eq("runStepId", args.runStepId))
      .first();
    if (!batch) return;
    const checks = batch.checks + 1;
    await ctx.db.patch(batch._id, { checks });
    await ctx.scheduler.runAfter(
      Math.min(FIRST_CHECK_MS * 2 ** checks, LONGEST_CHECK_GAP_MS),
      internal.moments.checkBatch,
      args,
    );
  },
});

/**
 * Done with a step's batch. When the step still waits, the pick runs again: the answers
 * the batch brought are saved by then, and any it did not bring are asked the usual way.
 */
export const endBatch = internalMutation({
  args: { runStepId: v.id("runSteps"), pickAgain: v.boolean() },
  handler: async (ctx, args) => {
    const batch = await ctx.db
      .query("pickBatches")
      .withIndex("by_step", (q) => q.eq("runStepId", args.runStepId))
      .first();
    if (batch) await ctx.db.delete(batch._id);
    if (args.pickAgain) {
      await ctx.scheduler.runAfter(0, internal.moments.pick, {
        runStepId: args.runStepId,
        live: true,
      });
    }
  },
});

/** The words in a toolkit transcript file of segments with word timestamps. */
export async function readWordsFile(url: string): Promise<Word[] | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(WORDS_FILE_TIMEOUT_MS) });
    if (!response.ok) return null;
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > WORDS_FILE_LIMIT) return null;
    return wordsFromSegments(await response.json());
  } catch {
    return null;
  }
}

export class PickError extends Error {}

/**
 * The agent could not answer this time (busy, out of reach, or an empty answer): the
 * step tries again later, on the team's retries, before it fails.
 */
export class AgentBusyError extends PickError {}

/** Whether a failure in asking the agent may pass if the step tries again. */
export function mayPass(error: unknown): boolean {
  return error instanceof AgentBusyError || !(error instanceof PickError);
}

/**
 * A video's words: kept from before, or read from what "listen" heard and kept for next
 * time. Throws a PickError with a plain reason when there are none.
 */
export async function wordsOfVideo(
  ctx: ActionCtx,
  organizationId: string,
  video: {
    url: string;
    duration: number;
    /** Kept words, split by `splitWords`. */
    words: Word[][] | null;
    segments: unknown;
    wordsFile: string | null;
  },
): Promise<Word[]> {
  let words: Word[] | null = video.words ? joinWords(video.words) : null;
  if (!words) {
    words =
      (Array.isArray(video.segments) ? wordsFromSegments(video.segments) : null) ??
      (video.wordsFile ? await readWordsFile(video.wordsFile) : null);
    if (!words) throw new PickError("Could not read the transcript the toolkit made.");
    if (words.length === 0) throw new PickError("No speech was heard in the video.");
    words = words.slice(0, MAX_WORDS);
    await keepWords(ctx, {
      organizationId,
      source: video.url,
      duration: video.duration || words[words.length - 1].end,
      words,
    });
  }
  if (words.length === 0) throw new PickError("No speech was heard in the video.");
  return words;
}

/** The question's SHA-256, which its saved answer is kept under. */
async function questionKey(body: Record<string, unknown>): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(body)),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A signed POST to the agent server, or null when it is not set up or not reachable. */
async function postToAgent(
  path: string,
  body: unknown,
  askedBy: string,
  timeoutMs = 60_000,
): Promise<Response | null> {
  const url = process.env.AGENT_URL;
  const secret = process.env.MASTRA_JWT_SECRET;
  if (!url || !secret) return null;
  try {
    return await fetch(new URL(path, url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await signAgentToken(secret, askedBy)}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return null;
  }
}

/** Sends the questions as one batch. Returns its id, or null to ask the usual way. */
async function sendBatch(
  questions: { key: string; body: Record<string, unknown> }[],
  askedBy: string,
  organizationId: string,
): Promise<string | null> {
  if (questions.length === 0 || questions.length > MAX_BATCH) return null;
  const response = await postToAgent(
    "/takewon/moments/batch",
    { organizationId, requests: questions.map(({ key, body }) => ({ id: key, request: body })) },
    askedBy,
  );
  if (!response?.ok) return null;
  const result = (await response.json().catch(() => null)) as { batchId?: unknown } | null;
  return typeof result?.batchId === "string" ? result.batchId : null;
}

/** What the agent server says an answer used, read leniently. */
export function usageOf(value: unknown): AiUsage {
  const usage = (value ?? {}) as Record<string, unknown>;
  const n = (key: string) => (typeof usage[key] === "number" ? (usage[key] as number) : 0);
  return {
    inputTokens: n("inputTokens"),
    outputTokens: n("outputTokens"),
    cacheReadTokens: n("cacheReadTokens"),
    cacheWriteTokens: n("cacheWriteTokens"),
  };
}

/** What one answer cost, from what the agent server reported with it, in micros. */
export function answerCost(result: { usage?: unknown; model?: unknown }, batch = false): number {
  // No model named: priced as the dearest, so the run's limit still holds.
  const model = typeof result.model === "string" ? result.model : "";
  return costOfUsage(model, usageOf(result.usage), batch);
}

/**
 * Asks the agent server's model to pick from one transcript. Returns its answer as text,
 * and what it cost in millionths of a dollar.
 */
async function askModel(
  body: Record<string, unknown>,
  askedBy: string,
  organizationId: string,
): Promise<{ answer: string; cost: number }> {
  const url = process.env.AGENT_URL;
  const secret = process.env.MASTRA_JWT_SECRET;
  if (!url || !secret) {
    throw new PickError(
      "The agent is not set up on this dashboard yet, and it is what picks. Whoever runs the dashboard sets AGENT_URL and MASTRA_JWT_SECRET for Convex.",
    );
  }
  let response: Response;
  try {
    response = await fetch(new URL("/takewon/moments", url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await signAgentToken(secret, askedBy)}`,
      },
      // The team, so the agent server uses the team's own Anthropic key when it has one.
      body: JSON.stringify({ ...body, organizationId }),
      signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
    });
  } catch {
    throw new AgentBusyError("The agent could not be reached to pick.");
  }
  const result = (await response.json().catch(() => null)) as {
    answer?: unknown;
    usage?: unknown;
    model?: unknown;
  } | null;
  if (!response.ok || typeof result?.answer !== "string" || result.answer.trim() === "") {
    throw new AgentBusyError("The agent did not answer when asked to pick.");
  }
  return { answer: result.answer, cost: answerCost(result) };
}

/**
 * The pick itself: words for each video, then one question to the model per video,
 * answered from a saved answer, a batch (unattended runs) or the model straight away.
 * `live` skips the batch, once a batch has been tried.
 */
export const pick = internalAction({
  args: { runStepId: v.id("runSteps"), live: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const loaded = await ctx.runQuery(internal.moments.loadPick, { runStepId: args.runStepId });
    if (!loaded) return;
    const finish = (
      answers: { url: string; answer: string; key?: string }[],
      error?: string,
      tryAgain?: boolean,
    ) =>
      ctx.runMutation(internal.moments.finishPick, {
        runStepId: args.runStepId as Id<"runSteps">,
        answers: answers.map(({ url, answer }) => ({ url, answer })),
        keys: answers.flatMap(({ key }) => (key ? [key] : [])),
        ...(error !== undefined ? { error } : {}),
        ...(tryAgain ? { tryAgain } : {}),
      });
    try {
      const questions = await pickQuestions(ctx, loaded);
      const saved = await savedAnswersOf(ctx, loaded.organizationId, questions);
      const unanswered = questions.filter(({ key }) => !saved.has(key));
      const batching = unanswered.length > 0 && loaded.unattended && !args.live;
      // Hold a generous guess against the run's AI limit before asking anything.
      if (unanswered.length > 0) {
        const held = await ctx.runMutation(internal.aiSpend.hold, {
          runStepId: args.runStepId,
          micros: guessOf(unanswered, batching),
        });
        if (!held.ok) throw new PickError(held.message);
      }
      if (batching && (await batchOff(ctx, args.runStepId, loaded, unanswered))) return;
      await finish(await answerAll(ctx, args.runStepId, loaded, questions, saved));
    } catch (error) {
      await finish(
        [],
        error instanceof PickError ? error.message : "Picking failed.",
        mayPass(error),
      );
    }
  },
});

type LoadedPick = NonNullable<FunctionReturnType<typeof internal.moments.loadPick>>;
type Question = { url: string; key: string; body: Record<string, unknown> };

/** One question per video, each kept under its key for a saved answer. */
async function pickQuestions(ctx: ActionCtx, loaded: LoadedPick): Promise<Question[]> {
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
async function savedAnswersOf(ctx: ActionCtx, organizationId: string, questions: Question[]) {
  const saved = await ctx.runQuery(internal.moments.savedAnswers, {
    organizationId,
    questions: questions.map(({ key }) => key),
  });
  return new Map(saved.map(({ question, answer }) => [question, answer]));
}

function guessOf(questions: Question[], batching: boolean) {
  return questions.reduce(
    (sum, { body }) => sum + guessCost("", JSON.stringify(body).length, batching),
    0,
  );
}

/** Sends the questions as one batch; false when the agent server cannot batch them. */
async function batchOff(
  ctx: ActionCtx,
  runStepId: Id<"runSteps">,
  loaded: LoadedPick,
  unanswered: Question[],
) {
  const batchId = await sendBatch(unanswered, loaded.askedBy, loaded.organizationId);
  if (!batchId) return false;
  await ctx.runMutation(internal.moments.waitForBatch, {
    runStepId,
    organizationId: loaded.organizationId,
    batchId,
  });
  return true;
}

/** Each video's answer: saved, or asked now and saved; what was asked is settled. */
async function answerAll(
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
        await ctx.runMutation(internal.moments.saveAnswers, {
          organizationId: loaded.organizationId,
          answers: [{ question: question.key, answer }],
        });
      }
      answers.push({ url: question.url, answer, key: question.key });
    }
  } finally {
    if (questions.some(({ key }) => !saved.has(key))) {
      await ctx.runMutation(internal.aiSpend.settle, { runStepId, micros: spent });
    }
  }
  return answers;
}

/** Looks for a batch's answers; saves them and picks again once they are in. */
export const checkBatch = internalAction({
  args: { runStepId: v.id("runSteps") },
  handler: async (ctx, args) => {
    const batch = await ctx.runQuery(internal.moments.loadBatch, args);
    if (!batch) return;
    if (!batch.waiting) {
      await ctx.runMutation(internal.moments.endBatch, { ...args, pickAgain: false });
      return;
    }
    const response = await postToAgent(
      "/takewon/moments/batch/answers",
      { batchId: batch.batchId, organizationId: batch.organizationId },
      "automation",
    );
    const result = response?.ok
      ? ((await response.json().catch(() => null)) as {
          pending?: unknown;
          answers?: { id?: unknown; answer?: unknown; usage?: unknown; model?: unknown }[];
        } | null)
      : null;
    const answers = Array.isArray(result?.answers) ? result.answers : null;
    // Still working, or not reachable just now: look again later, up to a day.
    if (!answers && Date.now() - batch.sentAt < BATCH_GIVE_UP_MS && response?.status !== 409) {
      await ctx.runMutation(internal.moments.checkLater, args);
      return;
    }
    const good = (answers ?? []).flatMap(({ id, answer }) =>
      typeof id === "string" && typeof answer === "string" && answer.trim() !== ""
        ? [{ question: id, answer }]
        : [],
    );
    // Every answer the batch gave was paid for, at the batch price, even one not usable.
    if (answers) {
      await ctx.runMutation(internal.aiSpend.settle, {
        runStepId: args.runStepId,
        micros: answers.reduce((sum, one) => sum + answerCost(one, true), 0),
      });
    }
    if (good.length > 0) {
      await ctx.runMutation(internal.moments.saveAnswers, {
        organizationId: batch.organizationId,
        answers: good,
      });
    }
    await ctx.runMutation(internal.moments.endBatch, { ...args, pickAgain: true });
  },
});
