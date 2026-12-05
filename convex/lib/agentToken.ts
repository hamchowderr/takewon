import { jwtVerify } from "jose";

// Checks a request from the agent server: an HS256 JWT for this backend (aud
// "takewon-dashboard"), signed with AGENT_CONVEX_SECRET, which only the agent server and Convex
// hold. Until that is set, MASTRA_JWT_SECRET (which the web app holds too) is used.
// A token the web app or Convex signs for the agent (aud "takewon-agent") is refused here.

export const DASHBOARD_AUDIENCE = "takewon-dashboard";

/** The secret agent-server calls are signed with. */
export function agentCallSecret(): string | undefined {
  return process.env.AGENT_CONVEX_SECRET || process.env.MASTRA_JWT_SECRET;
}

/** True when the request carries a live token signed with the shared secret. */
export async function fromAgent(request: Request, now = Date.now()): Promise<boolean> {
  const secret = agentCallSecret();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return false;
  try {
    await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"],
      audience: DASHBOARD_AUDIENCE,
      requiredClaims: ["exp"],
      currentDate: new Date(now),
    });
    return true;
  } catch {
    return false;
  }
}
