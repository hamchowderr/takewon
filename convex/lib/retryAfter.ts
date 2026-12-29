// Slack and Discord answer 429 when the app sends too fast, with Retry-After saying how
// many seconds to wait. A 429 means the request was not carried out, so sending it once
// more after that wait cannot post twice. Other failures are not tried again: a post that
// may have reached the chat would show twice (chatPool keeps its retries off for that).

/** The longest wait a call takes before its one retry; a longer ask gives up instead. */
export const MAX_RETRY_WAIT_MS = 30_000;

/** Seconds from a Retry-After header as ms; a date is not used by Slack or Discord. */
export function retryAfterMs(response: Response): number {
  const header = response.headers.get("retry-after");
  const seconds = header === null || header.trim() === "" ? Number.NaN : Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : 1_000;
}

/**
 * Makes the request, and once more after the wait asked for when it is answered 429.
 * `send` makes a fresh request each time (with its own time limit).
 */
export async function fetchRetryingOn429(
  send: () => Promise<Response>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<Response> {
  const first = await send();
  if (first.status !== 429) return first;
  const ms = retryAfterMs(first);
  if (ms > MAX_RETRY_WAIT_MS) return first;
  await wait(ms);
  return await send();
}
