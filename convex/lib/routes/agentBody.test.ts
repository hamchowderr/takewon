import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { DASHBOARD_AUDIENCE } from "../agentToken";
import { agentBody } from "./agentBody";

// Reading a call from the agent server: only a signed caller is answered, the body must be
// JSON, and text fields that are missing, blank or too long read as "".

const SECRET = "the-agent-shared-secret-of-at-least-32-chars";

beforeEach(() => {
  process.env.MASTRA_JWT_SECRET = SECRET;
});
afterEach(() => {
  delete process.env.MASTRA_JWT_SECRET;
});

async function call(body: string, secret = SECRET) {
  const token = await new SignJWT({ sub: "agent-server" })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(DASHBOARD_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(secret));
  return new Request("https://backend.test/x", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body,
  });
}

describe("a call from the agent server", () => {
  test("is refused without the shared secret", async () => {
    const answer = await agentBody(await call("{}", "some-other-secret-of-at-least-32-chars"));
    expect(answer).toBeInstanceOf(Response);
    expect((answer as Response).status).toBe(401);
  });

  test("is refused when its body is not JSON", async () => {
    const answer = await agentBody(await call("not json"));
    expect((answer as Response).status).toBe(400);
  });

  test("reads text fields, leaving out blank, long or other values", async () => {
    const answer = await agentBody(
      await call(JSON.stringify({ name: "Jordan", blank: "  ", long: "x".repeat(600), n: 3 })),
    );
    if (answer instanceof Response) throw new Error("refused");
    expect(answer.text("name")).toBe("Jordan");
    expect(answer.text("blank")).toBe("");
    expect(answer.text("long")).toBe("");
    expect(answer.text("long", 1000)).toBe("x".repeat(600));
    expect(answer.text("n")).toBe("");
    expect(answer.text("missing")).toBe("");
    expect(answer.body.n).toBe(3);
  });
});
