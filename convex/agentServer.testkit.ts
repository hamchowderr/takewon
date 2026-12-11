import { createHmac } from "node:crypto";

/**
 * For tests: the bearer token the agent server sends, signed with MASTRA_JWT_SECRET the way
 * `fromAgent` checks it. Not a function module: the dotted name keeps it out of deploys.
 */
export function agentServerToken(secret = process.env.MASTRA_JWT_SECRET ?? "") {
  const part = (value: string) => Buffer.from(value).toString("base64url");
  const iat = Math.floor(Date.now() / 1000);
  const body = `${part(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${part(
    JSON.stringify({ sub: "agent-server", aud: "takewon-dashboard", iat, exp: iat + 300 }),
  )}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

/** For tests: a POST from the agent server to one of the backend's routes. */
export function fromAgentServer(body: unknown, token = agentServerToken()): RequestInit {
  return {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}
