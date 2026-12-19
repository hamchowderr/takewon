import { type AiUsage, costOfUsage, type Word, wordsFromSegments } from "@takewon/automation-core";
import { type ActionCtx } from "../../_generated/server";
import { joinWords, keepWords, MAX_WORDS } from "../moments";
import { signAgentToken } from "../../agent/reviewAgent";

// The model reads a long transcript; give it time.
const AGENT_TIMEOUT_MS = 240_000;
const WORDS_FILE_TIMEOUT_MS = 60_000;
const WORDS_FILE_LIMIT = 50_000_000;
const MAX_BATCH = 20;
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
export async function questionKey(body: Record<string, unknown>): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(body)),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A signed POST to the agent server, or null when it is not set up or not reachable. */
export async function postToAgent(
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
export async function sendBatch(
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
export async function askModel(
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
