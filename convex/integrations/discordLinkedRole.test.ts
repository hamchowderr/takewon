import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { ROLE_METADATA } from "./discordLinkedRole";
import { addPerson, backend } from "../test.setup";

// Discord Linked Roles: the community server hands out @Beta Tester to people the app
// vouches for. A person opens /discord/linked-role signed in, signs in to Discord, and the
// callback writes their role connection saying whether they joined the beta.

type Put = { url: string; authorization: string | null; body: unknown };
let puts: Put[] = [];
let goodCodes: Set<string>;

beforeEach(() => {
  process.env.DISCORD_CLIENT_ID = "1300000000000000001";
  process.env.DISCORD_CLIENT_SECRET = "a-discord-client-secret";
  process.env.DISCORD_BOT_TOKEN = "a-bot-token";
  process.env.DISCORD_API_URL = "https://discord.test/api";
  process.env.CONVEX_SITE_URL = "https://site.test";
  puts = [];
  goodCodes = new Set(["good-code"]);
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://discord.test/api/oauth2/token") {
      const form = new URLSearchParams(String(init?.body ?? ""));
      const ok =
        goodCodes.has(form.get("code") ?? "") &&
        form.get("client_secret") === "a-discord-client-secret" &&
        form.get("redirect_uri") === "https://site.test/discord/role-callback";
      return ok
        ? Response.json({ access_token: `access-${form.get("code")}` })
        : Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    if (init?.method === "PUT") {
      puts.push({
        url,
        authorization: new Headers(init.headers).get("authorization"),
        body: JSON.parse(String(init.body)),
      });
      return Response.json({});
    }
    return new Response("unknown", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of [
    "DISCORD_CLIENT_ID",
    "DISCORD_CLIENT_SECRET",
    "DISCORD_BOT_TOKEN",
    "DISCORD_API_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

async function addTester(
  t: ReturnType<typeof backend>,
  email: string,
  status: "applied" | "invited" | "joined",
) {
  const now = Date.now();
  await t.run((ctx) =>
    ctx.db.insert("betaTesters", {
      email,
      name: "Tester",
      answers: [],
      newsletter: false,
      status,
      timesApplied: 1,
      appliedAt: now,
      updatedAt: now,
    }),
  );
}

/** Plays Discord sending the person back, and returns the page's ?discord= result. */
async function comeBack(t: ReturnType<typeof backend>, query: string) {
  const back = await t.fetch(`/discord/role-callback?${query}`, { method: "GET" });
  expect(back.status).toBe(302);
  const location = new URL(back.headers.get("location") ?? "");
  expect(location.pathname).toBe("/discord/linked-role");
  return location.searchParams.get("discord");
}

function stateOf(startUrl: string) {
  return new URL(startUrl).searchParams.get("state") ?? "";
}

const ROLE_URL =
  "https://discord.test/api/users/@me/applications/1300000000000000001/role-connection";

describe("starting the Discord sign-in", () => {
  test("asks Discord for the role connection scope and comes back to the callback", async () => {
    const t = backend();
    const person = await addPerson(t, "Maya Ortiz");
    const url = new URL(await person.as.mutation(api.integrations.discordLinkedRole.start, {}));
    expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(url.searchParams.get("client_id")).toBe("1300000000000000001");
    expect(url.searchParams.get("scope")).toBe("identify role_connections.write");
    expect(url.searchParams.get("redirect_uri")).toBe("https://site.test/discord/role-callback");
    expect(url.searchParams.get("state")).toMatch(/^[0-9a-f]{48}$/);
  });

  test("refuses someone who is not signed in", async () => {
    const t = backend();
    await expect(t.mutation(api.integrations.discordLinkedRole.start, {})).rejects.toThrow(
      /Sign in first/,
    );
  });

  test("says Discord is not set up when the app has no Discord keys", async () => {
    const t = backend();
    const person = await addPerson(t, "Maya Ortiz");
    delete process.env.DISCORD_CLIENT_SECRET;
    await expect(person.as.mutation(api.integrations.discordLinkedRole.start, {})).rejects.toThrow(
      /not set up/,
    );
  });
});

describe("coming back from Discord", () => {
  test("a beta tester who joined gets beta_tester 1", async () => {
    const t = backend();
    const person = await addPerson(t, "Maya Ortiz");
    await addTester(t, "maya.ortiz@example.test", "joined");
    const state = stateOf(await person.as.mutation(api.integrations.discordLinkedRole.start, {}));
    expect(await comeBack(t, `code=good-code&state=${state}`)).toBe("beta");
    expect(puts).toEqual([
      {
        url: ROLE_URL,
        authorization: "Bearer access-good-code",
        body: { platform_name: "takewon", metadata: { beta_tester: 1 } },
      },
    ]);
  });

  test("someone only invited, or not on the list, gets beta_tester 0", async () => {
    const t = backend();
    const invited = await addPerson(t, "Maya Ortiz");
    await addTester(t, "maya.ortiz@example.test", "invited");
    const stranger = await addPerson(t, "Jordan Lee");
    for (const person of [invited, stranger]) {
      const state = stateOf(await person.as.mutation(api.integrations.discordLinkedRole.start, {}));
      expect(await comeBack(t, `code=good-code&state=${state}`)).toBe("not_beta");
    }
    expect(puts.map((put) => put.body)).toEqual([
      { platform_name: "takewon", metadata: { beta_tester: 0 } },
      { platform_name: "takewon", metadata: { beta_tester: 0 } },
    ]);
  });

  test("a state can be used once", async () => {
    const t = backend();
    const person = await addPerson(t, "Maya Ortiz");
    const state = stateOf(await person.as.mutation(api.integrations.discordLinkedRole.start, {}));
    expect(await comeBack(t, `code=good-code&state=${state}`)).toBe("not_beta");
    expect(await comeBack(t, `code=good-code&state=${state}`)).toBe("expired");
    expect(puts).toHaveLength(1);
  });

  test("a sign-in started more than 15 minutes ago is refused", async () => {
    vi.useFakeTimers();
    try {
      const t = backend();
      const person = await addPerson(t, "Maya Ortiz");
      const state = stateOf(await person.as.mutation(api.integrations.discordLinkedRole.start, {}));
      vi.advanceTimersByTime(16 * 60 * 1000);
      expect(await comeBack(t, `code=good-code&state=${state}`)).toBe("expired");
      expect(puts).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test("an unknown state, a cancelled sign-in or a bad code write nothing", async () => {
    const t = backend();
    const person = await addPerson(t, "Maya Ortiz");
    expect(await comeBack(t, "code=good-code&state=made-up")).toBe("expired");
    expect(await comeBack(t, "error=access_denied")).toBe("cancelled");
    const state = stateOf(await person.as.mutation(api.integrations.discordLinkedRole.start, {}));
    expect(await comeBack(t, `code=bad-code&state=${state}`)).toBe("refused");
    expect(puts).toHaveLength(0);
  });
});

describe("telling Discord what the app vouches for", () => {
  test("registers the beta_tester boolean with the bot token", async () => {
    const t = backend();
    expect(await t.action(internal.integrations.discordLinkedRole.registerMetadata, {})).toBe(
      "registered",
    );
    expect(puts).toEqual([
      {
        url: "https://discord.test/api/applications/1300000000000000001/role-connections/metadata",
        authorization: "Bot a-bot-token",
        body: ROLE_METADATA,
      },
    ]);
  });

  test("says what is missing without a bot token", async () => {
    const t = backend();
    delete process.env.DISCORD_BOT_TOKEN;
    expect(await t.action(internal.integrations.discordLinkedRole.registerMetadata, {})).toMatch(
      /DISCORD_BOT_TOKEN/,
    );
    expect(puts).toHaveLength(0);
  });
});
