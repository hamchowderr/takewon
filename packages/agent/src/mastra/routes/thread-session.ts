import type { Session } from "@mastra/core/agent-controller";
import { parseTry } from "../lib/try-it";
import { ownsThread } from "./threads";
import type { ChatServerDeps } from "./types";

/**
 * The Session a request about `threadId` drives: the thread's own when it is a work
 * thread (`deps.getThreadSession`), else the user's. Null when the request names a
 * thread that is not this user's. No thread named: the user's Session.
 */
export async function sessionForThread(
  deps: ChatServerDeps,
  resourceId: string | undefined,
  threadId: unknown,
): Promise<{ session: Session; work: boolean } | null> {
  const own = await deps.getSession(resourceId);
  if (typeof threadId !== "string" || !threadId || !deps.getThreadSession) {
    return { session: own, work: false };
  }
  if (!(await ownsThread(own, threadId))) return null;
  const work = await deps.getThreadSession(threadId, resourceId);
  return work ? { session: work, work: true } : { session: own, work: false };
}

/**
 * The Session a request drives, with the Try It panel's: a body with a `try` field runs on
 * the person's try Session (`deps.getTrySession`), and a thread it names must be one of
 * that Session's own. Otherwise as `sessionForThread`.
 */
export async function sessionForRequest(
  deps: ChatServerDeps,
  resourceId: string | undefined,
  threadId: unknown,
  trying: unknown,
): Promise<{ session: Session; work: boolean } | null> {
  if (parseTry(trying) === undefined || !deps.getTrySession) {
    return sessionForThread(deps, resourceId, threadId);
  }
  const session = await deps.getTrySession(resourceId);
  if (typeof threadId === "string" && threadId && !(await ownsThread(session, threadId))) {
    return null;
  }
  return { session, work: false };
}
