import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import {
  GRAPH,
  toolkitCalls,
  sharedFiles,
  codes,
  JORDAN,
  recording,
  setUp,
  connect,
  runScheduled,
  uploads,
  jobs,
  setFiles,
  setSharedFiles,
  setChannelFiles,
  setChannelHasRecordings,
} from "./microsoft.testkit";
import { linkedAccounts } from "../lib/linkAccount.testkit";
import { beginMicrosoft, microsoftBack } from "../lib/microsoftLink.testkit";
import { scopesFor } from "../lib/microsoftScopes";

describe("meetings shared with you", () => {
  /** Someone else's meeting recording, shared with the member, in its owner's OneDrive. */
  function sharedRecording(
    id = "shared-1",
    name = "Board Review-20261118_160000-Meeting Recording.mp4",
    minutesAgo = 1,
    size = 3_000_000,
  ) {
    return { driveId: "drive-ana", item: { ...recording(id, name, minutesAgo), size } };
  }

  /** Connects, then switches on shared meetings the way Settings does. */
  async function connectWithShared(setup: Awaited<ReturnType<typeof setUp>>) {
    await connect(setup);
    await runScheduled(setup.t);
    const scopes = scopesFor({ shared: true });
    const begun = await beginMicrosoft(setup.t, setup.owner, "microsoft", scopes);
    codes.c2 = JORDAN;
    const result = await microsoftBack(setup.t, begun, {
      person: setup.owner,
      team: setup.team,
      service: "microsoft",
      query: "code=c2",
    });
    await runScheduled(setup.t);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    return { url: begun.url, result, row };
  }

  test("switching it on asks Microsoft for reading shared files, once", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    await expect(
      setup.owner.as.mutation(api.integrations.microsoft.setIncludeShared, {
        organizationId: setup.team,
        includeShared: true,
      }),
    ).rejects.toThrow(/allow reading files shared with you/);

    const { url, result } = await connectWithShared(setup);
    expect(new URL(url).searchParams.get("scope")).toContain("Files.Read.All");
    expect(result).toBe("shared");
    expect((await linkedAccounts(setup.t, "microsoft"))[0].scope).toContain("Files.Read.All");
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me).toMatchObject({ includeShared: true, sharedGranted: true });

    // Off and on again needs no new sign-in; a later sign-in keeps asking for it.
    const args = { organizationId: setup.team };
    await setup.owner.as.mutation(api.integrations.microsoft.setIncludeShared, {
      ...args,
      includeShared: false,
    });
    await setup.owner.as.mutation(api.integrations.microsoft.setIncludeShared, {
      ...args,
      includeShared: true,
    });
    // Connecting again keeps it: Microsoft sends back every scope it allowed before.
    expect(await connect(setup, JORDAN, { code: "c3" })).toBe("connected");
    const after = await setup.owner.as.query(api.integrations.microsoft.forTeam, args);
    expect(after?.me).toMatchObject({ includeShared: true, sharedGranted: true });
  });

  test("off by default: nothing shared comes in", async () => {
    const setup = await setUp();
    setSharedFiles([sharedRecording()]);
    await connect(setup);
    await runScheduled(setup.t);
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toEqual([]);
    expect(row.includeShared).toBeUndefined();
  });

  test("a recording shared with you comes in from its owner's OneDrive", async () => {
    const setup = await setUp();
    const { row } = await connectWithShared(setup);
    setSharedFiles([
      sharedRecording(),
      // Other videos shared with the member, and a recording from before, stay out.
      { driveId: "drive-ana", item: { ...recording("holiday", "Holiday.mp4"), size: 9 } },
      sharedRecording("old", "Old-20260101_100000-Meeting Recording.mp4", 60 * 24, 4_000_000),
    ]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const [upload, ...more] = await uploads(setup.t);
    expect(more).toEqual([]);
    expect(upload).toMatchObject({
      fileName: expect.stringMatching(/^Board Review \d{4}-\d{2}-\d{2}\.mp4$/),
      size: 3_000_000,
      source: "microsoft",
    });
    const [job] = await jobs(setup.t);
    expect(job.input).toMatchObject({
      file_url: `${GRAPH}/drives/drive-ana/items/shared-1/content`,
    });
    await setup.t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls[0].body.file_url).toBe("https://onedrive.test/dl/shared-1?t=shared");

    // Switched off, a new shared recording waits.
    await setup.owner.as.mutation(api.integrations.microsoft.setIncludeShared, {
      organizationId: setup.team,
      includeShared: false,
    });
    sharedFiles.push(sharedRecording("shared-2", "Next-20261118_170000-Meeting Recording.mp4"));
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toHaveLength(1);
  });

  test("a recording the organizer on the team already brought in is not brought in twice", async () => {
    const setup = await setUp();
    const { row } = await connectWithShared(setup);
    setFiles([recording("item-1", "Board Review-20261118_160000-Meeting Recording.mp4")]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toHaveLength(1);

    setSharedFiles([sharedRecording("shared-1", undefined, 1, 2_000_000)]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toHaveLength(1);
    const imports = await setup.t.run((ctx) => ctx.db.query("microsoftImports").collect());
    expect(imports.find((one) => one.driveId === "drive-ana")).toMatchObject({ status: "done" });
  });

  test("shared recordings are listed with your own, and can be brought in by hand", async () => {
    const setup = await setUp();
    setFiles([recording("mine-1", "Mine-20261116_170000-Meeting Recording.mp4", 60 * 24 * 3)]);
    setSharedFiles([sharedRecording("shared-1", undefined, 60 * 24)]);
    await connectWithShared(setup);
    const past = await setup.owner.as.action(api.integrations.microsoft.pastRecordings, {
      organizationId: setup.team,
    });
    expect(past.map((one) => [one.itemId, one.shared, one.driveId])).toEqual([
      ["shared-1", true, "drive-ana"],
      ["mine-1", false, undefined],
    ]);
    const args = { organizationId: setup.team, itemId: "shared-1", driveId: "drive-ana" };
    expect(await setup.owner.as.action(api.integrations.microsoft.bringIn, args)).toBe("started");
    expect(await setup.owner.as.action(api.integrations.microsoft.bringIn, args)).toBe("already");
    // The same file id in the member's own OneDrive is a different file.
    await expect(
      setup.owner.as.action(api.integrations.microsoft.bringIn, { ...args, driveId: undefined }),
    ).rejects.toThrow(/no longer has/);
  });

  test("a recording no longer shared with you fails for good, saying so", async () => {
    const setup = await setUp();
    const { row } = await connectWithShared(setup);
    setSharedFiles([sharedRecording()]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const [job] = await jobs(setup.t);
    setSharedFiles([]);
    await setup.t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    const [one] = await setup.t.run((ctx) => ctx.db.query("microsoftImports").collect());
    expect(one).toMatchObject({
      status: "failed",
      error: "The recording is no longer shared with you.",
    });
  });
});

describe("channel meetings", () => {
  /** Connects, allows Teams channels the way Settings does, and picks the Edits channel. */
  async function connectWithChannel(setup: Awaited<ReturnType<typeof setUp>>) {
    await connect(setup);
    await runScheduled(setup.t);
    const scopes = scopesFor({ channels: true });
    const begun = await beginMicrosoft(setup.t, setup.owner, "microsoft", scopes);
    codes.c2 = JORDAN;
    const result = await microsoftBack(setup.t, begun, {
      person: setup.owner,
      team: setup.team,
      service: "microsoft",
      query: "code=c2",
    });
    const url = begun.url;
    await runScheduled(setup.t);
    const args = { organizationId: setup.team };
    const listed = await setup.owner.as.action(api.integrations.microsoft.teamChannels, args);
    const picked = await setup.owner.as.action(api.integrations.microsoft.watchChannel, {
      ...args,
      teamId: "team-video",
      teamName: "Video team",
      channelId: "19:edits",
      channelName: "Edits",
    });
    const [row] = await setup.t.run((ctx) => ctx.db.query("microsoftConnections").collect());
    return { url, result, listed, picked, row };
  }

  test("picking channels first asks Microsoft to read the member's teams", async () => {
    const setup = await setUp();
    await connect(setup);
    await runScheduled(setup.t);
    const args = { organizationId: setup.team };
    await expect(
      setup.owner.as.action(api.integrations.microsoft.teamChannels, args),
    ).rejects.toThrow(/allow reading your Teams channels/);

    const { url, result, listed, picked } = await connectWithChannel(setup);
    const scope = new URL(url).searchParams.get("scope") ?? "";
    expect(scope).toContain("Team.ReadBasic.All");
    expect(scope).toContain("Channel.ReadBasic.All");
    expect(result).toBe("channels");
    expect((await linkedAccounts(setup.t, "microsoft"))[0].scope).toContain(
      "Channel.ReadBasic.All",
    );
    expect(listed).toEqual([
      {
        teamId: "team-video",
        teamName: "Video team",
        channels: [
          { id: "19:general", name: "General" },
          { id: "19:edits", name: "Edits" },
        ],
      },
    ]);
    expect(picked).toEqual({ ok: true });
    const view = await setup.owner.as.query(api.integrations.microsoft.forTeam, args);
    expect(view?.me?.channelsGranted).toBe(true);
    expect(view?.channels).toMatchObject([{ teamName: "Video team", channelName: "Edits" }]);

    // Picking it again keeps one; a later sign-in keeps asking for channels.
    await setup.owner.as.action(api.integrations.microsoft.watchChannel, {
      ...args,
      teamId: "team-video",
      teamName: "Video team",
      channelId: "19:edits",
      channelName: "Edits",
    });
    expect(await setup.t.run((ctx) => ctx.db.query("microsoftChannels").collect())).toHaveLength(1);
    expect(await connect(setup, JORDAN, { code: "c3" })).toBe("connected");
    const after = await setup.owner.as.query(api.integrations.microsoft.forTeam, args);
    expect(after?.me?.channelsGranted).toBe(true);
  });

  test("a channel meeting's recording comes in from the channel's files", async () => {
    const setup = await setUp();
    const { row } = await connectWithChannel(setup);
    setChannelFiles([
      recording("chan-1", "Edit Review-20261118_150000-Meeting Recording.mp4"),
      // A recording from before the channel was picked stays out.
      recording("chan-old", "Old-20260101_100000-Meeting Recording.mp4", 60 * 24),
    ]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const [upload, ...more] = await uploads(setup.t);
    expect(more).toEqual([]);
    expect(upload).toMatchObject({
      fileName: expect.stringMatching(/^Edit Review \d{4}-\d{2}-\d{2}\.mp4$/),
      source: "microsoft",
    });
    const [job] = await jobs(setup.t);
    expect(job.input).toMatchObject({
      file_url: `${GRAPH}/drives/drive-video/items/chan-1/content`,
    });
    await setup.t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls[0].body.file_url).toBe("https://sharepoint.test/dl/chan-1?t=channel");

    // Looking again brings nothing in twice.
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toHaveLength(1);
  });

  test("channel recordings come in even with your own meetings switched off", async () => {
    const setup = await setUp();
    const { row } = await connectWithChannel(setup);
    await setup.owner.as.mutation(api.integrations.microsoft.setAutoImport, {
      organizationId: setup.team,
      autoImport: false,
    });
    setFiles([recording("own-1")]);
    setChannelFiles([recording("chan-1", "Edit Review-20261118_150000-Meeting Recording.mp4")]);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    const all = await setup.t.run((ctx) => ctx.db.query("microsoftImports").collect());
    expect(all.map((one) => one.itemId)).toEqual(["chan-1"]);
  });

  test("no Recordings folder in the channel yet: nothing happens", async () => {
    const setup = await setUp();
    const { row } = await connectWithChannel(setup);
    setChannelHasRecordings(false);
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toEqual([]);
  });

  test("stopping a channel, or disconnecting, means its recordings no longer come in", async () => {
    const setup = await setUp();
    const { row } = await connectWithChannel(setup);
    const args = { organizationId: setup.team };
    const [channel] = await setup.t.run((ctx) => ctx.db.query("microsoftChannels").collect());
    // Someone else on the team cannot stop it.
    await setup.member.as.mutation(api.integrations.microsoft.unwatchChannel, {
      ...args,
      channelRowId: channel._id,
    });
    expect(await setup.t.run((ctx) => ctx.db.query("microsoftChannels").collect())).toHaveLength(1);
    await setup.owner.as.mutation(api.integrations.microsoft.unwatchChannel, {
      ...args,
      channelRowId: channel._id,
    });
    setChannelFiles([recording("chan-1", "Edit Review-20261118_150000-Meeting Recording.mp4")]);
    await setup.owner.as.mutation(api.integrations.microsoft.setAutoImport, {
      ...args,
      autoImport: false,
    });
    await setup.t.action(internal.integrations.microsoft.check, { connectionId: row._id });
    expect(await uploads(setup.t)).toEqual([]);

    await setup.owner.as.action(api.integrations.microsoft.watchChannel, {
      ...args,
      teamId: "team-video",
      teamName: "Video team",
      channelId: "19:edits",
      channelName: "Edits",
    });
    await setup.owner.as.mutation(api.integrations.microsoft.disconnect, args);
    expect(await setup.t.run((ctx) => ctx.db.query("microsoftChannels").collect())).toEqual([]);
  });
});
