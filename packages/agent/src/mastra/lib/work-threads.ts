/**
 * # Work threads: one main chat that hands pieces of work to threads of their own
 *
 * The agent in the main chat calls `start_thread` with a title and a brief. That makes a
 * new thread for the same user, runs the agent on the brief there in the background, and
 * returns at once, so the main chat stays free. The thread runs on a Session of its own
 * (id `<resourceId>::work:<threadId>`), never the user's, because a Session drives one thread at a
 * time.
 *
 * The thread's state lives in its metadata (`workThread`: parent, title, status), so the
 * thread list can show it. When a background run finishes, fails, or stops for the user
 * (an approval or a question), a short assistant message is saved straight into the main
 * chat's thread. Saving it runs no model: the report is the thread's own last reply,
 * trimmed, so reporting back costs nothing. The main chat's agent reads it as part of
 * its history on its next turn.
 *
 * Runs started by the user inside a work thread update its status too, but are not
 * reported: the user is watching those.
 *
 * Live runs and their approval gates are in process memory, as every Session's are. After
 * a restart a thread that was working is marked `stopped` the next time it is opened.
 */

import type { AgentControllerEvent, Session } from "@mastra/core/agent-controller";
import type { RequestContext } from "@mastra/core/request-context";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import {
  START_THREAD_TOOL,
  WORK_THREAD_KEY,
  type WorkThreadInfo,
  type WorkThreadStatus,
  workThreadOf,
} from "./work-thread-info";
import { createSteeringTools } from "./work-thread-steering";
import { excerpt, line, assistantText, tasksOf, waitingLine } from "./work-thread-text";
import {
  closeWorkSession,
  type EventOf,
  type Handlers,
  openWorkSession,
  type ThreadAgent,
  type Tracked,
  type WorkThreadsConfig,
} from "./work-thread-config";
import { createThreadStore } from "./work-thread-store";

export type WorkThreads = ReturnType<typeof createWorkThreads>;

export function createWorkThreads(config: WorkThreadsConfig) {
  /**
   * The work threads with a Session in this process. Set before any await when one is
   * opened, so two requests for the same thread share one Session and one subscription.
   */
  const live = new Map<string, Promise<Tracked>>();
  const idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const idleMs = config.idleMs ?? 60_000;
  const closeSession = config.closeSession ?? closeWorkSession;
  const { memory, contextFor, inTurn, threadsOf, hasSlot, holdMode, save, setStatus, report } =
    createThreadStore(config);

  const openSession = config.openSession ?? openWorkSession;

  /** Threads waiting for a slot: their state, brief and the starting run's request context. */
  const queued = new Map<
    string,
    { info: WorkThreadInfo; brief: string; requestContext: RequestContext | undefined }
  >();

  /**
   * Tears a work thread's Session down once it has sat idle, with nothing waiting, for
   * `idleMs`. Opening the thread again makes a new one.
   */
  function releaseWhenIdle(threadId: string, resourceId: string, tracked: Tracked) {
    clearTimeout(idleTimers.get(threadId));
    const timer = setTimeout(async () => {
      idleTimers.delete(threadId);
      const state = tracked.session.displayState.get();
      if (state.isRunning || state.pendingApprovals.size > 0 || state.pendingSuspensions.size > 0)
        return;
      const current = await live.get(threadId);
      if (current !== tracked) return;
      live.delete(threadId);
      tracked.unsubscribe();
      await closeSession(await config.getController(), { resourceId, threadId }).catch(
        () => undefined,
      );
    }, idleMs);
    // Never keeps the process alive (Node); a plain number elsewhere.
    (timer as { unref?: () => void }).unref?.();
    idleTimers.set(threadId, timer);
  }

  /** Follows one work thread's Session until it is released. */
  function track(threadId: string, resourceId: string, session: Session): Tracked {
    const tracked: Tracked = {
      session,
      unsubscribe: () => undefined,
      background: false,
      pending: [],
      runMessages: [],
      lastReply: "",
      waitingOn: undefined,
    };
    // Reports and saves happen in order, one after another.
    let chain: Promise<void> = Promise.resolve();
    const later = (step: () => Promise<void>) => {
      chain = chain.then(step).catch(() => {
        // A failed status save or report must not stop the next one.
      });
    };
    /** Takes what the run has seen so far, and ends its reporting back to the main chat. */
    const takeRun = () => {
      const run = { background: tracked.background, seen: [...tracked.runMessages] };
      tracked.background = false;
      return run;
    };
    const onStart = () => {
      clearTimeout(idleTimers.get(threadId));
      tracked.lastReply = "";
      tracked.waitingOn = undefined;
      // A run the kit queued (a brief, a message from the main chat) is reported.
      tracked.runMessages = [];
      if (tracked.pending.shift()) tracked.background = true;
      // The person started a queued thread from the thread itself: its brief runs next,
      // and it no longer waits for a slot.
      const waiting = queued.get(threadId);
      if (waiting) {
        queued.delete(threadId);
        send(
          threadId,
          resourceId,
          tracked,
          waiting.brief,
          contextFor(waiting.requestContext, waiting.info),
        );
      }
      // A new run takes the thread out of Resolved, and what it waited on is past.
      later(() => save(threadId, { status: "working", latest: undefined }));
    };
    const onTasks = (event: EventOf<"task_updated">) => {
      const tasks = tasksOf(event.tasks);
      const doing = (event.tasks as Array<{ status?: string; activeForm?: string }>).find(
        (t) => t.status === "in_progress",
      );
      later(() =>
        save(threadId, {
          tasks: tasks.length ? tasks : undefined,
          ...(doing?.activeForm ? { latest: line(doing.activeForm) } : {}),
        }),
      );
    };
    const onMessageEnd = () => {
      // The display state still holds the finished message here.
      const finished = session.displayState.get().currentMessage;
      if (finished) tracked.runMessages.push(finished);
      const text = assistantText(finished);
      if (text) tracked.lastReply = text;
    };
    const onToolEnd = () => {
      // A call it waited on was decided and ran: it is working again.
      if (!tracked.waitingOn) return;
      tracked.waitingOn = undefined;
      later(() => save(threadId, { status: "working", latest: undefined }));
    };
    const onApproval = (event: EventOf<"tool_approval_required">) => {
      tracked.waitingOn = `it is waiting for your OK to run ${event.toolName}.`;
      later(async () => {
        await setStatus(threadId, "needs_you", `Waiting for your OK to run ${event.toolName}`);
        if (tracked.background) {
          await report(threadId, "needs_you", tracked.waitingOn, [...tracked.runMessages]);
        }
        await drain(resourceId);
      });
    };
    const onSuspended = (event: EventOf<"tool_suspended">) => {
      const question = (event.suspendPayload as { question?: unknown } | undefined)?.question;
      tracked.waitingOn =
        typeof question === "string" && question
          ? `it asked "${excerpt(question)}"`
          : "it is waiting for your answer.";
    };
    /** A question ends the run; the answer resumes it from the thread itself. */
    const endAsking = () => {
      const waitingOn = tracked.waitingOn;
      const { background, seen } = takeRun();
      later(async () => {
        await setStatus(threadId, "needs_you", waitingLine(waitingOn));
        if (background) await report(threadId, "needs_you", waitingOn, seen);
        await drain(resourceId);
      });
    };
    const endFailed = () => {
      const { background, seen } = takeRun();
      later(async () => {
        await setStatus(threadId, "failed", "Stopped with an error");
        if (background) await report(threadId, "failed", undefined, seen);
        await drain(resourceId);
      });
    };
    const endStopped = () => {
      takeRun();
      // A Stop stops what the kit queued behind the run too.
      tracked.pending = [];
      later(async () => {
        await setStatus(threadId, "stopped", "Stopped");
        await drain(resourceId);
      });
    };
    const endDone = () => {
      const reply = tracked.lastReply;
      const { background, seen } = takeRun();
      later(async () => {
        await setStatus(threadId, "done", reply ? line(reply) : "Done");
        if (background) await report(threadId, "done", reply, seen);
        await drain(resourceId);
      });
    };
    const onEnd = (event: EventOf<"agent_end">) => {
      const reason = event.reason;
      if (reason === "suspended") {
        endAsking();
        return;
      }
      if (reason === "error") endFailed();
      else if (reason === "aborted") endStopped();
      else endDone();
      releaseWhenIdle(threadId, resourceId, tracked);
    };
    const handlers: Handlers = {
      agent_start: onStart,
      task_updated: onTasks,
      message_end: onMessageEnd,
      tool_end: onToolEnd,
      tool_approval_required: onApproval,
      tool_suspended: onSuspended,
      agent_end: onEnd,
    };
    tracked.unsubscribe = session.subscribe((event: AgentControllerEvent) =>
      (handlers[event.type] as ((event: AgentControllerEvent) => void) | undefined)?.(event),
    );
    return tracked;
  }

  /**
   * Queues a run on a work thread's Session (it starts now when the Session is idle, else
   * after the run in progress), to be reported back to the main chat. Not awaited: the main
   * chat carries on while the thread works.
   */
  function send(
    threadId: string,
    resourceId: string,
    tracked: Tracked,
    content: string,
    requestContext: RequestContext,
  ) {
    tracked.pending.push(requestContext);
    void tracked.session.queueMessage({ content, requestContext }).catch(async (err: unknown) => {
      // A run that started and failed was reported at its end; only one that never started
      // is reported here.
      const waiting = tracked.pending.indexOf(requestContext);
      if (waiting < 0) return;
      tracked.pending.splice(waiting, 1);
      await failed(threadId, resourceId, err);
    });
  }

  /** Marks a thread failed, reports it to the main chat and frees its slot. */
  async function failed(threadId: string, resourceId: string, err: unknown) {
    await setStatus(threadId, "failed", "Stopped with an error").catch(() => undefined);
    const why = err instanceof Error ? err.message : String(err);
    await report(threadId, "failed", why).catch(() => undefined);
    // Not awaited: this can run inside a start or queue decision.
    void drain(resourceId).catch(() => undefined);
  }

  /**
   * Opens a work thread's Session and runs its agent on the brief, in the background. A
   * thread whose Session could not be opened is marked failed, so it holds no slot. Resolves
   * to whether the run was queued.
   */
  async function run(
    threadId: string,
    resourceId: string,
    info: WorkThreadInfo,
    brief: string,
    requestContext: RequestContext | undefined,
  ) {
    try {
      // A queued thread the person opened meanwhile already has one.
      let opening = live.get(threadId);
      if (!opening) {
        const controller = await config.getController();
        const fresh = openSession(controller, { resourceId, threadId }).then((session) =>
          track(threadId, resourceId, session),
        );
        live.set(threadId, fresh);
        fresh.catch(() => live.delete(threadId));
        opening = fresh;
      }
      const tracked = await opening;
      clearTimeout(idleTimers.get(threadId));
      await holdMode(tracked.session, info);
      send(threadId, resourceId, tracked, brief, contextFor(requestContext, info));
      return true;
    } catch (err) {
      await failed(threadId, resourceId, err);
      return false;
    }
  }

  /**
   * Starts a resource's queued threads, oldest first, while it has free slots. A queued
   * thread no longer in the store (deleted) is dropped.
   */
  function drain(resourceId: string): Promise<void> {
    if (!config.maxWorking) return Promise.resolve();
    return inTurn(resourceId, async () => {
      for (const { thread } of await threadsOf(resourceId)) {
        if (!queued.has(thread.id)) continue;
        if (!(await hasSlot(resourceId))) return;
        // Taken now, with no await before: the person may have started it meanwhile.
        const waiting = queued.get(thread.id);
        if (!waiting) continue;
        queued.delete(thread.id);
        await save(thread.id, { status: "working", latest: undefined });
        await run(thread.id, resourceId, waiting.info, waiting.brief, waiting.requestContext);
      }
    });
  }

  /**
   * Starts a work thread: makes it, then runs the agent on the brief in the background, or
   * queues it when the resource has `maxWorking` threads working already. Resolves once the
   * thread exists, not when the run ends.
   */
  async function start({
    resourceId,
    parentThreadId,
    title,
    brief,
    agent,
    requestContext,
  }: {
    resourceId: string;
    parentThreadId: string;
    title: string;
    brief: string;
    /** The specialist to run; the first of `agents` when left out. */
    agent?: ThreadAgent;
    requestContext?: RequestContext;
  }): Promise<{ threadId: string; title: string; status: WorkThreadStatus; agent?: string }> {
    const threadId = globalThis.crypto.randomUUID();
    const untrusted = config.startsUntrusted?.(requestContext) ?? false;
    const runs = agent ?? config.agents?.[0];
    return inTurn(resourceId, async () => {
      const status: WorkThreadStatus = (await hasSlot(resourceId)) ? "working" : "queued";
      const info: WorkThreadInfo = {
        parentThreadId,
        title,
        status,
        ...(status === "queued" ? { latest: "Waiting for another thread to finish" } : {}),
        ...(untrusted ? { untrusted } : {}),
        ...(runs ? { agent: { id: runs.id, name: runs.name } } : {}),
      };
      const store = await memory();
      const now = new Date();
      // Saved straight to the store, then opened: making it with `session.thread.create` on
      // the new Session aborted the run in progress on the user's Session (core 1.75), which
      // is the very run calling start_thread.
      await store.saveThread({
        thread: {
          id: threadId,
          resourceId,
          title,
          createdAt: now,
          updatedAt: now,
          // The Session restores the thread's mode from `currentModeId` when it opens it.
          metadata: { [WORK_THREAD_KEY]: info, ...(runs ? { currentModeId: runs.modeId } : {}) },
        },
      });
      let result: WorkThreadStatus = status;
      if (status === "queued") queued.set(threadId, { info, brief, requestContext });
      else if (!(await run(threadId, resourceId, info, brief, requestContext))) result = "failed";
      return { threadId, title, status: result, ...(runs ? { agent: runs.name } : {}) };
    });
  }

  /**
   * The Session a work thread of this resource runs on, or undefined when the thread is
   * not a work thread of that resource. Opens one when the thread has none live (after a
   * restart), and marks a thread left `working` by a dead run as `stopped`.
   */
  async function sessionForThread(threadId: string, resourceId: string) {
    const store = await memory();
    const thread = await store.getThreadById({ threadId });
    const info = workThreadOf(thread);
    if (!thread || !info || thread.resourceId !== resourceId) return undefined;
    let opening = live.get(threadId);
    if (!opening) {
      const fresh = (async () => {
        const controller = await config.getController();
        const session = await openSession(controller, { resourceId, threadId });
        await holdMode(session, info);
        const tracked = track(threadId, resourceId, session);
        // Nothing runs on a Session just opened: a thread left working or waiting by a
        // run in an earlier process is stopped (its approval gates went with that process).
        if (info.status === "working" || info.status === "needs_you") {
          await setStatus(threadId, "stopped", "Stopped when the server restarted");
          void drain(resourceId).catch(() => undefined);
        }
        releaseWhenIdle(threadId, resourceId, tracked);
        return tracked;
      })();
      live.set(threadId, fresh);
      fresh.catch(() => live.delete(threadId));
      opening = fresh;
    }
    return (await opening).session;
  }

  /**
   * Marks every work thread left working or waiting as stopped. Call once when the store's
   * controller starts: nothing runs yet, and approval gates live only in the process that
   * opened them. Threads the process has already opened are left alone.
   */
  async function recover(): Promise<void> {
    const store = await memory();
    const { threads } = await store.listThreads({ perPage: false });
    for (const thread of threads) {
      const info = workThreadOf(thread);
      if (!info || live.has(thread.id)) continue;
      if (info.status === "working" || info.status === "needs_you") {
        await setStatus(thread.id, "stopped", "Stopped when the server restarted");
      } else if (info.status === "queued" && !queued.has(thread.id)) {
        await setStatus(thread.id, "stopped", "Stopped when the server restarted, before it began");
      }
    }
  }

  /** Whether a work thread's run is going, or waits on a person, in this process. */
  async function busy(threadId: string): Promise<boolean> {
    const tracked = await live.get(threadId)?.catch(() => undefined);
    if (!tracked) return false;
    const state = tracked.session.displayState.get();
    return state.isRunning || state.pendingApprovals.size > 0 || state.pendingSuspensions.size > 0;
  }

  /** Stops following a work thread that is being deleted, and closes its Session. */
  async function forget(threadId: string, resourceId: string): Promise<void> {
    clearTimeout(idleTimers.get(threadId));
    idleTimers.delete(threadId);
    queued.delete(threadId);
    const tracked = await live.get(threadId)?.catch(() => undefined);
    live.delete(threadId);
    if (tracked) {
      tracked.background = false;
      tracked.pending = [];
      tracked.unsubscribe();
      await closeSession(await config.getController(), { resourceId, threadId }).catch(
        () => undefined,
      );
    }
    // Its slot is free.
    void drain(resourceId).catch(() => undefined);
  }

  /**
   * Sends a work thread a message from the main chat, as `message_thread` does: an idle
   * thread runs on it now, a running one once the run in progress ends (the Session's
   * queue), each a run of its own with the caller's request context. That run is reported
   * back like the first one. The caller checks the thread is one of its own.
   */
  async function message({
    threadId,
    resourceId,
    text,
    requestContext,
  }: {
    threadId: string;
    resourceId: string;
    text: string;
    requestContext?: RequestContext;
  }): Promise<{ running: boolean }> {
    const session = await sessionForThread(threadId, resourceId);
    const tracked = await live.get(threadId);
    if (!session || !tracked) throw new Error("That thread could not be opened.");
    if (config.startsUntrusted?.(requestContext)) await save(threadId, { untrusted: true });
    const info = await threadInfo(threadId);
    if (!info) throw new Error("That thread could not be opened.");
    // A run is going, or one the kit queued has yet to start: this one waits for it.
    const running = session.displayState.get().isRunning || tracked.pending.length > 0;
    send(threadId, resourceId, tracked, text, contextFor(requestContext, info));
    return { running };
  }

  /** A work thread's state, or undefined for any other thread. */
  async function threadInfo(threadId: string): Promise<WorkThreadInfo | undefined> {
    const store = await memory();
    return workThreadOf(await store.getThreadById({ threadId }));
  }

  const agents = config.agents ?? [];
  const agentIds = agents.map((a) => a.id) as [string, ...string[]];
  const agentField =
    agents.length > 0
      ? {
          agent: z
            .enum(agentIds)
            .optional()
            .describe(
              `Who does the work. ${agents.map((a) => `${a.id}: ${a.description}`).join(" ")} Default ${agents[0]?.id}.`,
            ),
        }
      : {};

  const tool = createTool({
    id: START_THREAD_TOOL,
    description:
      "Start a separate thread for one piece of work, so it runs on its own while this chat stays free for the user. Hand off every task that takes more than a couple of tool calls: a change to many records, a cleanup, research across several sources, anything the user will want to follow up on. Answer a quick question, or make one small change, yourself. Give the thread a short title and a brief with everything it needs, in the user's words where possible: the thread does not see this chat. Then tell the user in a sentence what the thread will do, and do not do the work here as well. The thread reports back here when it finishes or needs the user. To check on a thread or change its plan later, use list_threads, read_thread and message_thread rather than starting another. Only the main chat starts threads: inside a thread, do the work yourself.",
    inputSchema: z.object({
      title: z.string().min(1).max(80).describe("A few words naming the work."),
      brief: z
        .string()
        .min(1)
        .max(8000)
        .describe("The whole task, in the user's words where possible."),
      ...agentField,
    }),
    ...(config.requireApproval
      ? {
          requireApproval: (_input: unknown, ctx?: { requestContext?: unknown }) =>
            config.requireApproval?.(ctx?.requestContext) ?? false,
        }
      : {}),
    execute: async (input, ctx) => {
      const { title, brief } = input;
      const chosen = agents.find((a) => a.id === (input as { agent?: string }).agent);
      const parentThreadId = ctx?.agent?.threadId;
      const resourceId = ctx?.agent?.resourceId;
      if (!parentThreadId || !resourceId) {
        throw new Error("Threads can only be started from a conversation.");
      }
      // A thread never starts threads of its own: reports go to the main chat only.
      const store = await memory();
      if (workThreadOf(await store.getThreadById({ threadId: parentThreadId }))) {
        throw new Error("Threads can only be started from the main chat.");
      }
      return start({
        resourceId,
        parentThreadId,
        title: title.trim(),
        brief,
        ...(chosen ? { agent: chosen } : {}),
        ...(ctx?.requestContext ? { requestContext: ctx.requestContext } : {}),
      });
    },
  });

  /** The main chat's `list_threads`, `read_thread` and `message_thread` tools. */
  const steering = createSteeringTools({
    storage: config.storage,
    message,
    requireApproval: config.requireApproval,
    screen: config.screenReport,
    untrusted: config.startsUntrusted,
    refusal: config.refusedSuggestion,
    agents: config.agents,
  });

  return {
    /** The `start_thread` tool, for the controller's `tools`. */
    tool,
    /** The tools that steer started threads, for the controller's `tools` beside `tool`. */
    steering,
    start,
    sessionForThread,
    message,
    /** Starts queued threads into free slots (it runs on its own as threads finish). */
    drain,
    threadInfo,
    recover,
    busy,
    forget,
  };
}
