import { describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { teamsCard, teamsChannel, teamsThread } from "../lib/chatAlerts/teams";
import { unzipSync } from "fflate";
import { teamsAppPackage, teamsManifest, zip } from "../lib/teamsApp";
import { settingsUrl, tenantOfIdToken } from "../lib/microsoftTeamsApp/app";
import { backend } from "../test.setup";
import { startRun } from "../lib/runStart";
import {
  SECRET,
  TENANT,
  OTHER_TENANT,
  SERVICE,
  TEAM_ID,
  posted,
  idToken,
  setUp,
  agentToken,
  askPerson,
  JORDAN,
  linkOrganization,
} from "./microsoftTeams.testkit";

describe("an approval in Teams", () => {
  /** The team linked, its channel picked, and a run waiting on an Approval step. */
  async function waiting(reviewers?: "maya") {
    const setup = await setUp();
    await linkOrganization(setup);
    await askPerson(setup.t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      teamId: TEAM_ID,
      teamName: "Video team",
      serviceUrl: SERVICE,
    });
    await setup.owner.as.action(api.integrations.microsoftTeams.setAlertChannel, {
      organizationId: setup.team,
      channelId: "19:edits@thread.tacv2",
    });
    vi.useFakeTimers();
    const runId = await setup.t.run(async (ctx) => {
      const automationId = await ctx.db.insert("automations", {
        organizationId: setup.team,
        name: "Weekly clips",
        enabled: true,
        trigger: { kind: "webhook" },
        nodes: [
          {
            id: "approval",
            kind: "approval",
            input: reviewers === "maya" ? { reviewers: [setup.member.id] } : {},
            position: { x: 0, y: 0 },
          },
        ],
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: setup.owner.id,
        updatedAt: Date.now(),
      });
      const started = await startRun(
        ctx,
        (await ctx.db.get(automationId))!,
        "webhook",
        { file_url: "https://files.example/interview.mp4" },
        null,
      );
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    const step = await setup.t.run(
      async (ctx) =>
        (await ctx.db
          .query("runSteps")
          .withIndex("by_run", (q) => q.eq("runId", runId))
          .unique())!,
    );
    return { ...setup, step };
  }

  async function press(
    t: ReturnType<typeof backend>,
    body: Record<string, unknown>,
    secret = SECRET,
  ) {
    return await t.fetch("/teams/alert-action", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await agentToken(secret)}`,
      },
      body: JSON.stringify(body),
    });
  }

  test("posts a card with Approve and Send back, and tags who it waits for", async () => {
    const { step, member, team } = await waiting("maya");
    // With a channel picked, everyone gets a Teams switch in Settings, Notifications.
    expect(
      (await member.as.query(api.team.notifications.get, { organizationId: team })).chatApps,
    ).toEqual(["teams"]);
    // The approval card (an automation waiting also opens a review, posted as review news).
    const cards = posted.filter((one) => one.body.attachments);
    expect(cards).toHaveLength(1);
    const card = (cards[0].body.attachments as { content: Record<string, unknown> }[])[0].content;
    expect(card.body).toContainEqual(
      expect.objectContaining({ text: "Weekly clips is waiting for your approval (Approval)" }),
    );
    // Maya never linked her Microsoft account, so she is named but not tagged.
    expect(card.body).toContainEqual(expect.objectContaining({ text: "For Maya Ortiz" }));
    expect(card.actions).toEqual([
      {
        type: "Action.Submit",
        title: "Approve",
        style: "positive",
        data: { actionId: "takewon_alert_approve", value: step._id },
      },
      {
        type: "Action.Submit",
        title: "Send back",
        data: { actionId: "takewon_alert_send_back", value: step._id },
      },
      expect.objectContaining({ type: "Action.OpenUrl", title: "Open the run in takewon" }),
    ]);
  });

  test("Approve pressed in Teams approves as the linked member, and the card says so", async () => {
    const { t, step } = await waiting();
    const answer = await press(t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      runStepId: step._id,
      decision: "approve",
    });
    expect(await answer.json()).toEqual({ ok: true, message: "Approved." });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const after = await t.run(async (ctx) => await ctx.db.get(step._id));
    expect(after).toMatchObject({ status: "done" });
    const edit = posted.find((one) => one.method === "PUT")!;
    const sent = posted.findIndex((one) => one.method === "POST" && one.body.attachments);
    expect(edit.url).toBe(
      `${SERVICE}/v3/conversations/${encodeURIComponent("19:edits@thread.tacv2")}/activities/activity-${sent + 1}`,
    );
    const card = (edit.body.attachments as { content: Record<string, unknown> }[])[0].content;
    expect(card.body).toContainEqual(expect.objectContaining({ text: "Approved by Jordan Lee." }));
    expect(card.actions).toEqual([expect.objectContaining({ type: "Action.OpenUrl" })]);
  });

  test("a tool the agent asks about: Say No in Teams declines with what was typed in Why Not", async () => {
    const { t, step } = await waiting();
    await t.run(async (ctx) => {
      const run = (await ctx.db.get(step.runId))!;
      await ctx.db.patch(run._id, {
        nodes: run.nodes.map((node) => ({
          ...node,
          kind: "agent",
          input: {
            prompt: "Trim it.",
            tools: [
              {
                type: "step:video-trim",
                name: "trim_video",
                whenToUse: "When the clip is too long.",
                fixed: {},
                decides: ["end"],
                maxUses: 1,
                askFirst: true,
              },
            ],
          },
        })),
      });
      await ctx.db.patch(step._id, {
        stage: "paused",
        agentPause: {
          runId: "run_1",
          toolCallId: "toolu_1",
          tool: "trim_video",
          input: { end: "00:00:30" },
          since: Date.now(),
        },
      });
    });
    const answer = await press(t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      runStepId: step._id,
      decision: "send_back",
      inputs: { "takewon_tool_setting:end": "00:00:30", takewon_tool_reason: "Too short." },
    });
    expect(await answer.json()).toEqual({ ok: true, message: "Declined." });
    const after = await t.run(async (ctx) => await ctx.db.get(step._id));
    expect(after).toMatchObject({
      toolDecided: "declined",
      agentPause: {
        result: {
          error:
            "A person said no to using trim_video. They said: Too short. Finish the job without it.",
        },
      },
    });
  });

  test("someone without a linked account, another organization or a forged press is refused", async () => {
    const { t, step } = await waiting();
    const stranger = await press(t, {
      tenantId: TENANT,
      aadObjectId: "aad-nobody",
      runStepId: step._id,
      decision: "approve",
    });
    expect(await stranger.json()).toMatchObject({
      ok: false,
      message: expect.stringContaining("Link my Microsoft account"),
    });
    const elsewhere = await press(t, {
      tenantId: OTHER_TENANT,
      aadObjectId: JORDAN.id,
      runStepId: step._id,
      decision: "approve",
    });
    expect(await elsewhere.json()).toEqual({
      ok: false,
      message: "This approval no longer exists.",
    });
    const forged = await press(
      t,
      { tenantId: TENANT, aadObjectId: JORDAN.id, runStepId: step._id, decision: "approve" },
      "a-different-secret-that-is-also-long-enough",
    );
    expect(forged.status).toBe(401);
    const odd = await press(t, {
      tenantId: TENANT,
      aadObjectId: JORDAN.id,
      runStepId: step._id,
      decision: "delete",
    });
    expect(odd.status).toBe(400);
    const after = await t.run(async (ctx) => await ctx.db.get(step._id));
    expect(after?.status).toBe("waiting_approval");
  });
});

describe("the look of a Teams alert", () => {
  const alert = {
    title: "Client reel is waiting for your approval",
    lines: ["Check the hook", " "],
    link: "https://dash.test/runs/1",
    linkLabel: "Open the run",
    who: [
      { name: "Jordan Lee", aadObjectId: "aad-jordan" },
      { name: "Maya Ortiz", aadObjectId: null },
    ],
    runStepId: "step-1" as never,
    actions: [
      { id: "approve" as const, label: "Approve" },
      { id: "send_back" as const, label: "Send back" },
    ],
  };

  test("tags known accounts so Teams tells them, and names the rest", () => {
    const { content } = teamsCard(alert);
    expect(content.body).toContainEqual(
      expect.objectContaining({ text: "For <at>Jordan Lee</at>, Maya Ortiz" }),
    );
    expect(content.msteams).toEqual({
      entities: [
        {
          type: "mention",
          text: "<at>Jordan Lee</at>",
          mentioned: { id: "aad-jordan", name: "Jordan Lee" },
        },
      ],
    });
    // Blank lines are left out.
    expect(content.body).toHaveLength(3);
  });

  test("a tool the agent asks about has an input per setting it chose, and Why Not", () => {
    const { content } = teamsCard({
      ...alert,
      toolAsk: {
        tool: "trim_video",
        title: "Trim video",
        files: [],
        settings: [
          {
            name: "start",
            label: "Start",
            value: "0",
            mayChange: false,
            type: "text",
            choices: [],
          },
          {
            name: "end",
            label: "End",
            value: "00:00:30",
            mayChange: true,
            type: "text",
            choices: [],
          },
          {
            name: "fast",
            label: "Fast",
            value: false,
            mayChange: true,
            type: "yes-no",
            choices: [],
          },
        ],
      },
    });
    expect(
      content.body.filter((one) => String((one as { type: string }).type).startsWith("Input.")),
    ).toEqual([
      { type: "Input.Text", id: "takewon_tool_setting:end", label: "End", value: "00:00:30" },
      {
        type: "Input.ChoiceSet",
        id: "takewon_tool_setting:fast",
        label: "Fast",
        style: "compact",
        value: "No",
        choices: [
          { title: "Yes", value: "Yes" },
          { title: "No", value: "No" },
        ],
      },
      expect.objectContaining({ type: "Input.Text", id: "takewon_tool_reason", label: "Why Not" }),
    ]);
    // Once decided, the inputs go with the buttons.
    const settled = teamsCard(
      { ...alert, toolAsk: { tool: "x", title: "X", files: [], settings: [] } },
      "Declined.",
    );
    expect(JSON.stringify(settled.content.body)).not.toContain("Input.");
  });

  test("once decided, says how it ended and drops the buttons", () => {
    const { content } = teamsCard(alert, "Sent back by Maya Ortiz.");
    expect(content.body.at(-1)).toMatchObject({ text: "Sent back by Maya Ortiz." });
    expect(content.actions).toEqual([
      { type: "Action.OpenUrl", title: "Open the run in takewon", url: "https://dash.test/runs/1" },
    ]);
  });
});

describe("the Teams app a team uploads", () => {
  test("names the dashboard's bot and stays within Teams' limits", () => {
    const manifest = teamsManifest({
      botId: "c4d4ec4e-0000-0000-0000-000000000001",
      name: "A name far longer than Teams lets an app have",
      siteUrl: "https://dash.test/",
    });
    expect(manifest.id).toBe("c4d4ec4e-0000-0000-0000-000000000001");
    expect(manifest.bots[0]).toMatchObject({
      botId: "c4d4ec4e-0000-0000-0000-000000000001",
      scopes: ["personal", "team", "groupChat"],
    });
    expect(manifest.name.short.length).toBeLessThanOrEqual(30);
    expect(manifest.validDomains).toEqual(["dash.test", "takewon.com"]);
  });

  test("meets the Teams Store's current rules", () => {
    const manifest = teamsManifest({ botId: "b", name: "takewon", siteUrl: "https://dash.test" });
    // Schema 1.25, and the bot declared fit for standard, private and shared channels.
    expect(manifest.manifestVersion).toBe("1.25");
    expect(manifest.$schema).toContain("/v1.25/");
    expect(manifest.supportsChannelFeatures).toBe("tier1");
    // Privacy and terms on the product's own pages, not the dashboard's home page.
    expect(manifest.developer).toEqual({
      name: "takewon",
      websiteUrl: "https://takewon.com",
      privacyUrl: "https://takewon.com/privacy",
      termsOfUseUrl: "https://takewon.com/terms",
    });
    // Help is offered in every scope the bot is in.
    const [commands] = manifest.bots[0].commandLists;
    expect(commands.scopes).toEqual(manifest.bots[0].scopes);
    expect(commands.commands.map((command) => command.title)).toContain("help");
    for (const command of commands.commands) {
      expect(command.title.length).toBeLessThanOrEqual(32);
      expect(command.description.length).toBeLessThanOrEqual(128);
    }
    // Store limits: short description 80 characters, long one 4,000; it says what is needed.
    expect(manifest.description.short.length).toBeLessThanOrEqual(80);
    expect(manifest.description.full.length).toBeLessThanOrEqual(4000);
    expect(manifest.description.full).toContain("You need a takewon account");
    expect(manifest.description.full).toContain("written by AI");
  });

  test("a self-hoster's own site holds the privacy and terms pages", () => {
    const manifest = teamsManifest({
      botId: "b",
      name: "Clips",
      siteUrl: "https://dash.example.com",
      productSiteUrl: "https://example.com/",
    });
    expect(manifest.developer.privacyUrl).toBe("https://example.com/privacy");
    expect(manifest.developer.termsOfUseUrl).toBe("https://example.com/terms");
    expect(manifest.validDomains).toEqual(["dash.example.com", "example.com"]);
  });

  test("is a zip with the manifest and both icons, served to anyone", async () => {
    const bytes = teamsAppPackage({ botId: "b", name: "takewon", siteUrl: "https://dash.test" });
    const text = Buffer.from(bytes).toString("latin1");
    expect(text.startsWith("PK\u0003\u0004")).toBe(true);
    for (const name of ["manifest.json", "color.png", "outline.png"]) expect(text).toContain(name);
    expect(zip([]).length).toBe(22);
    // It opens as a real zip, and the manifest inside is the one Teams is given.
    const opened = unzipSync(bytes);
    expect(Object.keys(opened).sort()).toEqual(["color.png", "manifest.json", "outline.png"]);
    const inside = JSON.parse(new TextDecoder().decode(opened["manifest.json"]));
    expect(inside).toEqual(
      teamsManifest({ botId: "b", name: "takewon", siteUrl: "https://dash.test" }),
    );
    expect(opened["color.png"].slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    // The same package every time, so Teams does not see a new upload when nothing changed.
    expect(teamsAppPackage({ botId: "b", name: "takewon", siteUrl: "https://dash.test" })).toEqual(
      bytes,
    );

    const { t } = await setUp();
    const served = await t.fetch("/teams/app.zip", { method: "GET" });
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("application/zip");
    expect(served.headers.get("content-disposition")).toContain("takewon for Teams.zip");
  });
});

describe("after the Microsoft sign-in", () => {
  test("it returns to the Teams settings page, and reads the organization from the id token", () => {
    expect(settingsUrl("linked")).toBe(
      "http://localhost:3000/settings/integrations/teams?teams=linked",
    );
    expect(tenantOfIdToken(idToken({ tid: TENANT }))).toBe(TENANT);
    expect(tenantOfIdToken("not-a-token")).toBeNull();
    expect(tenantOfIdToken(undefined)).toBeNull();
    // A middle part whose base64url needs padding, and a name outside ASCII (dash-okrp.2).
    expect(tenantOfIdToken(idToken({ tid: TENANT, name: "Zoë" }))).toBe(TENANT);
  });
});

describe("Teams alert threads", () => {
  test("a channel message is named the way Teams names the thread under it", () => {
    const channel = "19:abc@thread.tacv2";
    expect(teamsChannel(channel)).toBe(true);
    expect(teamsChannel("a:1personal-chat")).toBe(false);
    expect(teamsThread(channel, "1765000000000")).toBe(
      "19:abc@thread.tacv2;messageid=1765000000000",
    );
    // A conversation already inside a thread still names the channel's thread.
    expect(teamsThread(`${channel};messageid=1`, "2")).toBe("19:abc@thread.tacv2;messageid=2");
  });
});
