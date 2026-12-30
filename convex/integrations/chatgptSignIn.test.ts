import { describe, expect, it } from "vitest";
import { NEEDED_SCOPE } from "../lib/chatgptPlan";
import {
  clientIdFor,
  codeOf,
  lifetimeOf,
  refreshedFrom,
  signInFrom,
  type Tokens,
} from "../lib/chatgptSignIn";

const b64 = (text: string) => Buffer.from(text).toString("base64url");
const idToken = (claims: Record<string, unknown>) =>
  `${b64("{}")}.${b64(
    JSON.stringify({
      iss: "https://auth.openai.com",
      aud: "app",
      sub: "user-abc",
      email: "jordan@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: "n1",
      ...claims,
    }),
  )}.c2ln`;

const message = (run: () => unknown) => {
  try {
    run();
  } catch (caught) {
    return (caught as { data?: { message?: string } }).data?.message;
  }
  return null;
};

describe("codeOf", () => {
  it("passes a code through and words a refused or foreign address", () => {
    const code = { kind: "code", code: "c", state: "s", clientId: null } as const;
    expect(codeOf(code)).toBe(code);
    expect(message(() => codeOf({ kind: "refused", message: "Cancelled." }))).toBe("Cancelled.");
    expect(message(() => codeOf({ kind: "not-it" }))).toMatch(/http:\/\/127\.0\.0\.1/);
  });
});

describe("clientIdFor", () => {
  it("keeps the team's id, or takes the one OpenAI issued", () => {
    expect(clientIdFor("kept", null)).toBe("kept");
    expect(clientIdFor("kept", "kept")).toBe("kept");
    expect(clientIdFor(null, "issued")).toBe("issued");
  });

  it("refuses another app's id, or none", () => {
    expect(message(() => clientIdFor("kept", "other"))).toMatch(/different app/);
    expect(message(() => clientIdFor(null, null))).toMatch(/didn't finish/);
    expect(message(() => clientIdFor(null, "dynamic_agent_client"))).toMatch(/didn't finish/);
  });
});

describe("signInFrom", () => {
  const body = {
    access_token: "at",
    refresh_token: "rt",
    id_token: idToken({}),
    scope: NEEDED_SCOPE,
    expires_in: 600,
  };
  const expected = { clientId: "app", nonce: "n1" };

  it("reads the tokens, who signed in and how long for", () => {
    expect(signInFrom(true, body, expected)).toEqual({
      tokens: { accessToken: "at", refreshToken: "rt", idToken: body.id_token },
      email: "jordan@example.com",
      lifetime: 600,
    });
  });

  it("reads an email outside ASCII, and refuses an ID token that is not a JWT", () => {
    const named = { ...body, id_token: idToken({ email: "zoë@example.com" }) };
    expect(signInFrom(true, named, expected).email).toBe("zoë@example.com");
    expect(message(() => signInFrom(true, { ...body, id_token: "not-a-token" }, expected))).toMatch(
      /could not be checked/,
    );
  });

  it("refuses each missing part with its own message", () => {
    expect(message(() => signInFrom(false, body, expected))).toMatch(/didn't accept/);
    expect(message(() => signInFrom(true, { ...body, scope: "openid" }, expected))).toMatch(
      /didn't allow takewon to use your plan/,
    );
    expect(message(() => signInFrom(true, body, { ...expected, nonce: "other" }))).toMatch(
      /could not be checked/,
    );
    expect(message(() => signInFrom(true, { ...body, refresh_token: 1 }, expected))).toMatch(
      /stay signed in/,
    );
  });
});

describe("refreshedFrom", () => {
  const old: Tokens = { accessToken: "a0", refreshToken: "r0", idToken: "i0" };

  it("keeps the tokens ChatGPT leaves out", () => {
    expect(refreshedFrom(200, { access_token: "a1" }, old)).toEqual({
      accessToken: "a1",
      refreshToken: "r0",
      idToken: "i0",
    });
  });

  it("tells a sign-in that is over from a failure to try again", () => {
    expect(refreshedFrom(400, { error: "invalid_grant" }, old)).toBe("signed_out");
    expect(refreshedFrom(401, {}, old)).toBe("signed_out");
    expect(refreshedFrom(429, { error: "rate_limited" }, old)).toBe("failed");
    expect(refreshedFrom(200, {}, old)).toBe("failed");
  });

  it("lasts an hour unless ChatGPT says otherwise", () => {
    expect(lifetimeOf({})).toBe(3600);
    expect(lifetimeOf({ expires_in: 60 })).toBe(60);
  });
});
