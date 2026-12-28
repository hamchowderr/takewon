import type { AgentControllerEvent, Session } from "@mastra/core/agent-controller";

/**
 * What a thread is parked on: the approvals and questions its Session holds for it. These
 * live on the Session, not in the thread's messages, so a chat opened again (a reload, or
 * another device) reads them here to show the card again.
 */

type Decorate = (event: AgentControllerEvent) => unknown;

/** Whether an entry parked on `threadId`: one with no thread recorded counts as the current one. */
const onThread = (entryThreadId: string | undefined, threadId: string) =>
  !entryThreadId || entryThreadId === threadId;

/**
 * The thread's parked approvals and questions, as the events the stream sent when they
 * parked, so a client folds them in like live ones.
 */
export async function parkedEvents(
  session: Session,
  threadId: string,
  decorate: Decorate,
): Promise<unknown[]> {
  const state = session.displayState.get();
  const events: unknown[] = [];
  for (const a of state.pendingApprovals.values()) {
    if (!onThread(a.threadId, threadId)) continue;
    events.push(
      await decorate({
        type: "tool_approval_required",
        toolCallId: a.toolCallId,
        toolName: a.toolName,
        args: a.args,
      } as AgentControllerEvent),
    );
  }
  for (const s of state.pendingSuspensions.values()) {
    if (!onThread(s.threadId, threadId)) continue;
    events.push({
      type: "tool_suspended",
      toolCallId: s.toolCallId,
      toolName: s.toolName,
      args: s.args,
      suspendPayload: s.suspendPayload,
    });
  }
  return events;
}

/** The question (or plan) the thread's run is parked on, if any. */
export function parkedQuestion(
  session: Session,
  threadId: string,
): { toolCallId: string; toolName: string } | undefined {
  for (const s of session.displayState.get().pendingSuspensions.values()) {
    if (onThread(s.threadId, threadId)) return { toolCallId: s.toolCallId, toolName: s.toolName };
  }
  return undefined;
}

/**
 * A message typed while a question waits is the person's answer to it, as typing your own
 * answer is in other agent chats: it goes to the waiting question, which lets the run carry
 * on. A message typed while a plan waits asks for changes to it.
 */
export function typedAnswer(toolName: string, text: string) {
  return toolName === "submit_plan" ? { action: "rejected" as const, feedback: text } : text;
}
