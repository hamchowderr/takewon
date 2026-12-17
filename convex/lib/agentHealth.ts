// Whether the agent server answers, checked every 5 minutes (convex/agentHealth.ts), so a
// wrong or dead AGENT_URL shows in Platform Admin before a customer's run fails on it.
// Like an uptime monitor's confirmation period, one missed answer is not enough to alert:
// the agent is called unreachable after FAILURES_BEFORE_ALERT checks in a row fail.

/** Checks in a row that must fail before the operator is told. */
export const FAILURES_BEFORE_ALERT = 2;

/** How long one check waits for an answer. */
export const CHECK_TIMEOUT_MS = 10_000;

export type AgentCheck = { ok: true } | { ok: false; reason: string };

export type AgentHealthStatus = "not_set_up" | "answering" | "checking_again" | "unreachable";

export type AgentHealthRow = {
  address: string | null;
  status: AgentHealthStatus;
  checkedAt: number;
  failures: number;
  reason: string | null;
  lastAnsweredAt: number | null;
  downSince: number | null;
  alertedAt: number | null;
};

/** The address a check asks: the agent server's public /health route. */
export function healthAddress(agentUrl: string): string {
  return `${agentUrl.trim().replace(/\/+$/, "")}/health`;
}

/**
 * Asks the agent server's /health route. It answers `{"success":true}`; anything else
 * (another site at an old address, an error page) counts as not answering.
 */
export async function pingAgent(
  agentUrl: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = CHECK_TIMEOUT_MS,
): Promise<AgentCheck> {
  let response: Response;
  try {
    response = await fetchFn(healthAddress(agentUrl), {
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, reason: `No answer within ${Math.round(timeoutMs / 1000)} seconds.` };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `Could not connect: ${message}` };
  }
  if (!response.ok) return { ok: false, reason: `It answered with error ${response.status}.` };
  const body = await response.json().catch(() => null);
  if (!body || (body as { success?: unknown }).success !== true) {
    return { ok: false, reason: "Something answered, but not the agent server." };
  }
  return { ok: true };
}

/** What the operator is told after a check: nothing, that it went down, or that it is back. */
export type AgentAlert = "down" | "back" | null;

/** The new state after one check, and whether to tell the operator. */
export function nextAgentHealth(
  previous: AgentHealthRow | null,
  address: string | null,
  check: AgentCheck | null,
  now: number,
): { row: AgentHealthRow; alert: AgentAlert } {
  const wasAlerted = previous?.alertedAt != null;
  if (address === null || check === null) {
    return {
      row: {
        address: null,
        status: "not_set_up",
        checkedAt: now,
        failures: 0,
        reason: null,
        lastAnsweredAt: previous?.lastAnsweredAt ?? null,
        downSince: null,
        alertedAt: null,
      },
      alert: null,
    };
  }
  if (check.ok) {
    return {
      row: {
        address,
        status: "answering",
        checkedAt: now,
        failures: 0,
        reason: null,
        lastAnsweredAt: now,
        downSince: null,
        alertedAt: null,
      },
      alert: wasAlerted ? "back" : null,
    };
  }
  // A new address starts its count again.
  const sameAddress = previous?.address === address;
  const failures = (sameAddress ? (previous?.failures ?? 0) : 0) + 1;
  const down = failures >= FAILURES_BEFORE_ALERT;
  const alertNow = down && !(sameAddress && wasAlerted);
  return {
    row: {
      address,
      status: down ? "unreachable" : "checking_again",
      checkedAt: now,
      failures,
      reason: check.reason,
      lastAnsweredAt: previous?.lastAnsweredAt ?? null,
      downSince: sameAddress && previous?.downSince != null ? previous.downSince : now,
      alertedAt: alertNow ? now : sameAddress ? (previous?.alertedAt ?? null) : null,
    },
    alert: alertNow ? "down" : null,
  };
}
