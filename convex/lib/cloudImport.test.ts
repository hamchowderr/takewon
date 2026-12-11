import { describe, expect, test } from "vitest";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";
import { startCloudImport } from "./cloudImport";

// Bringing one file in from a cloud drive, the part Dropbox, OneDrive and Google Drive
// share.

async function setUp({ withToolkit = true } = {}) {
  const t = backend();
  const team = await addTeam(t, "Studio");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  if (withToolkit) await connectToolkit(t, team, owner.id);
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
  const bring = (itemId: string, contentHash = "hash-1") =>
    t.run((ctx) =>
      startCloudImport(ctx, {
        table: "oneDriveImports",
        before: undefined,
        fields: {
          organizationId: team,
          connectionId,
          itemId,
          path: `/Videos/${itemId}.mp4`,
          name: `${itemId}.mp4`,
          contentHash,
          size: 10,
          modifiedAt: 0,
        },
        contentType: "video/mp4",
        fileUrl: `https://files.example/${itemId}`,
        createdBy: owner.id,
      }),
    );
  const imports = () => t.run((ctx) => ctx.db.query("oneDriveImports").collect());
  return { t, bring, imports };
}

describe("bringing a file in from a cloud drive", () => {
  test("starts an upload in the drive's folder, and the same contents again are a duplicate", async () => {
    const { t, bring, imports } = await setUp();
    expect(await bring("talk")).toBe("started");
    const [upload] = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(upload).toMatchObject({
      key: expect.stringMatching(/^Uploads\/OneDrive\/talk/),
      source: "onedrive",
      status: "uploading",
    });
    const [first] = await imports();
    expect(first).toMatchObject({ status: "importing", uploadId: upload._id });
    const job = await t.run((ctx) => ctx.db.get(first.jobId!));
    expect(job?.oneDriveImportId).toBe(first._id);

    expect(await bring("copy")).toBe("duplicate");
    const copy = (await imports()).find((one) => one.itemId === "copy");
    expect(copy).toMatchObject({ status: "duplicate", uploadId: upload._id });
  });

  test("without a toolkit, the file says where it needs to go", async () => {
    const { bring, imports } = await setUp({ withToolkit: false });
    expect(await bring("talk")).toBe("no_toolkit");
    expect((await imports())[0]).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/Connect your toolkit/),
    });
  });
});
