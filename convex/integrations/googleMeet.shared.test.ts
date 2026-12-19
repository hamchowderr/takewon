import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import { grantedAll, GOOGLE_MEET_SCOPES } from "../lib/googleMeet";
import {
  G,
  granted,
  driveFiles,
  driveLists,
  calendarAsks,
  PICTURE,
  setUp,
  connect,
  HOUR,
  connectionOf,
  connectedEarlier,
  oldRecordingInDrive,
  sharedWithMe,
  codeNamedInDrive,
  setGranted,
} from "./googleMeet.testkit";

describe("recordings shared with you", () => {
  test("are listed with who shared them; your own are not marked", async () => {
    const setup = await setUp();
    await connect(setup);
    oldRecordingInDrive("oldRecordingFile70", 70);
    driveFiles.oldRecordingFile70.owners = [{ displayName: "Jordan Lee", me: true }];
    sharedWithMe("sharedRecordingFile1", 400 * 24 * HOUR);
    const found = await setup.owner.as.action(api.integrations.googleMeet.pastRecordings, {
      organizationId: setup.team,
    });
    expect(found.recordings.map((one) => [one.topic, one.sharedBy])).toEqual([
      ["Client Call 70", null],
      ["Tylan / Andrew", "Andrew Fink"],
    ]);
    // Drive is asked who owns each file.
    expect(driveLists[0].get("fields")).toContain("owners(displayName,emailAddress,me)");
  });

  test("switched on, the check also brings in ones shared since then, and only those", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    await setup.owner.as.mutation(api.integrations.googleMeet.setIncludeShared, {
      organizationId: setup.team,
      includeShared: true,
    });
    const view = await setup.owner.as.query(api.integrations.googleMeet.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.me?.includeShared).toBe(true);
    await setup.t.run((ctx) => ctx.db.patch(row._id, { sharedFrom: Date.now() - HOUR }));
    sharedWithMe("sharedRecordingNew1", 10 * 60 * 1000);
    sharedWithMe("sharedRecordingOld1", 3 * HOUR);
    // The person's own new recording comes through the check for their own, once.
    oldRecordingInDrive("ownRecordingFile1", 0);
    driveFiles.ownRecordingFile1.owners = [{ displayName: "Jordan Lee", me: true }];

    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(2);
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads).toHaveLength(2);
    expect(uploads.map((one) => one.fileName)).toContainEqual(
      expect.stringMatching(/^Tylan Andrew \d{4}-\d{2}-\d{2}\.mp4$/),
    );
    expect(driveLists.at(-1)?.get("q")).toMatch(/and not 'me' in owners and createdTime > '/);

    // Connecting again keeps it on.
    await connect(setup);
    expect((await connectionOf(setup)).sharedFrom).toBeDefined();
  });

  test("switched off (the default), the check does not look for shared ones at all", async () => {
    const setup = await setUp();
    const row = await connectedEarlier(setup);
    sharedWithMe("sharedRecordingNew2", 60 * 1000);
    expect(
      await setup.t.action(internal.integrations.googleMeet.checkOne, { connectionId: row._id }),
    ).toBe(0);
    expect(driveLists.map((one) => one.get("q"))).not.toContainEqual(
      expect.stringContaining("not 'me' in owners"),
    );
    await setup.owner.as.mutation(api.integrations.googleMeet.setIncludeShared, {
      organizationId: setup.team,
      includeShared: true,
    });
    await setup.owner.as.mutation(api.integrations.googleMeet.setIncludeShared, {
      organizationId: setup.team,
      includeShared: false,
    });
    expect((await connectionOf(setup)).sharedFrom).toBeUndefined();
    await expect(
      setup.member.as.mutation(api.integrations.googleMeet.setIncludeShared, {
        organizationId: setup.team,
        includeShared: true,
      }),
    ).rejects.toThrow(/Connect your Google account/);
  });
});

describe("recordings of calls with no title", () => {
  test("keep Meet's meeting code as their name, and no calendar is read", async () => {
    const setup = await setUp();
    // An account that still carries a calendar grant from before changes nothing.
    setGranted(
      `${GOOGLE_MEET_SCOPES.join(" ")} https://www.googleapis.com/auth/calendar.events.owned.readonly`,
    );
    expect(await connect(setup)).toBe("connected");
    expect(grantedAll(granted)).toBe(true);
    expect((await connectionOf(setup)).calendar).toBeUndefined();
    codeNamedInDrive("codeNamedFileA1", "yhf-hxfg-gcu", 20);
    oldRecordingInDrive("oldRecordingFile30", 30);

    const found = await setup.owner.as.action(api.integrations.googleMeet.pastRecordings, {
      organizationId: setup.team,
    });
    expect(found).not.toHaveProperty("names");
    expect(found.recordings.map((one) => one.topic)).toEqual(["yhf-hxfg-gcu", "Client Call 30"]);

    await setup.owner.as.action(api.integrations.googleMeet.bringIn, {
      organizationId: setup.team,
      driveFileIds: ["codeNamedFileA1"],
    });
    const uploads = await setup.t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads.map((one) => one.fileName)).toEqual([
      expect.stringMatching(/^yhf-hxfg-gcu \d{4}-\d{2}-\d{2}\.mp4$/),
    ]);
    expect(calendarAsks).toEqual([]);
  });
});

describe("pictures of recordings", () => {
  test("Drive's picture of each recording comes back to show, or nothing when it has none", async () => {
    const setup = await setUp();
    await connect(setup);
    oldRecordingInDrive("oldRecordingFile50", 50);
    oldRecordingInDrive("oldRecordingFile51", 51);
    driveFiles.oldRecordingFile50.thumbnailLink = `${G}/thumb/oldRecordingFile50`;
    const pictures = await setup.owner.as.action(api.integrations.googleMeet.thumbnails, {
      organizationId: setup.team,
      driveFileIds: ["oldRecordingFile50", "oldRecordingFile51", "../nope"],
    });
    expect(pictures).toEqual([
      {
        driveFileId: "oldRecordingFile50",
        picture: `data:image/png;base64,${btoa(String.fromCharCode(...PICTURE))}`,
      },
      { driveFileId: "oldRecordingFile51", picture: null },
      { driveFileId: "../nope", picture: null },
    ]);
    await expect(
      setup.member.as.action(api.integrations.googleMeet.thumbnails, {
        organizationId: setup.team,
        driveFileIds: ["oldRecordingFile50"],
      }),
    ).rejects.toThrow(/Connect your Google account/);
  });
});

describe("shared recordings in Uploads", () => {
  test("a shared recording brought over says who shared it", async () => {
    const setup = await setUp();
    await connect(setup);
    sharedWithMe("sharedRecordingFile9", 30 * 24 * HOUR, "Pat Rivera");
    await setup.owner.as.action(api.integrations.googleMeet.bringIn, {
      organizationId: setup.team,
      driveFileIds: ["sharedRecordingFile9"],
    });
    const listed = await setup.owner.as.query(api.library.storage.listUploads, {
      organizationId: setup.team,
    });
    expect(listed.map((one) => one.sharedBy)).toEqual(["Pat Rivera"]);
  });
});
