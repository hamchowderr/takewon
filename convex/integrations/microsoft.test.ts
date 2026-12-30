import { describe, expect, test } from "vitest";
import { api, components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { pickRecording, topicOf } from "../lib/microsoft";
import { expireLinked, linkedAccounts } from "../lib/linkAccount.testkit";
import { beginMicrosoft, microsoftBack } from "../lib/microsoftLink.testkit";
import { addPerson, addTeam } from "../test.setup";
import {
  LOGIN,
  GRAPH,
  codes,
  refreshes,
  tokenScopes,
  toolkitCalls,
  subscriptions,
  JORDAN,
  recording,
  setUp,
  connect,
  expireMicrosoft,
  runScheduled,
  uploads,
  jobs,
  setRefreshAnswer,
  setFiles,
  setHasFolder,
} from "./microsoft.testkit";

describe("reading OneDrive", () => {
  test("the meeting's name comes from Teams' file name", () => {
    expect(topicOf("Weekly Sync-20261118_170302-Meeting Recording.mp4")).toBe("Weekly Sync");
    expect(topicOf("Kundengespräch-20261118_170302-Besprechungsaufzeichnung.mp4")).toBe(
      "Kundengespräch",
    );
    expect(topicOf("My upload.mp4")).toBe("My upload");
  });

  test("only finished videos count, and the meeting started its length before the file", () => {
    const now = Date.UTC(2026, 10, 18, 18);
    const picked = pickRecording(
      { ...recording(), createdDateTime: new Date(now).toISOString() },
      now,
    );
    expect(picked).toMatchObject({ itemId: "item-1", topic: "Weekly Sync", minutes: 42 });
    expect(picked?.startTime).toBe(now - 42 * 60_000);
    expect(pickRecording({ ...recording(), file: { mimeType: "text/vtt" } }, now)).toBeNull();
    expect(pickRecording({ ...recording(), size: 0 }, now)).toBeNull();
    expect(pickRecording({ id: "f", name: "Folder", folder: {} }, now)).toBeNull();
  });
});

describe("connecting Microsoft 365", () => {
  test("a member signs in, Settings shows the account, and the OneDrive is watched", async () => {
    const setup = await setUp();
    const begun = await beginMicrosoft(setup.t, setup.owner, "microsoft");
    const start = new URL(begun.url);
    expect(start.origin + start.pathname).toBe(`${LOGIN}/oauth2/v2.0/authorize`);
    expect(start.searchParams.get("client_id")).toBe("ms-client-id");
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/microsoft/callback");
    expect(start.searchParams.get("prompt")).toBe("select_account");
    expect(new Set(start.searchParams.get("scope")?.split(" "))).toEqual(
      new Set(["Files.Read", "offline_access", "User.Read"]),
    );

    codes.c1 = JORDAN;
    const back = { person: setup.owner, team: setup.team, service: "microsoft" as const };
    expect(await microsoftBack(setup.t, begun, { ...back, query: "code=c1" })).toBe("connected");
    await runScheduled(setup.t);
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me).toMatchObject({
      msName: "Jordan Lee",
      msEmail: JORDAN.mail,
      autoImport: true,
      needsReconnect: false,
    });
    const memberView = await setup.member.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(memberView?.me).toBeNull();
    expect(memberView?.others).toEqual([{ msName: "Jordan Lee", memberName: "Jordan Lee" }]);

    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0].body).toMatchObject({
      changeType: "updated",
      notificationUrl: "https://site.test/microsoft/events",
      resource: "/me/drive/root",
    });
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    expect(row.subscriptionId).toBe("sub-1");
    expect(row.clientState).toBe(subscriptions[0].body.clientState);
    expect(row.recordingsFolderId).toBe("folder-rec");
    // The sign-in is on the member's Better Auth account, encrypted; the row only points.
    const [account] = await linkedAccounts(setup.t, "microsoft");
    expect(row.authAccountId).toBe(account._id);
    expect(row.accessTokenCipher).toBeUndefined();
    expect(account.accountId).toBe(JORDAN.id);
    expect(account.accessToken).not.toContain("access-c1");
    expect(account.refreshToken).not.toContain("refresh-1");
  });

  test("an account already on another team, or someone else's, is refused", async () => {
    const setup = await setUp();
    // Microsoft closed before it finished: Better Auth sends Settings back refused, and
    // the dashboard's log says why without the code.
    const begun = await beginMicrosoft(setup.t, setup.owner, "microsoft");
    const back = { person: setup.owner, team: setup.team, service: "microsoft" as const };
    expect(
      await microsoftBack(setup.t, begun, {
        ...back,
        query: "error=access_denied&error_description=The%20user%20cancelled",
      }),
    ).toBe("refused");

    expect(await connect(setup)).toBe("connected");
    // Linked to another person already: Better Auth refuses it.
    const otherTeam = await addTeam(setup.t, "Other Studio");
    const stranger = await addPerson(setup.t, "Sam Park", [otherTeam]);
    expect(await connect(setup, JORDAN, { person: stranger, team: otherTeam, code: "c2" })).toBe(
      "refused",
    );
    // The same person on another team: one account has one home.
    await setup.t.run((ctx) =>
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "member",
          data: {
            organizationId: otherTeam,
            userId: setup.owner.id,
            role: "member",
            createdAt: Date.now(),
          },
        },
      }),
    );
    expect(await connect(setup, JORDAN, { team: otherTeam, code: "c3" })).toBe("taken");
    expect(await linkedAccounts(setup.t, "microsoft")).toHaveLength(1);
  });

  test("an account that did not allow reading files is let go", async () => {
    const setup = await setUp();
    expect(await connect(setup, JORDAN, { scopes: ["offline_access", "User.Read"] })).toBe(
      "missing_access",
    );
    await runScheduled(setup.t);
    expect(await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect())).toEqual([]);
    expect(await linkedAccounts(setup.t, "microsoft")).toEqual([]);
  });

  test("nobody signs in with Microsoft: it is only linked from Settings", async () => {
    const setup = await setUp();
    const response = await setup.t.fetch("/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ provider: "microsoft", callbackURL: "/" }),
    });
    expect(response.status).toBe(400);
  });

  test("nothing to press when the dashboard has no Microsoft app", async () => {
    delete process.env.MICROSOFT_CLIENT_SECRET;
    const setup = await setUp();
    expect(
      (
        await setup.owner.as.query(api.integrations.microsoft.forTeam, {
          organizationId: setup.team,
        })
      )?.ready,
    ).toBe(false);
    expect(
      await setup.owner.as.action(api.integrations.microsoft.attach, {
        organizationId: setup.team,
      }),
    ).toBe("not_ready");
  });

  test("disconnecting forgets the account and stops the watch", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    await setup.owner.as.mutation(api.integrations.microsoft.disconnect, {
      organizationId: setup.team,
    });
    await runScheduled(setup.t);
    expect(await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect())).toEqual([]);
    expect(subscriptions.at(-1)).toMatchObject({
      method: "DELETE",
      url: `${GRAPH}/subscriptions/sub-1`,
    });
  });
});

describe("Microsoft's change notices", () => {
  test("Microsoft's check of the address is answered with its token, as plain text", async () => {
    const setup = await setUp();
    const answer = await setup.t.fetch("/microsoft/events?validationToken=abc%20123", {
      method: "POST",
    });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toContain("text/plain");
    expect(await answer.text()).toBe("abc 123");
  });

  test("a notice for the watch brings the new recording in, once", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    setFiles([
      recording(),
      { ...recording("notes-1", "Weekly Sync notes.vtt"), file: { mimeType: "text/vtt" } },
    ]);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    const notice = {
      value: [{ subscriptionId: "sub-1", clientState: row.clientState, changeType: "updated" }],
    };
    const answer = await setup.t.fetch("/microsoft/events", {
      method: "POST",
      body: JSON.stringify(notice),
    });
    expect(answer.status).toBe(202);
    // Microsoft sends several notices for one change: still one upload.
    await setup.t.fetch("/microsoft/events", { method: "POST", body: JSON.stringify(notice) });
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });

    const [upload, ...more] = await uploads(setup.t);
    expect(more).toEqual([]);
    expect(upload).toMatchObject({
      fileName: expect.stringMatching(/^Weekly Sync \d{4}-\d{2}-\d{2}\.mp4$/),
      contentType: "video/mp4",
      size: 2_000_000,
      status: "uploading",
      source: "microsoft",
      createdBy: setup.owner.id,
    });
    // Kept in its own folder, beside the other places recordings come from.
    expect(upload.key).toMatch(/^Uploads\/Microsoft Teams\/[^/]+$/);
    const [job] = await jobs(setup.t);
    expect(job.stepId).toBe("storage-upload-s3");
    expect(job.input).toEqual({
      file_url: `${GRAPH}/me/drive/items/item-1/content`,
      filename: `teams/${setup.team}/${upload.key}`,
    });
    expect(
      await setup.owner.as.query(api.automations.jobs.list, { organizationId: setup.team }),
    ).toEqual([]);
  });

  test("a notice with the wrong secret, or for a watch nobody has, does nothing", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    setFiles([recording()]);
    for (const value of [
      [{ subscriptionId: "sub-1", clientState: "made-up" }],
      [{ subscriptionId: "sub-9", clientState: "made-up" }],
    ]) {
      const answer = await setup.t.fetch("/microsoft/events", {
        method: "POST",
        body: JSON.stringify({ value }),
      });
      expect(answer.status).toBe(202);
    }
    await runScheduled(setup.t);
    expect(await uploads(setup.t)).toEqual([]);
  });

  test("recordings from before connecting wait to be brought in by hand", async () => {
    const setup = await setUp();
    setFiles([recording("old-1", "Old Call-20261001_100000-Meeting Recording.mp4", 60 * 24 * 3)]);
    await connect(setup);
    await runScheduled(setup.t);
    expect(await uploads(setup.t)).toEqual([]);
  });

  test("with bringing in switched off, a new recording waits", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    await setup.owner.as.mutation(api.integrations.microsoft.setAutoImport, {
      organizationId: setup.team,
      autoImport: false,
    });
    setFiles([recording()]);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toEqual([]);
  });

  test("with no toolkit, the import says what to do", async () => {
    const setup = await setUp({ toolkit: false });
    setFiles([recording()]);
    await connect(setup);
    await runScheduled(setup.t);
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.imports).toMatchObject([
      { status: "failed", error: expect.stringMatching(/toolkit/) },
    ]);
    expect(await uploads(setup.t)).toEqual([]);
  });

  test("no Recordings folder yet: nothing happens until Teams makes one", async () => {
    const setup = await setUp();
    setHasFolder(false);
    await connect(setup);
    await runScheduled(setup.t);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    expect(row.recordingsFolderId).toBeUndefined();
    setHasFolder(true);
    setFiles([recording()]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toHaveLength(1);
  });

  test("the check every 15 minutes renews a watch that is running out", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    await setup.t.run(async (ctx) => {
      const [row] = await ctx.db.query("microsoftConnections").collect();
      await ctx.db.patch(row._id, { subscriptionExpiresAt: Date.now() + 60_000 });
    });
    await setup.t.action(internal.integrations.microsoft.sweep, {});
    await runScheduled(setup.t);
    expect(subscriptions.at(-1)).toMatchObject({
      method: "PATCH",
      url: `${GRAPH}/subscriptions/sub-1`,
    });
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    expect(row.subscriptionExpiresAt).toBeGreaterThan(Date.now() + 20 * 24 * 60 * 60 * 1000);
  });

  test("a sign-in Microsoft no longer accepts asks the member to connect again", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    setRefreshAnswer(400);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await expireMicrosoft(setup);
    setFiles([recording()]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me?.needsReconnect).toBe(true);
    expect(await uploads(setup.t)).toEqual([]);
  });

  test("a sign-in Microsoft wants the member to renew in person asks to connect again", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    setRefreshAnswer("interaction_required");
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await expireMicrosoft(setup);
    setFiles([recording()]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me?.needsReconnect).toBe(true);
  });

  test("Microsoft down for a while keeps the sign-in; the next check brings it in", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    setRefreshAnswer(503);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await expireMicrosoft(setup);
    setFiles([recording()]);
    await setup.t
      .action(internal.integrations.microsoft.check, { connectionId: row._id })
      .catch(() => undefined);
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me?.needsReconnect).toBe(false);
    setRefreshAnswer(200);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toHaveLength(1);
  });

  test("a renewal asks Microsoft again for every scope the account was granted", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await expireMicrosoft(setup);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(refreshes).toBe(1);
    expect(new Set(tokenScopes.at(-1)?.split(" "))).toEqual(
      new Set(["Files.Read", "offline_access", "User.Read"]),
    );
  });
});

describe("the toolkit bringing a recording in", () => {
  async function started() {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    setFiles([recording()]);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const [job] = await jobs(setup.t);
    return { ...setup, job };
  }

  test("bringing it in leaves the shared line alone; the job is put in line right after", async () => {
    // The line is shared by every team, so an import that wrote to it clashed with jobs
    // starting or finishing at the same moment, and the file was lost.
    const { t, job } = await started();
    expect(job.queueItemId).toBeUndefined();
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.map((one) => one.name)).toContain("automations/jobs:pumpTeam");
  });

  test("the toolkit is sent a fresh OneDrive link as the job goes, never a sign-in", async () => {
    const { t, job } = await started();
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toHaveLength(1);
    expect(toolkitCalls[0].url).toBe("https://toolkit.example/v1/s3/upload");
    expect(toolkitCalls[0].body.file_url).toBe("https://onedrive.test/dl/item-1?t=fresh");
    expect(JSON.stringify(toolkitCalls[0].body)).not.toContain("access-");
    expect((await t.run((ctx) => ctx.db.get(job._id)))?.status).toBe("running");
  });

  test("an expired access token is renewed first", async () => {
    const { t, job } = await started();
    await expireLinked(t, "microsoft");
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(refreshes).toBe(1);
    expect(toolkitCalls[0].body.file_url).toBe("https://onedrive.test/dl/item-1?t=fresh");
  });

  test("a recording deleted from OneDrive fails for good, saying so", async () => {
    const { t, team, owner, job } = await started();
    setFiles([]);
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toEqual([]);
    const view = await owner.as.query(api.integrations.microsoft.forTeam, { organizationId: team });
    expect(view?.imports).toMatchObject([
      { status: "failed", error: "The recording is no longer in OneDrive." },
    ]);
  });

  test("once the file is in, it is a ready upload in the library", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { file_url: "https://r2.example/x.mp4" },
    });
    const [upload] = await uploads(t);
    expect(upload.status).toBe("ready");
    const library = await t.run((ctx) => ctx.db.query("libraryItems").collect());
    expect(library.map((item) => item.uploadId)).toEqual([upload._id]);
    const view = await owner.as.query(api.integrations.microsoft.forTeam, { organizationId: team });
    expect(view?.imports).toMatchObject([{ topic: "Weekly Sync", status: "done" }]);
    expect(await owner.as.query(api.automations.jobs.outputs, { organizationId: team })).toEqual(
      [],
    );
  });

  test("a failed copy says why, takes the upload away, and can be brought in again", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "403 Forbidden",
    });
    expect(await uploads(t)).toEqual([]);
    const past = await owner.as.action(api.integrations.microsoft.pastRecordings, {
      organizationId: team,
    });
    expect(past).toMatchObject([{ itemId: "item-1", brought: false, minutes: 42 }]);
    expect(
      await owner.as.action(api.integrations.microsoft.bringIn, {
        organizationId: team,
        itemId: "item-1",
      }),
    ).toBe("started");
    const imports = await t.run((ctx) => ctx.db.query("microsoftImports").collect());
    expect(imports).toHaveLength(1);
    expect(imports[0].status).toBe("importing");
    expect(imports[0].jobId).not.toBe(job._id as Id<"jobs">);
  });
});

describe("past recordings", () => {
  test("lists the last 30 days, and brings one in by hand once", async () => {
    const setup = await setUp();
    setFiles([
      recording("old-1", "Client Kickoff-20261116_170000-Meeting Recording.mp4", 60 * 24 * 2),
      recording("ancient", "Long Ago-20260801_170000-Meeting Recording.mp4", 60 * 24 * 60),
    ]);
    await connect(setup);
    await runScheduled(setup.t);
    const past = await setup.owner.as.action(api.integrations.microsoft.pastRecordings, {
      organizationId: setup.team,
    });
    expect(past).toEqual([
      {
        itemId: "old-1",
        topic: "Client Kickoff",
        startTime: expect.any(Number),
        minutes: 42,
        size: 2_000_000,
        shared: false,
        brought: false,
      },
    ]);
    const args = { organizationId: setup.team, itemId: "old-1" };
    expect(await setup.owner.as.action(api.integrations.microsoft.bringIn, args)).toBe("started");
    expect(await setup.owner.as.action(api.integrations.microsoft.bringIn, args)).toBe("already");
    const again = await setup.owner.as.action(api.integrations.microsoft.pastRecordings, {
      organizationId: setup.team,
    });
    expect(again[0].brought).toBe(true);
    await expect(
      setup.owner.as.action(api.integrations.microsoft.bringIn, { ...args, itemId: "ancient" }),
    ).rejects.toThrow(/no longer has/);
  });

  test("someone who has not connected is asked to", async () => {
    const setup = await setUp();
    await expect(
      setup.member.as.action(api.integrations.microsoft.pastRecordings, {
        organizationId: setup.team,
      }),
    ).rejects.toThrow(/Connect your Microsoft account/);
  });
});
