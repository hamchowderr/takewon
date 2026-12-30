import { describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { notify } from "../lib/alerts";
import { turnTrialsOn } from "../team/trial.testkit";
import { addPerson, addTeam } from "../test.setup";
import {
  TENANT,
  OTHER_TENANT,
  SERVICE,
  TEAM_ID,
  posted,
  started,
  GLOBAL,
  setUp,
  comeBack,
  askPerson,
  JORDAN,
  MAYA,
  linkOrganization,
  setPosted,
  setNotInstalled,
} from "./microsoftTeams.testkit";

describe("linking a team's Microsoft organization", () => {
  test("an owner signs in with Microsoft; Settings shows the organization and their link", async () => {
    const setup = await setUp();
    const url = await setup.owner.as.mutation(api.integrations.microsoftTeams.startLink, {
      organizationId: setup.team,
      kind: "organization",
    });
    const asked = new URL(url);
    expect(asked.origin + asked.pathname).toBe("https://login.test/common/oauth2/v2.0/authorize");
    expect(asked.searchParams.get("scope")).toBe("openid profile User.Read");
    expect(asked.searchParams.get("redirect_uri")).toBe("https://site.test/microsoft/callback");
    expect(asked.searchParams.get("state")).toMatch(/^teams\./);

    expect(await comeBack(setup.t, url, "c1", JORDAN)).toBe("added");
    expect(
      await setup.member.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({
      ready: true,
      canEdit: false,
      install: { kind: "upload", appPackageUrl: "https://site.test/teams/app.zip" },
      organization: { name: "Salt House Media", addedBy: "Jordan Lee", alertChannel: null },
      me: null,
      linkedCount: 1,
    });
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ canEdit: true, me: { name: "Jordan Lee", via: "teams" } });
  });

  test("a member cannot link the organization, but can link their own account", async () => {
    const setup = await setUp();
    await expect(
      setup.member.as.mutation(api.integrations.microsoftTeams.startLink, {
        organizationId: setup.team,
        kind: "organization",
      }),
    ).rejects.toThrow(/owner or admin/);
    const url = await setup.member.as.mutation(api.integrations.microsoftTeams.startLink, {
      organizationId: setup.team,
      kind: "person",
    });
    expect(await comeBack(setup.t, url, "c2", MAYA)).toBe("linked");
  });

  test("an organization one team has cannot be taken by another, and personal accounts are refused", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    const other = await addTeam(setup.t, "Harbor Lane");
    const rival = await addPerson(setup.t, "Riley Park", [other], "owner");
    const url = await rival.as.mutation(api.integrations.microsoftTeams.startLink, {
      organizationId: other,
      kind: "organization",
    });
    expect(
      await comeBack(setup.t, url, "c3", { id: "aad-riley", displayName: "Riley", tid: TENANT }),
    ).toBe("taken");
    const personal = await rival.as.mutation(api.integrations.microsoftTeams.startLink, {
      organizationId: other,
      kind: "organization",
    });
    expect(
      await comeBack(setup.t, personal, "c4", {
        id: "aad-riley",
        displayName: "Riley",
        tid: "9188040d-6c67-4c5b-b112-36a304b66dad",
      }),
    ).toBe("personal_account");
  });

  test("a sign-in works once, and Microsoft 365 sign-ins still go to their own page", async () => {
    const setup = await setUp();
    const url = await setup.member.as.mutation(api.integrations.microsoftTeams.startLink, {
      organizationId: setup.team,
      kind: "person",
    });
    expect(await comeBack(setup.t, url, "c5", MAYA)).toBe("linked");
    expect(await comeBack(setup.t, url, "c6", MAYA)).toBe("expired");
    const closed = await setup.t.fetch("/microsoft/callback?error=access_denied&state=teams.x", {
      method: "GET",
    });
    expect(closed.headers.get("location")).toBe(
      "http://localhost:3000/settings/integrations/teams?teams=cancelled",
    );
    const microsoft = await setup.t.fetch("/microsoft/callback?error=access_denied", {
      method: "GET",
    });
    // Microsoft 365 and OneDrive sign-ins go on to Better Auth.
    expect(microsoft.headers.get("location")).toContain("/api/auth/callback/microsoft?");
  });

  test("without a bot set up, Settings says so and nothing starts", async () => {
    const setup = await setUp();
    delete process.env.TEAMS_APP_PASSWORD;
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ ready: false });
    await expect(
      setup.owner.as.mutation(api.integrations.microsoftTeams.startLink, {
        organizationId: setup.team,
        kind: "person",
      }),
    ).rejects.toThrow(/not set up/);
  });

  test("removing the organization and unlinking forget them", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    await setup.owner.as.mutation(api.integrations.microsoftTeams.removeOrganization, {
      organizationId: setup.team,
    });
    await setup.owner.as.mutation(api.integrations.microsoftTeams.unlinkMe, {
      organizationId: setup.team,
    });
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ organization: null, me: null });
  });
});

describe("adding the app to Teams", () => {
  test("a self-hosted copy offers its app file; the hosted app adds from the Teams Store once listed", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    const install = async () =>
      (
        await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
          organizationId: setup.team,
        })
      )?.install;
    expect(await install()).toEqual({
      kind: "upload",
      appPackageUrl: "https://site.test/teams/app.zip",
    });
    process.env.TAKEWON_EDITION = "hosted";
    expect(await install()).toEqual({ kind: "store", storeUrl: null });
    process.env.TEAMS_STORE_URL = "https://teams.microsoft.com/l/app/bot-id";
    expect(await install()).toEqual({
      kind: "store",
      storeUrl: "https://teams.microsoft.com/l/app/bot-id",
    });
  });
});

describe("who the agent server is told wrote", () => {
  test("only a caller with the shared secret is answered", async () => {
    const { t } = await setUp();
    const wrong = await askPerson(
      t,
      { tenantId: TENANT, aadObjectId: JORDAN.id },
      "a-different-secret-of-32-characters!",
    );
    expect(wrong.status).toBe(401);
  });

  test("a linked member gets a sign-in that acts as them, and their Teams team is noted", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    const found = await (
      await askPerson(setup.t, {
        tenantId: TENANT,
        aadObjectId: JORDAN.id,
        teamId: TEAM_ID,
        teamName: "Video team",
        serviceUrl: SERVICE,
      })
    ).json();
    expect(found).toMatchObject({ ok: true, name: "Jordan Lee", organizationId: setup.team });
    expect(typeof found.convexToken).toBe("string");
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ teamsSeen: ["Video team"] });
  });

  test("someone who connected Microsoft 365 is known without linking again", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    await setup.t.run(async (ctx) => {
      await ctx.db.insert("microsoftConnections", {
        organizationId: setup.team,
        userId: setup.member.id,
        msUserId: MAYA.id,
        msEmail: "maya@salthouse.test",
        msName: "Maya Ortiz",
        accessTokenCipher: "x",
        refreshTokenCipher: "x",
        expiresAt: 0,
        connectedAt: 0,
        autoImport: true,
      });
    });
    expect(
      await (await askPerson(setup.t, { tenantId: TENANT, aadObjectId: MAYA.id })).json(),
    ).toMatchObject({ ok: true, name: "Maya Ortiz" });
  });

  test("someone not linked, or an organization no team linked, is told why", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    expect(
      await (await askPerson(setup.t, { tenantId: TENANT, aadObjectId: "aad-stranger" })).json(),
    ).toEqual({
      ok: false,
      reason: "not_linked",
      // The answer links to connecting their Microsoft account in one go.
      connectUrl: `http://localhost:3000/link/teams?team=${encodeURIComponent(setup.team)}`,
    });
    expect(
      await (await askPerson(setup.t, { tenantId: OTHER_TENANT, aadObjectId: JORDAN.id })).json(),
    ).toEqual({ ok: false, reason: "not_connected" });
  });

  test("a team whose trial is over is told why instead of answered", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    turnTrialsOn();
    await setup.t.run((ctx) =>
      ctx.db.insert("teamTrials", { organizationId: setup.team, startedAt: 0, endsAt: 1 }),
    );
    expect(
      await (await askPerson(setup.t, { tenantId: TENANT, aadObjectId: JORDAN.id })).json(),
    ).toMatchObject({
      ok: false,
      reason: "refused",
      message: expect.stringMatching(/trial has ended/),
    });
  });
});

describe("alerts in a Teams channel", () => {
  async function withChannel() {
    const setup = await setUp();
    await linkOrganization(setup);
    await askPerson(setup.t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      teamId: TEAM_ID,
      teamName: "Video team",
      serviceUrl: SERVICE,
    });
    return setup;
  }

  test("an owner sees the channels of the teams the bot is in and picks one", async () => {
    const setup = await withChannel();
    expect(
      await setup.owner.as.action(api.integrations.microsoftTeams.channels, {
        organizationId: setup.team,
      }),
    ).toEqual([
      { id: TEAM_ID, name: "General", teamName: "Video team" },
      { id: "19:edits@thread.tacv2", name: "Edits", teamName: "Video team" },
    ]);
    await expect(
      setup.member.as.action(api.integrations.microsoftTeams.channels, {
        organizationId: setup.team,
      }),
    ).rejects.toThrow(/owner or admin/);
    expect(
      await setup.owner.as.action(api.integrations.microsoftTeams.setAlertChannel, {
        organizationId: setup.team,
        channelId: "19:nope@thread.tacv2",
      }),
    ).toMatchObject({ ok: false });
    expect(
      await setup.owner.as.action(api.integrations.microsoftTeams.setAlertChannel, {
        organizationId: setup.team,
        channelId: "19:edits@thread.tacv2",
      }),
    ).toEqual({ ok: true });
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({
      organization: { alertChannel: { id: "19:edits@thread.tacv2", name: "Video team › Edits" } },
    });
  });

  test("when Teams left the team's name out, it is asked for and kept", async () => {
    const setup = await setUp();
    await linkOrganization(setup);
    await askPerson(setup.t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      teamId: TEAM_ID,
      serviceUrl: SERVICE,
    });
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ teamsSeen: [""] });
    expect(
      await setup.owner.as.action(api.integrations.microsoftTeams.channels, {
        organizationId: setup.team,
      }),
    ).toEqual([
      { id: TEAM_ID, name: "General", teamName: "Video team" },
      { id: "19:edits@thread.tacv2", name: "Edits", teamName: "Video team" },
    ]);
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ teamsSeen: ["Video team"] });
    expect(
      await setup.owner.as.action(api.integrations.microsoftTeams.setAlertChannel, {
        organizationId: setup.team,
        channelId: TEAM_ID,
      }),
    ).toEqual({ ok: true });
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({
      organization: { alertChannel: { id: TEAM_ID, name: "Video team › General" } },
    });
  });

  test("a failed run posts to the picked channel; with no channel it goes to each member's own chat", async () => {
    vi.useFakeTimers();
    const setup = await withChannel();
    const failure = {
      organizationId: setup.team,
      kind: "run_failed" as const,
      automationName: "Weekly podcast clips",
      stepName: "Add captions",
      message: "The toolkit could not be reached",
      retries: 2,
    };
    await setup.t.run((ctx) => notify(ctx, failure));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    // Jordan wrote in the team, not to the bot alone: Teams is asked to open his chat.
    expect(started).toHaveLength(1);
    expect(posted.map((one) => one.url)).toEqual([
      `${SERVICE}/v3/conversations/${encodeURIComponent(`a:chat-${JORDAN.id}`)}/activities`,
    ]);
    setPosted([]);

    await setup.owner.as.action(api.integrations.microsoftTeams.setAlertChannel, {
      organizationId: setup.team,
      channelId: "19:edits@thread.tacv2",
    });
    await setup.t.run((ctx) => notify(ctx, failure));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toBe(
      `${SERVICE}/v3/conversations/${encodeURIComponent("19:edits@thread.tacv2")}/activities`,
    );
    const card = (posted[0].body.attachments as { content: Record<string, unknown> }[])[0].content;
    expect(card).toMatchObject({ type: "AdaptiveCard" });
    expect(card.body).toEqual([
      expect.objectContaining({ text: "Weekly podcast clips failed (Add captions)" }),
      expect.objectContaining({ text: expect.stringMatching(/toolkit/i) }),
    ]);
    // A failure has no buttons, only the link to the run.
    expect(card.actions).toEqual([
      { type: "Action.OpenUrl", title: "Open the run in takewon", url: "http://localhost:3000/" },
    ]);
  });
});

describe("alerts in a member's own Teams chat", () => {
  const failure = (organizationId: string) => ({
    organizationId,
    kind: "run_failed" as const,
    automationName: "Weekly podcast clips",
    stepName: "Add captions",
    message: "The toolkit could not be reached",
    retries: 2,
  });
  const chatOf = (id: string, service = SERVICE) =>
    `${service.replace(/\/+$/, "")}/v3/conversations/${encodeURIComponent(id)}/activities`;

  test("a member who wrote to the bot in their own chat gets the team's alerts there when there is no channel", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await linkOrganization(setup);
    await askPerson(setup.t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      personalConversationId: "a:jordan-chat",
      serviceUrl: SERVICE,
    });
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ me: { personalChat: true } });
    await setup.t.run((ctx) => notify(ctx, failure(setup.team)));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(started).toEqual([]);
    expect(posted.map((one) => one.url)).toEqual([chatOf("a:jordan-chat")]);
    const card = (posted[0].body.attachments as { content: Record<string, unknown> }[])[0].content;
    expect(card.body).toContainEqual(
      expect.objectContaining({ text: "Weekly podcast clips failed (Add captions)" }),
    );
  });

  test("with a channel, the team's alerts go there and a mention goes to the one mentioned", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await linkOrganization(setup);
    await askPerson(setup.t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      teamId: TEAM_ID,
      teamName: "Video team",
      serviceUrl: SERVICE,
    });
    await askPerson(setup.t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      personalConversationId: "a:jordan-chat",
      serviceUrl: SERVICE,
    });
    await setup.owner.as.action(api.integrations.microsoftTeams.setAlertChannel, {
      organizationId: setup.team,
      channelId: "19:edits@thread.tacv2",
    });
    await setup.t.run((ctx) => notify(ctx, failure(setup.team)));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    // Once, in the channel: not again in Jordan's own chat.
    expect(posted.map((one) => one.url)).toEqual([chatOf("19:edits@thread.tacv2")]);

    setPosted([]);
    await setup.t.run((ctx) =>
      notify(ctx, {
        organizationId: setup.team,
        kind: "mention",
        recipients: [setup.owner.id],
        from: "Maya Ortiz",
        automationName: "Weekly clips",
        message: "@Jordan Lee can you tighten the cut at 0:04?",
        retries: 0,
      }),
    );
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(posted.map((one) => one.url)).toEqual([chatOf("a:jordan-chat")]);
    const card = (posted[0].body.attachments as { content: Record<string, unknown> }[])[0].content;
    expect(card.body).toContainEqual(
      expect.objectContaining({ text: "Maya Ortiz mentioned you in Weekly clips" }),
    );
  });

  test("for a member who never wrote to the bot, Teams is asked to open a chat, once", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await linkOrganization(setup);
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ me: { personalChat: false } });
    await setup.t.run((ctx) => notify(ctx, failure(setup.team)));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    // No Teams message has named an address yet, so Teams' own one is used.
    expect(started).toEqual([
      {
        url: `${GLOBAL}v3/conversations`,
        body: {
          bot: { id: "28:c4d4ec4e-0000-0000-0000-000000000001" },
          members: [{ id: JORDAN.id }],
          channelData: { tenant: { id: TENANT } },
          tenantId: TENANT,
        },
      },
    ]);
    expect(posted.map((one) => one.url)).toEqual([chatOf(`a:chat-${JORDAN.id}`, GLOBAL)]);

    await setup.t.run((ctx) => notify(ctx, failure(setup.team)));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(started).toHaveLength(1);
    expect(posted).toHaveLength(2);
    expect(
      await setup.owner.as.query(api.integrations.microsoftTeams.forTeam, {
        organizationId: setup.team,
      }),
    ).toMatchObject({ me: { personalChat: true } });
  });

  test("when the app is not installed for them, nothing is sent and nothing breaks", async () => {
    vi.useFakeTimers();
    setNotInstalled(true);
    const setup = await setUp();
    await linkOrganization(setup);
    await setup.t.run((ctx) => notify(ctx, failure(setup.team)));
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(started).toHaveLength(1);
    expect(posted).toEqual([]);
    // The bell still has it.
    expect(
      (await setup.owner.as.query(api.review.alerts.list, { organizationId: setup.team })).alerts,
    ).toHaveLength(1);
  });
});
