import type { AgentController, AgentControllerEvent, Session } from "@mastra/core/agent-controller";
import { RequestContext } from "@mastra/core/request-context";
import type { MastraStorage } from "@mastra/core/storage";
import type { WorkThreadStatus, WorkThreadInfo } from "./work-thread-info";

/**
 * The run's request context for the thread: everything the starting run carried (the
 * host's values, the browser's time zone) except Mastra's own `mastra__*` keys, which
 * name the starting run's thread and resource.
 */
export function carriedContext(from: RequestContext | undefined): RequestContext {
  const into = new RequestContext();
  if (!from) return into;
  for (const [key, value] of from.entries()) {
    if (!String(key).startsWith("mastra__")) into.set(key, value);
  }
  return into;
}

/**
 * A specialist a work thread can run as: one of the controller's modes, which carries its own
 * instructions and tools. The main chat's agent picks one per thread from their descriptions.
 */
export type ThreadAgent = {
  id: string;
  name: string;
  /** What it does and when to pick it, for the main chat's agent. */
  description: string;
  /** The controller mode its threads run in. */
  modeId: string;
};

export type WorkThreadsConfig = {
  getController: () => Promise<AgentController>;
  /** The controller's own store: threads' metadata and the reports are written to it. */
  storage: MastraStorage;
  /**
   * Opens the Session a work thread runs on. The default opens one per thread, id
   * `<resourceId>::work:<threadId>`. A host that keeps its own session ids passes its own; it must
   * never return the user's own Session.
   */
  openSession?: (
    controller: AgentController,
    input: { resourceId: string; threadId: string },
  ) => Promise<Session>;
  /** Called on every status change, after it is saved (a host's own bookkeeping). */
  onStatus?: (threadId: string, status: WorkThreadStatus) => void;
  /**
   * Whether a `start_thread` call waits for the user's yes, from the starting run's request
   * context. A host whose own rules gate actions by what the run has read (a run that read
   * untrusted text approves every change) applies them here too, since the thread's runs
   * start from the brief alone. Gets the run's request context as the tool sees it (a
   * `RequestContext` or a plain record). Unset: the controller's own approval rules decide.
   */
  requireApproval?: (requestContext: unknown) => boolean;
  /**
   * Whether the run starting a thread had read untrusted content, by the host's own rule.
   * Kept as the thread's `untrusted`, for the host to apply its rules to the thread's runs.
   */
  startsUntrusted?: (requestContext: unknown) => boolean;
  /**
   * Fields added to the result of a `suggest_threads` call refused because its run read
   * untrusted content. Its briefs stay in the chat's history, so a host marks the result to
   * hold later runs that read it to its rules (asking before a thread starts, say).
   */
  refusedSuggestion?: Record<string, unknown>;
  /**
   * Screens a report's text before it is saved into the main chat, where the agent reads
   * it as its own words (a host withholding what reads like instructions, say).
   */
  screenReport?: (text: string, thread: WorkThreadInfo) => string;
  /**
   * Tears down the Session `openSession` opened, once its thread is idle with nothing
   * waiting. The default deletes the `<resourceId>::work:<threadId>` session `openWorkSession` opens.
   */
  closeSession?: (
    controller: AgentController,
    input: { resourceId: string; threadId: string },
  ) => Promise<unknown>;
  /** How long an idle work thread keeps its Session before it is torn down. Default 60 s. */
  idleMs?: number;
  /**
   * The specialists threads can run as. With them, `start_thread` takes an `agent` (the first
   * one when left out) and the thread runs in that agent's mode, whatever mode the main chat
   * is in. Without them, a thread runs in the controller's default mode.
   */
  agents?: readonly ThreadAgent[];
  /**
   * How many of one resource's threads may work at once. A thread started past it is
   * `queued` and starts, in the order they came, as working ones finish or stop for the
   * user. Unset: no limit. Queued threads are kept in process memory; after a restart they
   * are marked stopped, like threads that were working.
   */
  maxWorking?: number;
  /**
   * Adds the host's values to the request context of each run the kit starts in a work
   * thread (its brief, a message from the main chat), from the thread's state: a host that
   * taints every run in an `untrusted` thread sets that here, as it does for runs the person
   * starts in the thread.
   */
  runContext?: (requestContext: RequestContext, thread: WorkThreadInfo) => void;
  /**
   * Whether a report may carry the run's own words (its last reply, its question, its error),
   * from the thread's state and the reported run's messages (as the Session showed them, tool
   * results as the host's processors left them). A host whose rules follow what a run has
   * read says no for a run that read untrusted content: the report then says only how the
   * run ended, and the main chat reads the thread with `read_thread`, under the host's rules
   * for what that returns. Unset: reports carry the words.
   */
  reportsWords?: (input: {
    threadId: string;
    thread: WorkThreadInfo;
    runMessages: unknown[];
  }) => boolean;
};

export type EventOf<K extends AgentControllerEvent["type"]> = Extract<
  AgentControllerEvent,
  { type: K }
>;

/** What a work thread does on each kind of event from its Session. */
export type Handlers = { [K in AgentControllerEvent["type"]]?: (event: EventOf<K>) => void };

export type Tracked = {
  session: Session;
  /** Stops following the Session. */
  unsubscribe: () => void;
  /** Set while a run `start_thread` or `message_thread` began is going: its outcome is reported. */
  background: boolean;
  /**
   * The request contexts of the runs the kit queued on the Session that have not started
   * yet, in order; each run is reported.
   */
  pending: RequestContext[];
  /** The messages of the run in progress (or last ended), as the Session showed them. */
  runMessages: unknown[];
  /** The text of the run's latest finished assistant message. */
  lastReply: string;
  /** What the thread waits on, while it does. */
  waitingOn: string | undefined;
};

/** The Session id of a work thread: one Session per thread, beside the user's chat Session. */
export function workSessionId(resourceId: string, threadId: string): string {
  return `${resourceId}::work:${threadId}`;
}

/** The default Session for a work thread: one per thread, id `workSessionId()`. */
export function openWorkSession(
  controller: AgentController,
  { resourceId, threadId }: { resourceId: string; threadId: string },
): Promise<Session> {
  return controller.createSession({
    resourceId,
    id: workSessionId(resourceId, threadId),
    createInitialThread: false,
    threadId,
  });
}

/** Deletes the Session `openWorkSession` opened. */
export function closeWorkSession(
  controller: AgentController,
  { resourceId, threadId }: { resourceId: string; threadId: string },
): Promise<unknown> {
  return controller.deleteSession({ sessionId: workSessionId(resourceId, threadId) });
}
