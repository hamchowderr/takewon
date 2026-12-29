import type { Session } from "@mastra/core/agent-controller";
import { InMemoryStore } from "@mastra/core/storage";
import { afterEach, describe, expect, it } from "vitest";
import { createChatAgentController } from "../../src/mastra/lib/agent-controller";
import { createControllerRoutes } from "../../src/mastra/routes/controller";
import { ctx, deps, find } from "../helpers/route-harness";

type Event = { type: string; [k: string]: unknown };

/** Reads an SSE response's events until `until` matches one, the stream ends, or time runs out. */
async function read(res: Response, until: (e: Event) => boolean, ms = 20_000) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: Event[] = [];
  let buffer = "";
  const deadline = Date.now() + ms;
  try {
    while (Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<null>((r) => setTimeout(() => r(null), deadline - Date.now())),
      ]);
      if (!chunk || chunk.done) break;
      buffer += decoder.decode(chunk.value);
      for (let i = buffer.indexOf("\n\n"); i >= 0; i = buffer.indexOf("\n\n")) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (!line.startsWith("data: ")) continue;
        const event = JSON.parse(line.slice(6)) as Event;
        events.push(event);
        if (until(event)) return events;
      }
    }
    return events;
  } finally {
    reader.releaseLock();
  }
}

const done = (e: Event) => e.type === "__done__";

let destroy: (() => Promise<void>) | undefined;
afterEach(async () => {
  await destroy?.();
  destroy = undefined;
});

/** A user Session wired to the routes the web proxies to, as the server does. */
async function setUp(resourceId: string) {
  const controller = createChatAgentController({
    storage: new InMemoryStore(),
    resourceId,
    browser: null,
  });
  await controller.init();
  destroy = () => controller.destroy();
  const session: Session = await controller.createSession({ resourceId });
  // As getChatSession does: a clarifying question is not itself approval-gated.
  session.grantTool("ask_user");
  const routes = createControllerRoutes(
    deps({
      getSession: async () => session,
      getAgentController: async () => controller as never,
    }),
  );
  const call = async (path: string, method: string, opts: Parameters<typeof ctx>[0] = {}) => {
    const { c, captured } = ctx({ resourceId, ...opts });
    const res = await find(routes, path, method).handler(c);
    return { res: res as Response, captured };
  };
  const send = (text: string, threadId?: string, signal?: AbortSignal) =>
    call("/agent-controller/stream", "POST", {
      body: { text, ...(threadId ? { threadId } : {}) },
      ...(signal ? { signal } : {}),
    }).then((r) => r.res);
  const pending = async (threadId: string) =>
    (await call("/agent-controller/threads/:id/pending", "GET", { param: { id: threadId } }))
      .captured.body as { running: boolean; events: Event[] };
  return { session, call, send, pending };
}

/**
 * A chat reloaded while the agent waits on the person (dash-irr2.9): the reopened chat gets
 * the waiting question or approval back, and the chat keeps answering.
 */
describe("a chat reloaded while the agent waits (AIMock)", () => {
  it("shows the waiting question again, and a typed message answers it", async () => {
    const { session, send, pending } = await setUp("u-reload-question");
    const first = await read(await send("Deploy the app for me."), done);
    const threadId = first.find((e) => e.type === "__thread__")?.threadId as string;
    expect(first.some((e) => e.type === "tool_suspended")).toBe(true);

    // The page reloads and the panel reopens this chat: the question comes back.
    const waiting = await pending(threadId);
    expect(waiting.events).toEqual([
      expect.objectContaining({ type: "tool_suspended", toolName: "ask_user" }),
    ]);
    // Another thread of the person's, one the Session does not hold, waits on nothing.
    expect((await pending("some-other-thread")).events).toEqual([]);

    // Typing instead of using the card answers the question, and the run carries on.
    const reply = await read(await send("production", threadId), done);
    const types = reply.map((e) => e.type);
    expect(types).toContain("agent_start");
    expect(reply.some((e) => e.type === "tool_end")).toBe(true);
    expect(types).not.toContain("error");
    expect(session.displayState.get().pendingSuspensions.size).toBe(0);
    expect((await pending(threadId)).events).toEqual([]);
  }, 60_000);

  it("keeps a waiting approval through a reload, then streams the run on once approved", async () => {
    const { call, send, pending } = await setUp("u-reload-approval");
    const page = new AbortController();
    const res = await send("What's the weather in Los Angeles?", undefined, page.signal);
    const first = await read(res, (e) => e.type === "tool_approval_required");
    const threadId = first.find((e) => e.type === "__thread__")?.threadId as string;
    const gate = first.at(-1) as Event;
    expect(gate.type).toBe("tool_approval_required");

    page.abort(); // the reload drops the open stream

    const waiting = await pending(threadId);
    expect(waiting.events).toEqual([
      expect.objectContaining({
        type: "tool_approval_required",
        toolCallId: gate.toolCallId,
        toolName: "getWeather",
      }),
    ]);

    const approved = await call("/agent-controller/approve", "POST", {
      body: { decision: "approve", toolCallId: gate.toolCallId, threadId, stream: true },
    });
    const rest = await read(approved.res, done);
    expect(rest.some((e) => e.type === "tool_end")).toBe(true);
    expect(JSON.stringify(rest).toLowerCase()).toContain("los angeles");
    expect(rest.at(-1)?.type).toBe("__done__");
    expect((await pending(threadId)).events).toEqual([]);
  }, 60_000);

  it("says so on the stream when a re-shown approval is no longer waiting", async () => {
    const { call } = await setUp("u-reload-stale");
    const stale = await call("/agent-controller/approve", "POST", {
      body: { decision: "approve", toolCallId: "gone", stream: true },
    });
    const events = await read(stale.res, done);
    expect(events.find((e) => e.type === "error")?.error).toMatch(/approval not accepted/);
    expect(events.at(-1)?.type).toBe("__done__");
  }, 30_000);

  it("still stops a run that is only streaming when the page goes away", async () => {
    const { session, send } = await setUp("u-reload-streaming");
    const page = new AbortController();
    const res = await send("Hello", undefined, page.signal);
    await read(res, (e) => e.type === "agent_start");
    page.abort();
    await new Promise((r) => setTimeout(r, 500));
    expect(session.displayState.get().isRunning).toBe(false);
  }, 30_000);
});
