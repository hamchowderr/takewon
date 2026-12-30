// For tests: the emails queued through lib/emailQueue.ts, in the shape of the
// _scheduled_functions rows tests read before emails went through the outbound pool.
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, vi } from "vitest";
import { outboundPool } from "./pools";

export type QueuedEmail = {
  /** As a scheduled function is named, like "team/email:sendDigest". */
  name: string;
  args: [Record<string, unknown>];
  /** When it is due, in ms since the epoch. */
  scheduledTime: number;
};

/**
 * Records every action enqueued on the outbound pool during each test of the file (it
 * still runs). Call at the top of a test file; read with the function it returns.
 */
export function watchQueuedEmails(): () => QueuedEmail[] {
  let queued: QueuedEmail[] = [];
  beforeEach(() => {
    queued = [];
    const enqueue = outboundPool.enqueueAction.bind(outboundPool);
    vi.spyOn(outboundPool, "enqueueAction").mockImplementation(async (ctx, fn, args, options) => {
      const when = options as { runAt?: number; runAfter?: number } | undefined;
      queued.push({
        name: getFunctionName(fn),
        args: [args as QueuedEmail["args"][0]],
        scheduledTime: when?.runAt ?? Date.now() + (when?.runAfter ?? 0),
      });
      return await enqueue(ctx, fn, args, options);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  return () => queued;
}
