import type { AgentControllerEvent, Session } from "@mastra/core/agent-controller";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";

/**
 * Stream a Session's events to the client as SSE while `run` drives it, then close
 * with `__done__`. Shared by /agent-controller/stream (a new message) and
 * /agent-controller/answer (resuming a suspended tool): on core 1.52 a suspending
 * tool ends the run, so the resumed run needs a response of its own to stream on.
 *
 * `decorate` lets a route enrich an event before it's sent; it may be async (an approval
 * preview fetched from a host service), and events still go out in the order they came.
 * `prelude` events go out before `run` starts. On client disconnect forwarding stops and the run
 * is aborted, unless it waits on an approval.
 *
 * `untilRunEnds` keeps the stream open after `run` resolves while the session's run is
 * still going, until it emits `agent_end` or `error`. Core 1.77's
 * `respondToToolSuspension` resolves at the resumed run's next boundary — including a
 * `tool_approval_required` — not when the run ends. Approvals are answered over
 * /agent-controller/approve (JSON, no stream), so closing at that boundary would strand
 * every event after the approval with no response to travel on.
 */
export function sessionEventStream(
  c: Context,
  {
    session,
    run,
    decorate = (event: AgentControllerEvent): unknown => event,
    prelude = [],
    untilRunEnds = false,
  }: {
    session: Session;
    run: () => Promise<unknown>;
    decorate?: (event: AgentControllerEvent) => unknown;
    prelude?: unknown[];
    untilRunEnds?: boolean;
  },
): Response {
  const signal: AbortSignal | undefined = c.req.raw.signal;
  const res = streamSSE(c, async (stream) => {
    // Once the client goes away the session keeps emitting for a few ticks while the run
    // finalizes; those events are dropped instead of written to a closed stream.
    let gone = false;
    // Each event is written after the ones before it, even when decorating one takes a while.
    let sending: Promise<void> = Promise.resolve();
    const send = (obj: unknown | Promise<unknown>) => {
      sending = sending.then(async () => {
        let event: unknown;
        try {
          event = await obj;
        } catch {
          return;
        }
        if (!gone) await stream.writeSSE({ data: JSON.stringify(event) });
      });
      return sending;
    };

    // Whether the run has ended, and who to tell when it does (see `untilRunEnds`).
    let ended = false;
    let onEnd: (() => void) | null = null;
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "agent_end" || event.type === "error") {
        ended = true;
        onEnd?.();
      }
      send(
        (async () => {
          try {
            return await decorate(event);
          } catch {
            return event;
          }
        })(),
      );
    });
    // On client disconnect: stop forwarding, drop the subscription, abort the run. A run
    // waiting on an approval is left waiting: the page went away (a reload), not the
    // person's choice, and the reopened chat shows the card again (parked.ts) and answers
    // it over /agent-controller/approve. Stop aborts it by its own route.
    const disconnected = () => {
      if (gone) return;
      gone = true;
      unsubscribe();
      if (session.displayState.get().pendingApprovals.size === 0) session.abort();
    };
    signal?.addEventListener("abort", disconnected, { once: true });
    stream.onAbort(disconnected);

    for (const event of prelude) send(event);
    try {
      await run();
      if (untilRunEnds && !ended && session.run.isRunning()) {
        await new Promise<void>((resolve) => {
          onEnd = resolve;
          signal?.addEventListener("abort", () => resolve(), { once: true });
          stream.onAbort(resolve);
          if (ended || signal?.aborted || !session.run.isRunning()) resolve();
        });
      }
    } catch (err) {
      // After the events already on their way.
      send({ type: "error", error: err instanceof Error ? err.message : String(err) });
    } finally {
      unsubscribe();
      await send({ type: "__done__" });
    }
  });
  // streamSSE sets `no-cache`; `no-transform` keeps proxies from compressing (and buffering)
  // the stream.
  res.headers.set("cache-control", "no-cache, no-transform");
  return res;
}
