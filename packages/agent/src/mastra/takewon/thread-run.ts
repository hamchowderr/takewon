import type { TurnContextSection } from "../lib/turn-context";
import { TURN_USER_KEY } from "../lib/turn-user";
import { dash, dashFor, NotConnected } from "./convex";

/**
 * # The run a chat thread is about
 *
 * The dashboard posts "Approval test finished" or "… is waiting for your approval" in a
 * team's channel, and people reply under it: "@takewon which files did this make?". The
 * agent only gets the reply, so on its own it can't tell which run "this" is. The chat
 * app's handler puts the thread on the request (THREAD_KEY), and this section asks the
 * dashboard which run the post at the top of the thread is about (`chatAlerts.threadRun`,
 * as the person, so only their own team's runs are found).
 */

/** Request-context key for the chat thread a message is in: `{ app, thread }`. */
export const THREAD_KEY = "takewon.chatThread";

export type ChatThread = { app: "teams" | "slack" | "discord" | "telegram"; thread: string };

type ThreadRun = {
  runId: string;
  automationId: string;
  automation: string;
  status: string;
  said: string | null;
};

const FRESH_MS = 30_000;
const found = new Map<string, { at: number; run: ThreadRun | null }>();

/** For tests: forget what was looked up. */
export function forgetThreadRuns(): void {
  found.clear();
}

async function runFor(userId: string, where: ChatThread): Promise<ThreadRun | null> {
  const key = `${userId}:${where.app}:${where.thread}`;
  const kept = found.get(key);
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.run;
  let client: ReturnType<typeof dashFor>["client"];
  try {
    client = dashFor(userId).client;
  } catch (caught) {
    if (caught instanceof NotConnected) return null;
    throw caught;
  }
  try {
    const run = (await client.query(dash.review.chatAlerts.threadRun, where)) as ThreadRun | null;
    found.set(key, { at: Date.now(), run });
    return run;
  } catch {
    // The thread note is a help, never a reason for the answer to fail.
    return null;
  }
}

function threadOf(value: unknown): ChatThread | null {
  const where = value as Partial<ChatThread> | undefined;
  return where && typeof where.app === "string" && typeof where.thread === "string"
    ? (where as ChatThread)
    : null;
}

export const threadRunSection: TurnContextSection = async ({ requestContext }) => {
  const where = threadOf(requestContext?.get(THREAD_KEY));
  const userId = requestContext?.get(TURN_USER_KEY);
  if (!where || typeof userId !== "string") return undefined;
  const run = await runFor(userId, where);
  if (!run) return undefined;
  const post = run.said ? `takewon's post "${run.said}"` : "takewon's post";
  return [
    `This message is a reply in a thread under ${post}, which is about a run of the automation "${run.automation}" (automation ${run.automationId}, run ${run.runId}, now ${run.status}).`,
    'When they say "this run", "it" or "these files", they mean that run: call check_run with that runId before answering.',
  ].join(" ");
};
