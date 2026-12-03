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
export const AGENT_AUDIENCE = "takewon-agent";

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
