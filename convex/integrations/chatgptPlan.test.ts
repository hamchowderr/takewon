import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { DASHBOARD_AUDIENCE } from "../lib/agentToken";
import { REDIRECT_URI } from "../lib/chatgptPlan";
import { addPerson, addTeam, backend } from "../test.setup";

/**
 * Signing in with ChatGPT on a self-hosted copy (chatgptPlan.ts): the sign-in address,
 * pasting back where ChatGPT sent the person, the agent server getting a token that is
 * refreshed when it runs out, signing out, and none of it on the hosted edition.
 */

const SECRET = "the-agent-shared-secret-of-at-least-32-chars";
const AUTH = "https://auth.chatgpt.test";
const API = "https://api.chatgpt.test/v1";
const ISSUED = "oaiapp_takewon123";

function b64(value: string) {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** An ID token as OpenAI's token endpoint gives one. Its signature isn't checked. */
function idToken(claims: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  const body = {
    iss: "https://auth.openai.com",
    aud: ISSUED,
    sub: "user-abc",
    email: "jordan@example.com",
    exp: now + 3600,
    iat: now,
    ...claims,
  };
  return `${b64(JSON.stringify({ alg: "RS256" }))}.${b64(JSON.stringify(body))}.c2ln`;
}

async function signAgentToken(secret: string, sub: string) {
  const iat = Math.floor(Date.now() / 1000);
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(
    JSON.stringify({ sub, aud: DASHBOARD_AUDIENCE, iat, exp: iat + 300 }),
  )}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  );
  let text = "";
  for (const byte of signature) text += String.fromCharCode(byte);
  return `${body}.${b64(text)}`;
}

type Call = { url: string; form: Record<string, string>; auth: string | null };
let calls: Call[];
/** What the token endpoint answers next; the nonce is filled in from the sign-in. */
let tokenAnswer: (form: Record<string, string>) => { status: number; body: unknown };
let nonce = "";

beforeEach(() => {
  process.env.MASTRA_JWT_SECRET = SECRET;
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CHATGPT_AUTH_URL = AUTH;
  process.env.CHATGPT_API_URL = API;
  delete process.env.TAKEWON_EDITION;
  calls = [];
  let issued = 0;
  tokenAnswer = () => {
    issued += 1;
    return {
      status: 200,
      body: {
        access_token: `access-${issued}`,
        refresh_token: `refresh-${issued}`,
        id_token: idToken({ nonce }),
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
      },
    };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
      calls.push({ url, form, auth: new Headers(init?.headers).get("authorization") });
      if (url === `${AUTH}/api/accounts/oauth/token`) {
        const { status, body } = tokenAnswer(form);
        return Response.json(body, { status });
      }
      if (url === `${AUTH}/.well-known/openid-configuration`) {
        return Response.json({ revocation_endpoint: `${AUTH}/api/accounts/oauth/revoke` });
      }
      if (url === `${AUTH}/api/accounts/oauth/revoke`) return new Response("", { status: 200 });
      if (url === `${API}/models`) {
        return Response.json({
          data: [
            { slug: "gpt-6.2-sol", display_name: "GPT-6.2", visibility: "list" },
            { slug: "gpt-6.1-sol", display_name: "GPT-6.1", visibility: "list" },
            { slug: "internal-thing", display_name: "Hidden", visibility: "hide" },
          ],
        });
      }
      return new Response("not here", { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.MASTRA_JWT_SECRET;
  delete process.env.CHATGPT_AUTH_URL;
  delete process.env.CHATGPT_API_URL;
  delete process.env.TAKEWON_EDITION;
});

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  return { t, team, owner, member };
}

type Person = Awaited<ReturnType<typeof setUp>>["owner"];

/** Starts a sign-in and returns where ChatGPT would send the browser back to. */
async function signIn(person: Person, team: string, { clientId = ISSUED as string | null } = {}) {
  const { url } = await person.as.action(api.integrations.chatgptPlan.start, {
    organizationId: team,
  });
  const asked = new URL(url);
  nonce = asked.searchParams.get("nonce") ?? "";
  const back = new URL(REDIRECT_URI);
  back.searchParams.set("code", "the-code");
  back.searchParams.set("state", asked.searchParams.get("state") ?? "");
  if (clientId) back.searchParams.set("client_id", clientId);
  return { asked, back: back.toString() };
}

async function askAgent(t: ReturnType<typeof backend>, organizationId: string) {
  return await t.fetch("/agent/chatgpt-plan", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${await signAgentToken(SECRET, "agent-server")}`,
    },
    body: JSON.stringify({ organizationId }),
  });
}

describe("signing in with ChatGPT on a self-hosted copy", () => {
  test("the sign-in asks OpenAI to register takewon, with PKCE and a loopback address", async () => {
    const { team, owner } = await setUp();
    const { asked } = await signIn(owner, team);
    expect(`${asked.origin}${asked.pathname}`).toBe(`${AUTH}/api/accounts/authorize`);
    const params = Object.fromEntries(asked.searchParams);
    expect(params).toMatchObject({
      client_id: "dynamic_agent_client",
      agent_name_hint: "takewon",
      response_type: "code",
      redirect_uri: "http://127.0.0.1:1477/auth/callback",
      scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
      resource: API,
      code_challenge_method: "S256",
    });
    expect(params.ext_agent_host_id).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(params.code_challenge).toMatch(/^[\w-]{43}$/);
    expect(params.state).not.toBe(params.nonce);
  });

  test("pasting the address back signs the team in; members see who, never the tokens", async () => {
    const { t, team, owner, member } = await setUp();
    const { back } = await signIn(owner, team);
    expect(
      await owner.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: ` ${back}\n`,
      }),
    ).toEqual({ email: "jordan@example.com", models: 2 });

    const exchange = calls.find((call) => call.url.endsWith("/oauth/token"))!;
    expect(exchange.form).toMatchObject({
      grant_type: "authorization_code",
      client_id: ISSUED,
      code: "the-code",
      redirect_uri: REDIRECT_URI,
      resource: API,
    });
    expect(exchange.form.code_verifier).toMatch(/^[\w-]{64}$/);
    expect(calls.find((call) => call.url === `${API}/models`)?.auth).toBe("Bearer access-1");

    const seen = await member.as.query(api.team.teamSettings.get, { organizationId: team });
    expect(seen.chatgptPlanOffered).toBe(true);
    expect(seen.chatgptPlan).toEqual({
      email: "jordan@example.com",
      setAt: expect.any(Number),
      models: [
        { slug: "gpt-6.2-sol", name: "GPT-6.2" },
        { slug: "gpt-6.1-sol", name: "GPT-6.1" },
      ],
    });
    expect(seen.agentModels.map((model) => model.id)).toContain("chatgpt/gpt-6.2-sol");
    expect(JSON.stringify(seen)).not.toMatch(/access-1|refresh-1/);
    const stored = await t.run(async (ctx) => (await ctx.db.query("teamSettings").first())!);
    expect(stored.chatgptPlan?.cipher).not.toMatch(/access-1|refresh-1/);
  });

  test("the team can then pick a plan model, and the agent is told to use it", async () => {
    const { team, owner } = await setUp();
    const agent = { model: "chatgpt/gpt-6.2-sol", houseRules: "", platforms: [] };
    await expect(
      owner.as.mutation(api.team.teamSettings.setAgent, { organizationId: team, agent }),
    ).rejects.toThrow(/models listed/);

    const { back } = await signIn(owner, team);
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });
    await owner.as.mutation(api.team.teamSettings.setAgent, { organizationId: team, agent });
    const brief = await owner.as.query(api.team.teamSettings.agentBrief, { organizationId: team });
    expect(brief.model).toBe("chatgpt/gpt-6.2-sol");
  });

  test("refuses an address that isn't ChatGPT's, a cancelled sign-in, and a used one", async () => {
    const { team, owner } = await setUp();
    const { back, asked } = await signIn(owner, team);
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: "https://example.com/?code=1&state=2",
      }),
    ).rejects.toThrow(/starts with http:\/\/127\.0\.0\.1/);
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: `${REDIRECT_URI}?error=access_denied&state=${asked.searchParams.get("state")}`,
      }),
    ).rejects.toThrow(/cancelled/);

    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, { organizationId: team, address: back }),
    ).rejects.toThrow(/run out or was already used/);
  });

  test("refuses a first sign-in without an issued client id, a bad nonce, or no plan scope", async () => {
    const { team, owner } = await setUp();
    const first = await signIn(owner, team, { clientId: null });
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: first.back,
      }),
    ).rejects.toThrow(/didn't finish setting up/);

    const second = await signIn(owner, team);
    nonce = "someone-else's";
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: second.back,
      }),
    ).rejects.toThrow(/could not be checked/);

    const third = await signIn(owner, team);
    tokenAnswer = () => ({
      status: 200,
      body: {
        access_token: "a",
        refresh_token: "r",
        id_token: idToken({ nonce }),
        expires_in: 3600,
        scope: "openid profile email",
      },
    });
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: third.back,
      }),
    ).rejects.toThrow(/didn't allow takewon to use your plan/);
    expect(
      (await owner.as.query(api.team.teamSettings.get, { organizationId: team })).chatgptPlan,
    ).toBeNull();
  });

  test("only owners and admins sign the team in or out", async () => {
    const { team, owner, member } = await setUp();
    await expect(
      member.as.action(api.integrations.chatgptPlan.start, { organizationId: team }),
    ).rejects.toThrow(/owner or admin/);
    const { back } = await signIn(owner, team);
    await expect(
      member.as.action(api.integrations.chatgptPlan.finish, {
        organizationId: team,
        address: back,
      }),
    ).rejects.toThrow(/owner or admin/);
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });
    await expect(
      member.as.action(api.integrations.chatgptPlan.signOut, { organizationId: team }),
    ).rejects.toThrow(/owner or admin/);
  });
});

describe("the agent server's token", () => {
  test("is handed over with the shared secret only, and refreshed once it is about to run out", async () => {
    const { t, team, owner } = await setUp();
    expect((await askAgent(t, team)).status).toBe(404);
    const { back } = await signIn(owner, team);
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });

    const answer = await askAgent(t, team);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      accessToken: "access-1",
      models: [
        { slug: "gpt-6.2-sol", name: "GPT-6.2" },
        { slug: "gpt-6.1-sol", name: "GPT-6.1" },
      ],
    });
    const unsigned = await t.fetch("/agent/chatgpt-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId: team }),
    });
    expect(unsigned.status).toBe(401);

    // A minute left: the next ask refreshes, with the issued client id and the refresh token.
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("teamSettings").first())!;
      await ctx.db.patch(row._id, {
        chatgptPlan: { ...row.chatgptPlan!, expiresAt: Date.now() + 60_000 },
      });
    });
    calls = [];
    expect(await (await askAgent(t, team)).json()).toMatchObject({ accessToken: "access-2" });
    expect(calls.find((call) => call.url.endsWith("/oauth/token"))?.form).toEqual({
      grant_type: "refresh_token",
      client_id: ISSUED,
      refresh_token: "refresh-1",
      resource: API,
    });
    // The new token lasts an hour, so the ask after that uses it as it is.
    calls = [];
    expect(await (await askAgent(t, team)).json()).toMatchObject({ accessToken: "access-2" });
    expect(calls).toEqual([]);
  });

  test("a sign-in OpenAI has ended is forgotten, and a plan model goes back to the default", async () => {
    const { t, team, owner } = await setUp();
    const { back } = await signIn(owner, team);
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });
    await owner.as.mutation(api.team.teamSettings.setAgent, {
      organizationId: team,
      agent: { model: "chatgpt/gpt-6.2-sol", houseRules: "", platforms: [] },
    });
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("teamSettings").first())!;
      await ctx.db.patch(row._id, { chatgptPlan: { ...row.chatgptPlan!, expiresAt: Date.now() } });
    });
    tokenAnswer = () => ({ status: 400, body: { error: "refresh_token_expired" } });

    expect((await askAgent(t, team)).status).toBe(404);
    const seen = await owner.as.query(api.team.teamSettings.get, { organizationId: team });
    expect(seen.chatgptPlan).toBeNull();
    expect(seen.agent.model).toBeNull();
  });

  test("signing out revokes the refresh token, and signing in again reuses the issued client", async () => {
    const { team, owner } = await setUp();
    const { back, asked } = await signIn(owner, team);
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });
    await owner.as.action(api.integrations.chatgptPlan.signOut, { organizationId: team });

    expect(calls.find((call) => call.url.endsWith("/oauth/revoke"))?.form).toEqual({
      token: "refresh-1",
      token_type_hint: "refresh_token",
      client_id: ISSUED,
    });
    expect(
      (await owner.as.query(api.team.teamSettings.get, { organizationId: team })).chatgptPlan,
    ).toBeNull();

    const again = await signIn(owner, team, { clientId: null });
    expect(again.asked.searchParams.get("client_id")).toBe(ISSUED);
    expect(again.asked.searchParams.has("agent_name_hint")).toBe(false);
    expect(again.asked.searchParams.get("login_hint")).toBe("jordan@example.com");
    expect(again.asked.searchParams.get("ext_agent_host_id")).toBe(
      asked.searchParams.get("ext_agent_host_id"),
    );
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: again.back,
    });
    expect(
      (await owner.as.query(api.team.teamSettings.get, { organizationId: team })).chatgptPlan
        ?.email,
    ).toBe("jordan@example.com");
  });
});

describe("the hosted edition", () => {
  test("offers none of it: no sign-in, no plan models, and no token for the agent", async () => {
    const { t, team, owner } = await setUp();
    // Signed in while self-hosted, then the copy runs as hosted.
    const { back } = await signIn(owner, team);
    await owner.as.action(api.integrations.chatgptPlan.finish, {
      organizationId: team,
      address: back,
    });
    await owner.as.mutation(api.team.teamSettings.setAgent, {
      organizationId: team,
      agent: { model: "chatgpt/gpt-6.2-sol", houseRules: "", platforms: [] },
    });
    process.env.TAKEWON_EDITION = "hosted";

    await expect(
      owner.as.action(api.integrations.chatgptPlan.start, { organizationId: team }),
    ).rejects.toThrow(/only for self-hosted copies/);
    await expect(
      owner.as.action(api.integrations.chatgptPlan.finish, { organizationId: team, address: back }),
    ).rejects.toThrow(/only for self-hosted copies/);
    const seen = await owner.as.query(api.team.teamSettings.get, { organizationId: team });
    expect(seen.chatgptPlanOffered).toBe(false);
    expect(seen.chatgptPlan).toBeNull();
    expect(seen.agentModels.some((model) => model.id.startsWith("chatgpt/"))).toBe(false);
    await expect(
      owner.as.mutation(api.team.teamSettings.setAgent, {
        organizationId: team,
        agent: { model: "chatgpt/gpt-6.2-sol", houseRules: "", platforms: [] },
      }),
    ).rejects.toThrow(/models listed/);
    expect(
      (await owner.as.query(api.team.teamSettings.agentBrief, { organizationId: team })).model,
    ).toBeNull();
    expect((await askAgent(t, team)).status).toBe(404);
  });
});
