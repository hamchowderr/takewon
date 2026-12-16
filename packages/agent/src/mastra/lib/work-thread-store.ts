import type { Session } from "@mastra/core/agent-controller";
import type { RequestContext } from "@mastra/core/request-context";
import { carriedContext, type WorkThreadsConfig } from "./work-thread-config";
import {
  WORK_THREAD_KEY,
  type WorkThreadInfo,
  type WorkThreadStatus,
  workThreadOf,
} from "./work-thread-info";
import { reportText } from "./work-thread-text";

/** Reads and saves work threads' state, and reports to the main chat, for `createWorkThreads`. */
export function createThreadStore(config: WorkThreadsConfig) {
  const memory = async () => {
    const store = await config.storage.getStore("memory");
    if (!store) throw new Error("work threads need a memory store");
    return store;
  };

  /** A run's request context in a work thread: the caller's, plus the host's for the thread. */
  function contextFor(from: RequestContext | undefined, info: WorkThreadInfo): RequestContext {
    const context = carriedContext(from);
    config.runContext?.(context, info);
    return context;
  }

  /** One start or queue decision per resource at a time, so two never take the last slot. */
  const turns = new Map<string, Promise<unknown>>();
  function inTurn<T>(resourceId: string, step: () => Promise<T>): Promise<T> {
    const run = (turns.get(resourceId) ?? Promise.resolve()).then(step, step);
    const settled = run.catch(() => undefined);
    turns.set(resourceId, settled);
    void settled.then(() => {
      if (turns.get(resourceId) === settled) turns.delete(resourceId);
    });
    return run;
  }

  /** A resource's work threads, oldest first. */
  async function threadsOf(resourceId: string) {
    const store = await memory();
    const { threads } = await store.listThreads({ perPage: false, filter: { resourceId } });
    return threads
      .flatMap((thread) => {
        const info = workThreadOf(thread);
        return info ? [{ thread, info }] : [];
      })
      .sort((a, b) => +new Date(a.thread.createdAt) - +new Date(b.thread.createdAt));
  }

  /** Whether a resource has a free slot for one more working thread. */
  async function hasSlot(resourceId: string): Promise<boolean> {
    if (!config.maxWorking) return true;
    const working = (await threadsOf(resourceId)).filter((t) => t.info.status === "working");
    return working.length < config.maxWorking;
  }

  /**
   * Puts a work thread's Session in its agent's mode: the agent it was started as, or the first
   * one offered for a thread from before it had one (or whose agent is gone).
   */
  async function holdMode(session: Session, info: WorkThreadInfo) {
    const offered = config.agents ?? [];
    const agent = offered.find((a) => a.id === info.agent?.id) ?? offered[0];
    if (agent && session.mode.get() !== agent.modeId) {
      await session.mode.switch({ modeId: agent.modeId });
    }
  }

  /**
   * Saves a change to a work thread's state: its status, and what goes with it (its checklist,
   * its latest line, whether it is resolved). A key set to undefined is removed.
   */
  async function save(
    threadId: string,
    change: { [K in keyof WorkThreadInfo]?: WorkThreadInfo[K] | undefined },
  ) {
    const store = await memory();
    let changed: WorkThreadStatus | undefined;
    await store.updateThreadMetadata({
      id: threadId,
      update: (thread) => {
        const info = workThreadOf(thread);
        if (!info) return undefined;
        // Merged into what is stored, not the parsed copy, so a host's own keys survive.
        const raw = (thread.metadata as Record<string, unknown>)[WORK_THREAD_KEY] as Record<
          string,
          unknown
        >;
        const next: Record<string, unknown> = { ...raw, ...change };
        // A thread that works or waits is never filed under Resolved.
        if (change.status === "working" || change.status === "needs_you") delete next.resolved;
        for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
        if (JSON.stringify(next) === JSON.stringify(raw)) return undefined;
        if (change.status && change.status !== info.status) changed = change.status;
        return { [WORK_THREAD_KEY]: next };
      },
    });
    if (changed) config.onStatus?.(threadId, changed);
  }

  function setStatus(threadId: string, status: WorkThreadStatus, latest?: string) {
    return save(threadId, latest === undefined ? { status } : { status, latest });
  }

  /** Saves a report into the main chat's thread, as the agent's own message. */
  async function report(
    threadId: string,
    status: "done" | "needs_you" | "failed",
    detail?: string,
    /** The reported run's messages, as the Session showed them. */
    runMessages: unknown[] = [],
  ) {
    const store = await memory();
    const thread = await store.getThreadById({ threadId });
    const info = workThreadOf(thread);
    if (!thread || !info) return;
    const words = config.reportsWords?.({ threadId, thread: info, runMessages }) ?? true;
    const kept = words ? detail : undefined;
    const said = kept && config.screenReport ? config.screenReport(kept, info) : kept;
    const text = reportText(info.title || "A thread", threadId, status, said);
    await store.saveMessages({
      messages: [
        {
          id: globalThis.crypto.randomUUID(),
          role: "assistant",
          threadId: info.parentThreadId,
          resourceId: thread.resourceId,
          createdAt: new Date(),
          content: {
            format: 2,
            parts: [{ type: "text", text }],
            content: text,
            metadata: { [WORK_THREAD_KEY]: { threadId, status } },
          },
        },
      ],
    });
  }

  return { memory, contextFor, inTurn, threadsOf, hasSlot, holdMode, save, setStatus, report };
}
