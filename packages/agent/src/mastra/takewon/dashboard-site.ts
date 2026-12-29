import { SignJWT } from "jose";
import { env } from "../../lib/env";

/** Where the dashboard's HTTP actions answer. */
export function convexSiteUrl(): string | null {
  if (env.CONVEX_SITE_URL) return env.CONVEX_SITE_URL.replace(/\/$/, "");
  if (!env.CONVEX_URL) return null;
  const url = new URL(env.CONVEX_URL);
  if (url.hostname.endsWith(".convex.cloud")) {
    url.hostname = url.hostname.replace(/\.convex\.cloud$/, ".convex.site");
  } else if (url.port) {
    url.port = String(Number(url.port) + 1);
  }
  return url.origin;
}

/**
 * Audiences keep each direction's tokens apart: one signed for the dashboard's backend is
 * refused by the agent server, and the other way round. Kept in step with
 * convex/lib/agentToken.ts and src/lib/mastra-proxy.ts.
 */
export const DASHBOARD_AUDIENCE = "takewon-dashboard";

/**
 * The secret for calls from here to the dashboard's backend: AGENT_CONVEX_SECRET, which
 * only this server and Convex hold, or MASTRA_JWT_SECRET when it isn't set.
 */
export function dashboardSecret(): string | undefined {
  return env.AGENT_CONVEX_SECRET || env.MASTRA_JWT_SECRET;
}

/** A five-minute HS256 token for the dashboard's backend, and only for it. */
export async function signForDashboard(secret: string, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  return await new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject("agent-server")
    .setAudience(DASHBOARD_AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 300)
    .sign(new TextEncoder().encode(secret));
}

/** What the dashboard answered: its JSON, a 404, or nothing usable (not set up, unreachable, an error). */
export type DashboardAnswer<T> =
  { kind: "ok"; body: T } | { kind: "not-found" } | { kind: "unavailable"; error?: unknown };

/**
 * Posts `body` to one of the dashboard's HTTP actions as this server and reads its JSON
 * answer, giving up after `timeoutMs`. The one place this server calls the dashboard.
 */
export async function askDashboard<T>(
  path: string,
  body: unknown,
  { timeoutMs = 15_000 } = {},
): Promise<DashboardAnswer<T>> {
  const site = convexSiteUrl();
  const secret = dashboardSecret();
  if (!site || !secret) return { kind: "unavailable" };
  try {
    const response = await fetch(`${site}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await signForDashboard(secret)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return { kind: "not-found" };
    if (!response.ok) {
      return {
        kind: "unavailable",
        error: new Error(`The dashboard answered ${response.status} for ${path}`),
      };
    }
    return { kind: "ok", body: (await response.json()) as T };
  } catch (error) {
    return { kind: "unavailable", error };
  }
}

/**
 * askDashboard's answer as a value: null when the dashboard is not set up, cannot be
 * reached or answers with an error (logged with `failure`), and, with `notFoundIsNull`,
 * when it answers 404.
 */
export async function postToDashboard<T>(
  path: string,
  body: unknown,
  failure: string,
  { notFoundIsNull = false } = {},
): Promise<T | null> {
  const answer = await askDashboard<T>(path, body);
  if (answer.kind === "ok") return answer.body;
  if (answer.kind === "not-found") {
    if (!notFoundIsNull)
      console.error(failure, new Error(`The dashboard answered 404 for ${path}`));
    return null;
  }
  if (answer.error) console.error(failure, answer.error);
  return null;
}
