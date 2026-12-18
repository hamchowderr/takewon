import { describe, expect, test } from "vitest";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";
import { startCloudImport } from "./cloudImport";
import { onImportJobFinished, sameFileIn } from "./importJobs";

// What happens when the toolkit finishes bringing a recording or a drive file in, the
// part Zoom, Meet, Teams, Dropbox, OneDrive and Google Drive share.

async function started() {
  const t = backend();
  const team = await addTeam(t, "Studio");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  await connectToolkit(t, team, owner.id);
  const connectionId = await t.run((ctx) =>
    ctx.db.insert("oneDriveConnections", {
      organizationId: team,
      userId: owner.id,
      msUserId: "ms-1",
      email: "jordan@example.test",
      name: "Jordan Lee",
      accessTokenCipher: "a",
      refreshTokenCipher: "r",
      expiresAt: 0,
      connectedAt: 0,
      autoImport: true,
    }),
  );
  await t.run((ctx) =>
    startCloudImport(ctx, {
      table: "oneDriveImports",
      before: undefined,
      fields: {
        organizationId: team,
        connectionId,
        itemId: "talk",
        path: "/Videos/talk.mp4",
        name: "talk.mp4",
        contentHash: "hash-1",
        size: 4_000_000,
        modifiedAt: 0,
      },
      contentType: "video/mp4",
      fileUrl: "https://files.example/talk",
      createdBy: owner.id,
    }),
  );
  const [row] = await t.run((ctx) => ctx.db.query("oneDriveImports").collect());
  const finish = (ok: boolean, error: string | null = null) =>
    t.run(async (ctx) => {
      const job = (await ctx.db.get(row.jobId!))!;
      await onImportJobFinished(ctx, job, ok, error);
    });
  const state = () =>
    t.run(async (ctx) => ({
      row: await ctx.db.get(row._id),
      upload: row.uploadId ? await ctx.db.get(row.uploadId) : null,
    }));
  return { t, team, finish, state };
}

describe("a drive file's toolkit job finishing", () => {
  test("a finished copy becomes a ready upload", async () => {
    const { finish, state } = await started();
    await finish(true);
    const { row, upload } = await state();
    expect(row?.status).toBe("done");
    expect(upload?.status).toBe("ready");
  });

  test("a failed copy says why and takes the half-made upload away", async () => {
    const { finish, state } = await started();
    await finish(false);
    const { row, upload } = await state();
    expect(row).toMatchObject({ status: "failed", error: "The file could not be brought in." });
    expect(upload).toBeNull();
  });

  test("a job that brings nothing in is left alone", async () => {
    const { t, state } = await started();
    await t.run(async (ctx) => {
      const [job] = await ctx.db.query("jobs").collect();
      await onImportJobFinished(ctx, { ...job, oneDriveImportId: undefined }, false, "boom");
    });
    expect((await state()).row?.status).toBe("importing");
  });
});

describe("the same file already in Uploads", () => {
  test("is found by its size, never a brand file or an empty one", async () => {
    const { t, team } = await started();
    const found = await t.run((ctx) => sameFileIn(ctx, team, 4_000_000));
    expect(found?.fileName).toBe("talk.mp4");
    expect(await t.run((ctx) => sameFileIn(ctx, team, 0))).toBeNull();
    expect(await t.run((ctx) => sameFileIn(ctx, team, 123))).toBeNull();
  });
});
