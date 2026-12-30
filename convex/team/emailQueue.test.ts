import type { WorkId } from "@convex-dev/workpool";
import { afterEach, describe, expect, test, vi } from "vitest";
import { internal } from "../_generated/api";
import { queueEmail } from "../lib/emailQueue";
import { outboundPool } from "../lib/pools";
import { backend } from "../test.setup";

/**
 * Every email goes out through the outbound pool (lib/emailQueue.ts, dash-okrp.14): a send
 * that crashes is logged, and none is ever sent a second time.
 */
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const email = { to: "maya@example.test", subject: "Hello", text: "Hi", html: "<p>Hi</p>" };

describe("queued emails", () => {
  test("go through the pool with no retries, logged when they end", async () => {
    const t = backend();
    const enqueue = vi.spyOn(outboundPool, "enqueueAction");
    await t.run((ctx) => queueEmail(ctx, internal.team.email.send, email));
    await t.run((ctx) =>
      queueEmail(ctx, internal.team.email.send, email, { runAt: Date.now() + 60_000 }),
    );
    expect(enqueue).toHaveBeenNthCalledWith(1, expect.anything(), internal.team.email.send, email, {
      retry: false,
      onComplete: internal.team.email.sent,
      context: { email: "team/email:send" },
    });
    expect(enqueue.mock.calls[1][3]).toMatchObject({ retry: false, runAt: expect.any(Number) });
  });

  test("are sent by the pool's worker", async () => {
    vi.useFakeTimers();
    const t = backend();
    // No email account is set up, so the send ends quietly without a call out.
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = vi.spyOn(console, "error").mockImplementation(() => {});
    await t.run((ctx) => queueEmail(ctx, internal.team.email.send, email));
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(warned).toHaveBeenCalledWith('Email is not set up, so "Hello" was not sent.');
    // The pool's own loop notes may show under fake timers; no email failed.
    expect(failed.mock.calls.filter(([line]) => String(line).startsWith("Email"))).toEqual([]);
  });

  test("a send that crashed is logged, one that was stopped is noted, and neither is retried", async () => {
    const t = backend();
    const failed = vi.spyOn(console, "error").mockImplementation(() => {});
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const context = { email: "team/email:sendDigest" };
    await t.mutation(internal.team.email.sent, {
      workId: "work_1" as WorkId,
      context,
      result: { kind: "failed", error: "Uncaught Error: toSend timed out" },
    });
    expect(failed).toHaveBeenCalledWith(
      "Email team/email:sendDigest failed and was not sent again: Uncaught Error: toSend timed out",
    );
    await t.mutation(internal.team.email.sent, {
      workId: "work_2" as WorkId,
      context,
      result: { kind: "canceled" },
    });
    expect(warned).toHaveBeenCalledWith(
      "Email team/email:sendDigest was stopped before it was sent.",
    );
    failed.mockClear();
    await t.mutation(internal.team.email.sent, {
      workId: "work_3" as WorkId,
      context,
      result: { kind: "success", returnValue: null },
    });
    expect(failed).not.toHaveBeenCalled();
  });
});
