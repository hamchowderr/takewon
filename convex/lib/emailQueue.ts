// Every email goes out through the outbound pool (lib/pools.ts), so how many send at once
// is capped and a send that crashes or times out is logged by `team.email.sent`. Never
// tried again: toSend takes no idempotency key, so a second try could send the same email
// twice.
import { type FunctionArgs, type FunctionReference, getFunctionName } from "convex/server";
import { internal } from "../_generated/api";
import { outboundPool } from "./pools";

type EmailAction = FunctionReference<"action", "internal">;
type PoolCtx = Parameters<typeof outboundPool.enqueueAction>[0];

/** Queues one email action: now, `runAfter` ms from now, or at `runAt` (ms since the epoch). */
export async function queueEmail<F extends EmailAction>(
  ctx: PoolCtx,
  send: F,
  args: FunctionArgs<F>,
  when: { runAt?: number; runAfter?: number } = {},
) {
  await outboundPool.enqueueAction(ctx, send, args, {
    retry: false,
    onComplete: internal.team.email.sent,
    context: { email: getFunctionName(send) },
    ...(when.runAt !== undefined
      ? { runAt: when.runAt }
      : when.runAfter
        ? { runAfter: when.runAfter }
        : {}),
  });
}
