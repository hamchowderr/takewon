import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";

// The dashboard's own Slack app: a team adds it with Slack's "Add to Slack" screen and
// pastes nothing, the person who added it is linked at once, and a teammate whose Slack
// email is different links with Sign in with Slack instead of a code.

const BOT = "xoxb-from-oauth";
const APP_SIGNING = "fedcba9876543210fedcba9876543210";

let slackUsers: Record<string, { email?: string }> = {};
let openIdUser = { user: "U0MAYA", team: "T0SALT" };
// The workspace's Slack plan, as team.billing.info says it; null answers with an error.
let plan: string | null = "std";
let revoked: string[] = [];

beforeEach(() => {
  process.env.CONNECTIONS_SECRET = "a-connections-secret-of-at-least-32-chars";
  process.env.SLACK_API_URL = "https://slack.test/api/";
  process.env.SLACK_CLIENT_ID = "111.222";
  process.env.SLACK_CLIENT_SECRET = "client-secret";
  process.env.SLACK_SIGNING_SECRET = APP_SIGNING;
  slackUsers = {};
  openIdUser = { user: "U0MAYA", team: "T0SALT" };
  plan = "std";
  revoked = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const method = String(input).replace("https://slack.test/api/", "");
    const params = new URLSearchParams(String(init?.body ?? ""));
    if (method === "oauth.v2.access") {
      if (params.get("code") !== "good-code" || params.get("client_secret") !== "client-secret") {
        return Response.json({ ok: false, error: "invalid_code" });
      }
      return Response.json({
        ok: true,
        access_token: BOT,
        bot_user_id: "U0BOT",
        team: { id: "T0SALT", name: "Salt House" },
        authed_user: { id: "U0JORDAN" },
      });
    }
    if (method === "team.billing.info") {
      return Response.json(
        plan ? { ok: true, plan } : { ok: false, error: "enterprise_is_restricted" },
      );
    }
    if (method === "auth.revoke") {
      revoked.push(new Headers(init?.headers).get("authorization") ?? "");
      return Response.json({ ok: true, revoked: true });
    }
    if (method === "openid.connect.token") {
      return Response.json(
        params.get("code") === "good-code"
          ? { ok: true, access_token: "xoxp-person" }
          : { ok: false, error: "invalid_code" },
      );
    }
    if (method === "openid.connect.userInfo") {
      return Response.json({
        ok: true,
        "https://slack.com/user_id": openIdUser.user,
        "https://slack.com/team_id": openIdUser.team,
      });
    }
    if (method === "users.info") {
      const user = slackUsers[params.get("user") ?? ""];
      return Response.json(
        user ? { ok: true, user: { id: params.get("user"), profile: user } } : { ok: false },
      );
    }
    return Response.json({ ok: false, error: "unknown_method" });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const name of [
    "CONNECTIONS_SECRET",
    "SLACK_API_URL",
    "SLACK_CLIENT_ID",
    "SLACK_CLIENT_SECRET",
    "SLACK_SIGNING_SECRET",
  ]) {
    delete process.env[name];
  }
});

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  return { t, team, owner, member };
}

function stateOf(url: string) {
  return new URL(url).searchParams.get("state")!;
}

async function addSlack(setup: Awaited<ReturnType<typeof setUp>>) {
  const url = await setup.owner.as.mutation(api.integrations.slackOAuth.start, {
    organizationId: setup.team,
    kind: "install",
  });
  const back = await setup.t.fetch(`/slack/callback?code=good-code&state=${stateOf(url)}`);
  return { url, back };
}

describe("adding the dashboard's Slack app", () => {
  test("Settings offers Add to Slack, and the token form only without the app", async () => {
    const { t, team, owner } = await setUp();
    expect(
      await owner.as.query(api.integrations.slack.forTeam, { organizationId: team }),
    ).toMatchObject({
      connected: false,
      oneClick: true,
    });
    delete process.env.SLACK_SIGNING_SECRET;
    expect(
      await owner.as.query(api.integrations.slack.forTeam, { organizationId: team }),
    ).toMatchObject({
      oneClick: false,
    });
    void t;
  });

  test("an owner adds it in one go: no token pasted, and they are linked at once", async () => {
    const setup = await setUp();
    const { url, back } = await addSlack(setup);
    const opened = new URL(url);
    expect(opened.origin + opened.pathname).toBe("https://slack.com/oauth/v2/authorize");
    expect(opened.searchParams.get("client_id")).toBe("111.222");
    expect(opened.searchParams.get("scope")).toContain("users:read.email");
    expect(opened.searchParams.get("redirect_uri")).toBe("https://dash.example/slack/callback");

    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toBe(
      "http://localhost:3000/settings/integrations/slack?slack=added",
    );
    expect(
      await setup.owner.as.query(api.integrations.slack.forTeam, { organizationId: setup.team }),
    ).toMatchObject({ connected: true, slackTeamName: "Salt House", myLink: expect.anything() });

    // The agent gets the bot token from Slack, and the app's own signing secret.
    const installation = await setup.t.action(internal.integrations.slack.installation, {
      slackTeamId: "T0SALT",
    });
    expect(installation).toMatchObject({ botToken: BOT, signingSecret: APP_SIGNING });

    // The person who added it is known by the Slack account they added it with.
    expect(
      await setup.t.query(internal.integrations.slack.linkedUserOf, {
        organizationId: setup.team,
        slackTeamId: "T0SALT",
        slackUserId: "U0JORDAN",
      }),
    ).toBe(setup.owner.id);
  });

  test("only owners and admins add it, and a sign-in is used once", async () => {
    const setup = await setUp();
    await expect(
      setup.member.as.mutation(api.integrations.slackOAuth.start, {
        organizationId: setup.team,
        kind: "install",
      }),
    ).rejects.toThrow();
    const { url } = await addSlack(setup);
    const again = await setup.t.fetch(`/slack/callback?code=good-code&state=${stateOf(url)}`);
    expect(again.headers.get("location")).toContain("slack=expired");
  });

  test("a refused or cancelled Slack screen says so", async () => {
    const setup = await setUp();
    const url = await setup.owner.as.mutation(api.integrations.slackOAuth.start, {
      organizationId: setup.team,
      kind: "install",
    });
    const bad = await setup.t.fetch(`/slack/callback?code=bad&state=${stateOf(url)}`);
    expect(bad.headers.get("location")).toContain("slack=refused");
    const cancelled = await setup.t.fetch(`/slack/callback?error=access_denied`);
    expect(cancelled.headers.get("location")).toContain("slack=cancelled");
  });

  test("a workspace on Slack's free plan is turned away, and the app is taken back out", async () => {
    const setup = await setUp();
    plan = "free";
    const { url, back } = await addSlack(setup);
    expect(new URL(url).searchParams.get("scope")).toContain("team.billing:read");
    expect(back.headers.get("location")).toBe(
      "http://localhost:3000/settings/integrations/slack?slack=free_plan",
    );
    expect(revoked).toEqual([`Bearer ${BOT}`]);
    expect(
      await setup.owner.as.query(api.integrations.slack.forTeam, { organizationId: setup.team }),
    ).toMatchObject({ connected: false });
    expect(
      await setup.t.query(internal.integrations.slack.linkedUserOf, {
        organizationId: setup.team,
        slackTeamId: "T0SALT",
        slackUserId: "U0JORDAN",
      }),
    ).toBeNull();
  });

  test("paid plans, and Enterprise organizations that don't share their plan, are added", async () => {
    for (const paid of ["std", "plus", "enterprise", null]) {
      const setup = await setUp();
      plan = paid;
      const { back } = await addSlack(setup);
      expect(back.headers.get("location")).toContain("slack=added");
    }
    expect(revoked).toEqual([]);
  });

  test("without the app set up, it can't be started", async () => {
    const setup = await setUp();
    delete process.env.SLACK_CLIENT_SECRET;
    await expect(
      setup.owner.as.mutation(api.integrations.slackOAuth.start, {
        organizationId: setup.team,
        kind: "install",
      }),
    ).rejects.toThrow(/not set up/);
  });
});

describe("a teammate whose Slack email is different", () => {
  test("the agent's answer links to connecting their Slack, not a code", async () => {
    const setup = await setUp();
    await addSlack(setup);
    slackUsers.U0MAYA = { email: "maya@personal.test" };
    expect(
      await setup.t.action(internal.integrations.slack.person, {
        slackTeamId: "T0SALT",
        slackUserId: "U0MAYA",
      }),
    ).toEqual({
      ok: false,
      reason: "not_member",
      email: "maya@personal.test",
      connectUrl: `http://localhost:3000/link/slack?team=${encodeURIComponent(setup.team)}`,
    });
  });

  test("Sign in with Slack links their account, and the agent then knows them", async () => {
    const setup = await setUp();
    await addSlack(setup);
    slackUsers.U0MAYA = { email: "maya@personal.test" };
    const url = await setup.member.as.mutation(api.integrations.slackOAuth.start, {
      organizationId: setup.team,
      kind: "person",
    });
    const opened = new URL(url);
    expect(opened.pathname).toBe("/openid/connect/authorize");
    expect(opened.searchParams.get("scope")).toBe("openid");
    expect(opened.searchParams.get("team")).toBe("T0SALT");
    const back = await setup.t.fetch(`/slack/callback?code=good-code&state=${stateOf(url)}`);
    expect(back.headers.get("location")).toContain("slack=linked");
    expect(
      await setup.t.query(internal.integrations.slack.linkedUserOf, {
        organizationId: setup.team,
        slackTeamId: "T0SALT",
        slackUserId: "U0MAYA",
      }),
    ).toBe(setup.member.id);
  });

  test("a Slack account in another workspace is not linked", async () => {
    const setup = await setUp();
    await addSlack(setup);
    openIdUser = { user: "U0ELSE", team: "T0OTHER" };
    const url = await setup.member.as.mutation(api.integrations.slackOAuth.start, {
      organizationId: setup.team,
      kind: "person",
    });
    const back = await setup.t.fetch(`/slack/callback?code=good-code&state=${stateOf(url)}`);
    expect(back.headers.get("location")).toContain("slack=wrong_workspace");
  });

  test("connecting needs the team to have added Slack first", async () => {
    const setup = await setUp();
    await expect(
      setup.member.as.mutation(api.integrations.slackOAuth.start, {
        organizationId: setup.team,
        kind: "person",
      }),
    ).rejects.toThrow(/hasn't added Slack/);
  });
});
