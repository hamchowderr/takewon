import { afterEach, describe, expect, test } from "vitest";

import { api } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

/**
 * The desktop app brings in new files from folders other apps save to (Zoom, OBS, Google
 * Drive...). Each lands in Uploads under that app's name, and a file the team already has
 * (the same recording found again, say in Dropbox's cloud and on this computer) is skipped.
 */
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
let current: ReturnType<typeof backend> | null = null;
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await current?.finishInProgressScheduledFunctions();
  current = null;
  toolkit?.restore();
});

async function studio() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  toolkit = fakeToolkitStorage();
  const t = backend();
  current = t;
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Maya Ortiz", [team], "owner");
  await connectToolkit(t, team, owner.id);
  return { t, team, owner };
}

describe("files from this computer", () => {
  test("land in Uploads under the app they came from", async () => {
    const { t, team, owner } = await studio();
    const { uploadId } = await owner.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName: "2026-11-28 10.00.00 Weekly call.mp4",
      contentType: "video/mp4",
      size: 5000,
      fromComputer: "Zoom",
    });
    const upload = await t.run((ctx) => ctx.db.get(uploadId));
    expect(upload?.key).toBe("Uploads/Zoom/2026-11-28 10.00.00 Weekly call.mp4");

    const obs = await owner.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName: "2026-11-28 21-04-11.mkv",
      contentType: "video/x-matroska",
      size: 7000,
      fromComputer: "OBS",
    });
    expect((await t.run((ctx) => ctx.db.get(obs.uploadId)))?.key).toBe(
      "Uploads/OBS/2026-11-28 21-04-11.mkv",
    );

    const capcut = await owner.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName: "Launch teaser.mp4",
      contentType: "video/mp4",
      size: 9000,
      fromComputer: "CapCut",
    });
    expect((await t.run((ctx) => ctx.db.get(capcut.uploadId)))?.key).toBe(
      "Uploads/CapCut/Launch teaser.mp4",
    );
  });

  test("a file the team already has is not brought in again", async () => {
    const { team, owner } = await studio();
    const first = await owner.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName: "talk.mp4",
      contentType: "video/mp4",
      size: 5000,
    });
    // Still on its way: a second copy may still be sent, so a stopped upload is never lost.
    await owner.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName: "talk.mp4",
      contentType: "video/mp4",
      size: 4000,
      fromComputer: "Dropbox",
    });
    await owner.as.mutation(api.library.storage.finishUpload, { uploadId: first.uploadId });
    await expect(
      owner.as.action(api.library.storage.startUpload, {
        organizationId: team,
        fileName: "talk (copy).mp4",
        contentType: "video/mp4",
        size: 5000,
        fromComputer: "Dropbox",
      }),
    ).rejects.toThrow(/already in Uploads/);
  });

  test("only the apps the desktop app knows can be named", async () => {
    const { team, owner } = await studio();
    await expect(
      owner.as.action(api.library.storage.startUpload, {
        organizationId: team,
        fileName: "talk.mp4",
        contentType: "video/mp4",
        size: 5000,
        // @ts-expect-error not one of the apps
        fromComputer: "../Brand",
      }),
    ).rejects.toThrow();
  });
});
