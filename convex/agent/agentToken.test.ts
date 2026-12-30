import { jwtVerify, SignJWT, UnsecuredJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { agentCallSecret, DASHBOARD_AUDIENCE, fromAgent } from "../lib/agentToken";
import { AGENT_AUDIENCE, signAgentToken } from "./reviewAgent";

/**
 * Calls from the agent server (convex/lib/agentToken.ts) need a token made for this
 * backend: a token the web app or Convex signs for the agent is refused here, and once
 * AGENT_CONVEX_SECRET is set, MASTRA_JWT_SECRET (which the web app also holds) no longer
 * opens these routes.
 */
const OLD = "w".repeat(40);
const NEW = "a".repeat(40);

async function token(
  secret: string,
  claims: Record<string, unknown>,
  alg: "HS256" | "HS512" = "HS256",
) {
  const iat = Math.floor(Date.now() / 1000);
  return await new SignJWT({ sub: "agent-server", iat, exp: iat + 300, ...claims })
    .setProtectedHeader({ alg, typ: "JWT" })
    .sign(new TextEncoder().encode(secret));
}

/** An unsigned token ("alg": "none"), which must never be taken. */
function unsigned(claims: Record<string, unknown>) {
  const iat = Math.floor(Date.now() / 1000);
  return new UnsecuredJWT({ sub: "agent-server", iat, exp: iat + 300, ...claims }).encode();
}

const asked = (bearer: string) =>
  new Request("https://site.example/agent/team-key", {
    headers: { authorization: `Bearer ${bearer}` },
  });

afterEach(() => {
  delete process.env.MASTRA_JWT_SECRET;
  delete process.env.AGENT_CONVEX_SECRET;
});

describe("tokens from the agent server", () => {
  it("takes a token made for this backend", async () => {
    process.env.MASTRA_JWT_SECRET = OLD;
    expect(await fromAgent(asked(await token(OLD, { aud: DASHBOARD_AUDIENCE })))).toBe(true);
  });

  it("refuses a token with no audience, or one made for the agent", async () => {
    process.env.MASTRA_JWT_SECRET = OLD;
    expect(await fromAgent(asked(await token(OLD, {})))).toBe(false);
    expect(await fromAgent(asked(await token(OLD, { aud: AGENT_AUDIENCE })))).toBe(false);
    expect(await fromAgent(asked(await signAgentToken(OLD, "someone")))).toBe(false);
  });

  it("refuses a token signed with another algorithm, or not signed at all", async () => {
    process.env.MASTRA_JWT_SECRET = OLD;
    const aud = DASHBOARD_AUDIENCE;
    expect(await fromAgent(asked(await token(OLD, { aud }, "HS512")))).toBe(false);
    expect(await fromAgent(asked(unsigned({ aud })))).toBe(false);
  });

  it("uses AGENT_CONVEX_SECRET once it is set, so the web app's secret stops working here", async () => {
    process.env.MASTRA_JWT_SECRET = OLD;
    process.env.AGENT_CONVEX_SECRET = NEW;
    expect(agentCallSecret()).toBe(NEW);
    expect(await fromAgent(asked(await token(NEW, { aud: DASHBOARD_AUDIENCE })))).toBe(true);
    expect(await fromAgent(asked(await token(OLD, { aud: DASHBOARD_AUDIENCE })))).toBe(false);
  });

  it("signs tokens for the agent with the agent's audience", async () => {
    const { payload } = await jwtVerify(
      await signAgentToken(OLD, "someone"),
      new TextEncoder().encode(OLD),
      { algorithms: ["HS256"], audience: AGENT_AUDIENCE },
    );
    expect(payload.sub).toBe("someone");
  });
});
