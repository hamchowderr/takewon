import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { GOOGLE_DRIVE_SCOPES } from "../lib/googleDrive";
import { grantedAll, GOOGLE_MEET_SCOPES, meetingTitle } from "../lib/googleMeet";
import { addPerson, addTeam } from "../test.setup";
import { beginGoogle, googleBack, linkGoogle } from "../lib/googleLink.testkit";
import { expireLinked, linkedAccounts } from "../lib/linkAccount.testkit";
import {
  G,
  codes,
  refreshes,
  revoked,
  toolkitCalls,
  conferenceFilters,
  conferences,
  driveFiles,
  driveLists,
  JORDAN,
  setUp,
  connect,
  HOUR,
  meetingEnded,
  connectionOf,
  connectedEarlier,
  oldRecordingInDrive,
  setGranted,
  setRefreshAnswer,
  expireGoogle,
} from "./googleMeet.testkit";

describe("reading Google's answers", () => {
  test("the meeting's title comes from the name Meet gives the file in Drive", () => {
    expect(meetingTitle("Weekly Sync (2026-11-18 10:02 GMT-8) - Recording")).toBe("Weekly Sync");
    expect(meetingTitle("Weekly Sync - 2026/11/18 10:02 PST - Recording")).toBe("Weekly Sync");
    expect(meetingTitle("abc-defg-hij (2026-11-18 10:02 GMT-8) – Recording.mp4")).toBe(
      "abc-defg-hij",
    );
    expect(meetingTitle(undefined)).toBe("");
  });

  test("how long a recording ran, and whether every needed access was allowed", () => {
    expect(grantedAll(GOOGLE_MEET_SCOPES.join(" "))).toBe(true);
    expect(grantedAll("openid email https://www.googleapis.com/auth/meetings.space.readonly")).toBe(
      false,
    );
  });

  test("asks Google only for Meet's own files in Drive, and nothing on the calendar", () => {
    expect(GOOGLE_MEET_SCOPES).toEqual([
      "openid",
      "email",
      "profile",
      "https://www.googleapis.com/auth/drive.meet.readonly",
    ]);
    expect(GOOGLE_MEET_SCOPES.join(" ")).not.toContain("meetings.space");
    expect(GOOGLE_MEET_SCOPES.join(" ")).not.toContain("calendar");
  });
});

describe("connecting Google Meet", () => {
  test("a member signs in with Google and Settings shows their account; tokens are kept secret", async () => {
    const setup = await setUp();
    const begun = await beginGoogle(setup.t, setup.owner, "meet");
    const start = new URL(begun.url);
    expect(start.origin + start.pathname).toBe(`${G}/o/oauth2/v2/auth`);
    expect(start.searchParams.get("client_id")).toBe("google-client-id");
    expect(start.searchParams.get("redirect_uri")).toBe("https://site.test/google-meet/callback");
    expect(start.searchParams.get("access_type")).toBe("offline");
    expect(start.searchParams.get("scope")).toContain("drive.meet.readonly");

    codes.c1 = JORDAN;
    const back = { person: setup.owner, team: setup.team, service: "meet" as const };
    expect(await googleBack(setup.t, begun, { ...back, query: "code=c1" })).toBe("connected");
    const view = await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me).toMatchObject({
      googleName: "Jordan Lee",
      googleEmail: JORDAN.email,
      autoImport: true,
      signInLost: false,
    });
    const memberView = await setup.member.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(memberView?.me).toBeNull();
    expect(memberView?.others).toEqual([{ googleName: "Jordan Lee", memberName: "Jordan Lee" }]);

    const [row] = await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect());
    const [linked] = await linkedAccounts(setup.t, "google-workspace");
    expect(row.authAccountId).toBe(linked._id);
    expect(linked.accessToken).not.toContain("access-c1");
    expect(linked.refreshToken).not.toContain("refresh-1");
  });

  test("a sign-in that is cancelled, missing access, or already on another team, is refused", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const setup = await setUp();
    const closed = await beginGoogle(setup.t, setup.owner, "meet");
    const back = { person: setup.owner, team: setup.team, service: "meet" as const };
    expect(await googleBack(setup.t, closed, { ...back, query: "error=access_denied" })).toBe(
      "refused",
    );

    // The person unticked Drive on Google's page: nothing is kept, and Google is told.
    setGranted("openid email profile https://www.googleapis.com/auth/meetings.space.readonly");
    expect(await connect(setup)).toBe("missing_access");
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect())).toEqual([]);
    expect(revoked).toEqual(["access-c1"]);

    setGranted(GOOGLE_MEET_SCOPES.join(" "));
    expect(await connect(setup, JORDAN, { code: "c2" })).toBe("connected");
    const otherTeam = await addTeam(setup.t, "Other Studio");
    const stranger = await addPerson(setup.t, "Sam Park", [otherTeam]);
    expect(await connect(setup, JORDAN, { person: stranger, team: otherTeam, code: "c3" })).toBe(
      "refused",
    );
  });

  test("nothing to press when the dashboard has no Google app", async () => {
    delete process.env.GOOGLE_MEET_CLIENT_SECRET;
    const setup = await setUp();
    expect(
      (
        await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
          organizationId: setup.team,
        })
      )?.ready,
    ).toBe(false);
    expect(
      await setup.owner.as.action(api.integrations.googleMeet.attach, {
        organizationId: setup.team,
      }),
    ).toBe("not_ready");
  });

  test("disconnecting forgets the account and tells Google", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await connect(setup);
    await setup.owner.as.mutation(api.integrations.googleMeet.disconnect, {
      organizationId: setup.team,
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect())).toEqual([]);
    expect(revoked).toEqual(["access-c1"]);
  });

  test("Meet and Drive share one linked Google account, let go once neither uses it", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await connect(setup);
    codes.d1 = JORDAN;
    // include_granted_scopes: Google answers with everything the account has granted.
    setGranted([...GOOGLE_MEET_SCOPES, ...GOOGLE_DRIVE_SCOPES].join(" "));
    expect(
      await linkGoogle(setup.t, {
        person: setup.owner,
        team: setup.team,
        service: "drive",
        code: "d1",
      }),
    ).toBe("connected");
    const linked = await linkedAccounts(setup.t, "google-workspace");
    expect(linked).toHaveLength(1);
    expect(linked[0].scope).toContain("drive.meet.readonly");
    expect(linked[0].scope).toContain(GOOGLE_DRIVE_SCOPES[GOOGLE_DRIVE_SCOPES.length - 1]);
    const [meet] = await setup.t.run((ctx) => ctx.db.query("googleMeetConnections").collect());
    const [drive] = await setup.t.run((ctx) => ctx.db.query("googleDriveConnections").collect());
    expect(meet.authAccountId).toBe(linked[0]._id);
    expect(drive.authAccountId).toBe(linked[0]._id);

    await setup.owner.as.mutation(api.integrations.googleMeet.disconnect, {
      organizationId: setup.team,
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(revoked).toEqual([]);
    expect(await linkedAccounts(setup.t, "google-workspace")).toHaveLength(1);
    await setup.owner.as.mutation(api.integrations.googleDrive.disconnect, {
      organizationId: setup.team,
    });
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(revoked).toHaveLength(1);
    expect(await linkedAccounts(setup.t, "google-workspace")).toEqual([]);
  });
});

describe("checking for finished recordings", () => {
  test("a recording Meet finished saving becomes an upload on its way, streamed by the toolkit", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    meetingEnded();
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(1);
    // The next check finds the same recording: still one upload.
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    // It asks Drive only for the person's own Meet recordings saved since connecting, and
    // never asks Meet about the meetings themselves.
    expect(driveLists[0].get("q")).toContain(
      `'me' in owners and createdTime > '${new Date(row.watchFrom).toISOString()}'`,
    );
    expect(conferenceFilters).toEqual([]);

    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({
      contentType: "video/mp4",
      size: 2_000_000,
      status: "uploading",
      source: "google_meet",
      createdBy: setup.owner.id,
    });
    expect(uploads[0].fileName).toMatch(/^Weekly Sync Launch Plan \d{4}-\d{2}-\d{2}\.mp4$/);
    expect(uploads[0].key).toMatch(/^Uploads\/Google Meet\/Weekly Sync Launch Plan [\d-]+\.mp4$/);

    const jobs = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
    expect(jobs).toHaveLength(1);
    expect(jobs[0].stepId).toBe("storage-upload-s3");
    expect(jobs[0].input).toEqual({
      file_url: `${G}/drive/v3/files/1kuceFZohVoCh6FulBHxwy6I15Ogpc4hP?alt=media`,
      filename: `teams/${setup.team}/${uploads[0].key}`,
    });
    // No Google sign-in is kept where the job is.
    expect(JSON.stringify(jobs[0])).not.toContain("access-");
    // Step jobs on the Steps page leave it out.
    expect(
      await setup.owner.as.query(api.automations.jobs.list, { organizationId: setup.team }),
    ).toEqual([]);

    const view = await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.imports).toMatchObject([
      { topic: "Weekly Sync: Launch / Plan", status: "importing" },
    ]);
  });

  test("a recording still being saved, a meeting still going, or a file deleted from Drive, waits", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    meetingEnded({ id: "conf-saving", file: "fileStillSaving01", state: "ENDED" });
    conferences.push({ name: "conferenceRecords/conf-live", startTime: new Date().toISOString() });
    const gone = meetingEnded({ id: "conf-gone", file: "fileDeletedFromDrive" });
    delete driveFiles[gone.file];
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });

  test("every few minutes, each account bringing recordings in is checked", async () => {
    vi.useFakeTimers();
    const setup = await setUp();
    await connect(setup);
    const row = await connectionOf(setup);
    await setup.t.run((ctx) => ctx.db.patch(row._id, { watchFrom: Date.now() - 24 * HOUR }));
    meetingEnded();
    await setup.t.mutation(internal.integrations.googleMeet.checkAll, {});
    await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
    // Running every timer also runs out the job's wait for the toolkit; the check itself
    // is what counts here: the recording was found and a job made to bring it in.
    const imports = await setup.t.run((ctx) => ctx.db.query("googleMeetImports").collect());
    expect(imports).toHaveLength(1);
    expect(imports[0].jobId).toBeDefined();
  });

  test("with bringing in switched off, nothing is asked; switched back on, it starts from then", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    meetingEnded();
    await setup.owner.as.mutation(api.integrations.googleMeet.setAutoImport, {
      organizationId: setup.team,
      autoImport: false,
    });
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    expect(conferenceFilters).toEqual([]);
    await setup.owner.as.mutation(api.integrations.googleMeet.setAutoImport, {
      organizationId: setup.team,
      autoImport: true,
    });
    expect((await connectionOf(setup)).watchFrom).toBeGreaterThan(Date.now() - 60_000);
  });

  test("when Google stops accepting the sign-in, checks stop and Settings says so", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    await expireGoogle(setup, Date.now() - 1000);
    meetingEnded();
    // Google being down keeps the sign-in.
    setRefreshAnswer(503);
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    expect((await connectionOf(setup)).signInLostAt).toBeUndefined();
    setRefreshAnswer(400);
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    const view = await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me?.signInLost).toBe(true);
    // Connecting again picks up where it left off.
    setRefreshAnswer(200);
    await connect(setup, JORDAN, { code: "c2" });
    expect((await connectionOf(setup)).signInLostAt).toBeUndefined();
  });

  test("with no toolkit, the import says what to do, and the check does not keep retrying", async () => {
    const setup = await setUp({ toolkit: false });
    const row = await connectedEarlier(setup);
    meetingEnded();
    await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id });
    await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id });
    const view = await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.imports).toMatchObject([
      { status: "failed", error: expect.stringMatching(/toolkit/) },
    ]);
    expect(await setup.t.run((ctx) => ctx.db.query("jobs").collect())).toEqual([]);
    expect(await setup.t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });
});

describe("the toolkit bringing a recording in", () => {
  async function started() {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    meetingEnded();
    await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id });
    const [job] = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
    return { ...setup, job };
  }

  test("the toolkit is sent a fresh Google sign-in as a header, made as the job is sent", async () => {
    const { t, job } = await started();
    // The toolkit may queue the job a while, so it gets a sign-in with most of its hour
    // left: one with half an hour to go is renewed first.
    await expireLinked(t, "google-workspace", Date.now() + 30 * 60 * 1000);
    const before = refreshes;
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toHaveLength(1);
    expect(toolkitCalls[0].url).toBe("https://toolkit.example/v1/s3/upload");
    expect(refreshes).toBe(before + 1);
    expect(toolkitCalls[0].body).toMatchObject({
      file_url: `${G}/drive/v3/files/1kuceFZohVoCh6FulBHxwy6I15Ogpc4hP?alt=media`,
      download_headers: { Authorization: `Bearer access-renewed-${refreshes}` },
    });
    expect((await t.run((ctx) => ctx.db.get(job._id)))?.status).toBe("running");
  });

  test("once the file is in, it is a ready upload in the library", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { file_url: "https://r2.example/x.mp4" },
    });
    const [upload] = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(upload.status).toBe("ready");
    const library = await t.run((ctx) => ctx.db.query("libraryItems").collect());
    expect(library.map((item) => item.uploadId)).toEqual([upload._id]);
    const view = await owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: team,
    });
    expect(view?.imports).toMatchObject([{ status: "done" }]);
    // The copy is not shown as a step's output.
    expect(await owner.as.query(api.automations.jobs.outputs, { organizationId: team })).toEqual(
      [],
    );
  });

  test("a failed copy says why, takes the upload away, and can be brought in again by hand", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "403 Forbidden",
    });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
    const view = await owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: team,
    });
    expect(view?.imports).toMatchObject([{ status: "failed", error: "403 Forbidden" }]);

    const past = await owner.as.action(api.integrations.googleMeet.pastRecordings, {
      organizationId: team,
    });
    expect(past.recordings).toMatchObject([
      { driveFileId: "1kuceFZohVoCh6FulBHxwy6I15Ogpc4hP", standing: "new", minutes: 42 },
    ]);
    expect(
      await owner.as.action(api.integrations.googleMeet.bringIn, {
        organizationId: team,
        driveFileIds: ["1kuceFZohVoCh6FulBHxwy6I15Ogpc4hP"],
      }),
    ).toMatchObject({ started: 1 });
    const imports = await t.run((ctx) => ctx.db.query("googleMeetImports").collect());
    expect(imports).toHaveLength(1);
    expect(imports[0].status).toBe("importing");
    expect(imports[0].jobId).not.toBe(job._id as Id<"jobs">);
  });
});

describe("past recordings", () => {
  test("finds every Meet recording in Drive in one go, long past 30 days, newest first", async () => {
    const setup = await setUp();
    await connect(setup);
    const { start } = meetingEnded({ endedAgo: 3 * 24 * HOUR });
    for (let day = 40; day < 40 + 150; day++) oldRecordingInDrive(`oldRecordingFile${day}`, day);
    // Transcripts and notes Meet saves are documents, not recordings.
    driveFiles.transcriptDocFile1 = {
      id: "transcriptDocFile1",
      name: "Weekly Sync - Transcript",
      mimeType: "application/vnd.google-apps.document",
      createdTime: new Date().toISOString(),
    };

    const found = await setup.owner.as.action(api.integrations.googleMeet.pastRecordings, {
      organizationId: setup.team,
    });
    expect(found.complete).toBe(true);
    expect(found.recordings).toHaveLength(151);
    expect(found.recordings[0]).toEqual({
      driveFileId: "1kuceFZohVoCh6FulBHxwy6I15Ogpc4hP",
      topic: "Weekly Sync: Launch / Plan",
      startTime: start,
      minutes: 42,
      size: 2_000_000,
      standing: "new",
      sharedBy: null,
    });
    expect(found.recordings[1]).toMatchObject({ topic: "Client Call 40", minutes: 30 });
    expect(found.recordings.at(-1)).toMatchObject({ topic: "Client Call 189" });
    // Drive is asked for Meet's videos, newest first, page after page until the end.
    expect(driveLists).toHaveLength(2);
    expect(driveLists[0].get("q")).toBe("mimeType contains 'video/' and trashed = false");
    expect(driveLists[0].get("orderBy")).toBe("createdTime desc");
    expect(driveLists[1].get("pageToken")).toBe("100");
  });

  test("brings over the picked recordings with one press, each once", async () => {
    const setup = await setUp();
    await connect(setup);
    const { saved } = oldRecordingInDrive("oldRecordingFile90", 90);
    oldRecordingInDrive("oldRecordingFile400", 400);
    const both = {
      organizationId: setup.team,
      driveFileIds: ["oldRecordingFile90", "oldRecordingFile400", "oldRecordingFile90"],
    };
    expect(await setup.owner.as.action(api.integrations.googleMeet.bringIn, both)).toEqual({
      started: 2,
      already: 0,
      duplicate: 0,
      missing: 0,
    });
    expect(await setup.owner.as.action(api.integrations.googleMeet.bringIn, both)).toMatchObject({
      started: 0,
      already: 2,
    });
    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads).toHaveLength(2);
    expect(uploads.find((one) => one.size === 3_000_090)?.fileName).toBe(
      `Client Call 90 ${new Date(saved - 30 * 60_000).toISOString().slice(0, 10)}.mp4`,
    );
    const jobs = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
    expect(jobs.map((job) => job.input.file_url).sort()).toEqual([
      `${G}/drive/v3/files/oldRecordingFile400?alt=media`,
      `${G}/drive/v3/files/oldRecordingFile90?alt=media`,
    ]);
    const again = await setup.owner.as.action(api.integrations.googleMeet.pastRecordings, {
      organizationId: setup.team,
    });
    expect(again.recordings.map((one) => one.standing)).toEqual(["brought", "brought"]);

    // Ones Drive does not have, or that are not Drive ids at all, are counted, not asked for.
    expect(
      await setup.owner.as.action(api.integrations.googleMeet.bringIn, {
        organizationId: setup.team,
        driveFileIds: ["madeUpFileId123", "../../about"],
      }),
    ).toMatchObject({ started: 0, missing: 2 });
    await expect(
      setup.owner.as.action(api.integrations.googleMeet.bringIn, {
        organizationId: setup.team,
        driveFileIds: Array.from({ length: 501 }, (_, at) => `someFileId${at}`),
      }),
    ).rejects.toThrow(/at most 500/);
  });

  test("someone who has not connected Google Meet is asked to", async () => {
    const setup = await setUp();
    await expect(
      setup.member.as.action(api.integrations.googleMeet.pastRecordings, {
        organizationId: setup.team,
      }),
    ).rejects.toThrow(/Connect your Google account/);
  });
});

describe("nothing comes in twice", () => {
  /** A file someone on the team uploaded by hand, the same one Meet saved. */
  async function uploadedByHand(
    setup: Awaited<ReturnType<typeof setUp>>,
    size: number,
    purpose?: "brand",
  ) {
    return await setup.t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: setup.team,
        key: "uploads/by-hand/client-call.mp4",
        fileName: "Client Call.mp4",
        contentType: "video/mp4",
        size,
        status: "ready",
        createdBy: setup.member.id,
        ...(purpose ? { purpose } : {}),
      }),
    );
  }

  test("a recording already uploaded by hand shows as in Uploads, and bringing it in does nothing", async () => {
    const setup = await setUp();
    await connect(setup);
    const { size } = oldRecordingInDrive("oldRecordingFile50", 50);
    oldRecordingInDrive("oldRecordingFile51", 51);
    const byHand = await uploadedByHand(setup, size);

    const past = await setup.owner.as.action(api.integrations.googleMeet.pastRecordings, {
      organizationId: setup.team,
    });
    expect(past.recordings.map((one) => one.standing)).toEqual(["duplicate", "new"]);
    expect(
      await setup.owner.as.action(api.integrations.googleMeet.bringIn, {
        organizationId: setup.team,
        driveFileIds: ["oldRecordingFile50"],
      }),
    ).toMatchObject({ started: 0, duplicate: 1 });
    expect(await setup.t.run((ctx) => ctx.db.query("jobs").collect())).toEqual([]);
    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads.map((one) => one._id)).toEqual([byHand]);
    const view = await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.imports).toMatchObject([{ topic: "Client Call 50", status: "duplicate" }]);
  });

  test("the automatic check skips a recording whose file is in Uploads already, and asks once", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    meetingEnded();
    await uploadedByHand(setup, 2_000_000);
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    const imports = await setup.t.run((ctx) => ctx.db.query("googleMeetImports").collect());
    expect(imports).toMatchObject([{ status: "duplicate" }]);
    expect(await setup.t.run((ctx) => ctx.db.query("jobs").collect())).toEqual([]);
  });

  test("a brand file of the same size does not count, and once the copy is gone it can come in", async () => {
    const setup = await setUp();
    await connect(setup);
    const { size } = oldRecordingInDrive("oldRecordingFile60", 60);
    await uploadedByHand(setup, size, "brand");
    const byHand = await uploadedByHand(setup, size);
    const args = { organizationId: setup.team, driveFileIds: ["oldRecordingFile60"] };
    expect(await setup.owner.as.action(api.integrations.googleMeet.bringIn, args)).toMatchObject({
      duplicate: 1,
    });
    await setup.t.run((ctx) => ctx.db.delete(byHand));
    // Only the brand file is left: the recording is not in Uploads any more.
    expect(await setup.owner.as.action(api.integrations.googleMeet.bringIn, args)).toMatchObject({
      started: 1,
    });
    const imports = await setup.t.run((ctx) => ctx.db.query("googleMeetImports").collect());
    expect(imports).toMatchObject([{ status: "importing" }]);
  });
});
