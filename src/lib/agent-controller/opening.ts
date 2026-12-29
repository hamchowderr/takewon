/**
 * What the agent panel shows when it opens, fetched in one request
 * (`/api/agent-controller/open`) and shared by the hooks that hydrate each part when
 * they mount. Only mount effects call `readPart`; a later refresh (after a turn, a thread
 * switch) reads its own endpoint, so it never shows a stale answer. Hooks mounting
 * within OPENING_MS of each other share one request; a panel opened again later gets a
 * fresh one.
 */

export type OpeningPart = "threads" | "goal" | "om" | "schedules";

/** How long after opening the shared answer is still used. */
export const OPENING_MS = 3_000;

let opening: { at: number; data: Promise<Partial<Record<OpeningPart, unknown>> | null> } | null =
  null;

function load(now: number) {
  if (!opening || now - opening.at > OPENING_MS) {
    opening = {
      at: now,
      data: fetch("/api/agent-controller/open", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    };
  }
  return opening.data;
}

/**
 * The part of the opening answer, or a read of its own endpoint when the panel has
 * already opened or the shared read failed.
 */
export async function readPart<T>(part: OpeningPart, path: string, now = Date.now()): Promise<T> {
  const shared = await load(now);
  const value = shared?.[part];
  if (value !== undefined && value !== null) return value as T;
  const res = await fetch(path, { cache: "no-store" });
  return (await res.json()) as T;
}

/** Forget the shared answer (tests, and a full reset). */
export function forgetOpening(): void {
  opening = null;
}
