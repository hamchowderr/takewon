import { describe, expect, test } from "vitest";
import { addPerson, addTeam, backend } from "../test.setup";
import { runToSend, sendSwitch, setSendSwitch } from "./driveSend";

// The "Send to <drive>" switch and picking up a finished run's files, shared by Dropbox,
// OneDrive and Google Drive.

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const automationId = await t.run((ctx) =>
    ctx.db.insert("automations", {
      organizationId: team,
      name: "Weekly shorts",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: owner.id,
      updatedAt: Date.now(),
    }),
  );
  const runId = await t.run((ctx) =>
    ctx.db.insert("runs", {
      organizationId: team,
      automationId,
      automationName: "Weekly shorts",
      status: "done",
      triggerKind: "manual",
      trigger: {},
      nodes: [],
      edges: [],
      error: null,
      startedBy: null,
      finishedAt: Date.now(),
    }),
  );
  const connectionId = await t.run((ctx) =>
    ctx.db.insert("oneDriveConnections", {
      organizationId: team,
      userId: owner.id,
      msUserId: "ms-1",
      email: "jordan@salthouse.test",
      name: "Jordan Lee",
      accessTokenCipher: "x",
      refreshTokenCipher: "x",
      expiresAt: 0,
      connectedAt: 0,
      autoImport: true,
    }),
  );
  return { t, team, owner, automationId, runId, connectionId };
}

const folderOf = (picked: string | undefined) => picked ?? "/takewon/Weekly shorts";

describe("the Send to drive switch", () => {
  test("hidden for a drive nobody connected; shows the caller's own account", async () => {
    const { owner, automationId } = await setUp();
    expect(
      await owner.as.run((ctx) => sendSwitch(ctx, "dropbox", automationId, folderOf)),
    ).toBeNull();
    expect(
      await owner.as.run((ctx) => sendSwitch(ctx, "oneDrive", automationId, folderOf)),
    ).toEqual({
      on: false,
      canSwitch: true,
      account: "Jordan Lee",
      mine: true,
      folder: "/takewon/Weekly shorts",
    });
  });

  test("switching on keeps a picked folder, trimmed; a folder must start with /", async () => {
    const { t, owner, automationId, connectionId } = await setUp();
    await expect(
      owner.as.run((ctx) =>
        setSendSwitch(ctx, "oneDrive", { automationId, on: true, folder: "Clients" }),
      ),
    ).rejects.toThrow("A OneDrive folder starts with /.");
    await expect(
      owner.as.run((ctx) => setSendSwitch(ctx, "dropbox", { automationId, on: true })),
    ).rejects.toThrow("Connect your Dropbox in Settings first.");
    await owner.as.run((ctx) =>
      setSendSwitch(ctx, "oneDrive", { automationId, on: true, folder: " /Clients/Acme/ " }),
    );
    const on = await t.run((ctx) => ctx.db.get(automationId));
    expect(on?.oneDriveSend).toEqual({ connectionId, by: owner.id, folder: "/Clients/Acme" });
    expect(
      await owner.as.run((ctx) => sendSwitch(ctx, "oneDrive", automationId, folderOf)),
    ).toMatchObject({ on: true, folder: "/Clients/Acme" });
    await owner.as.run((ctx) => setSendSwitch(ctx, "oneDrive", { automationId, on: false }));
    expect((await t.run((ctx) => ctx.db.get(automationId)))?.oneDriveSend).toBeUndefined();
  });

  test("a finished run's files are picked up once, and only with the switch on", async () => {
    const { t, team, owner, automationId, runId, connectionId } = await setUp();
    const args = { runId, keys: ["a.mp4"] };
    expect(await t.run((ctx) => runToSend(ctx, "oneDrive", args))).toBeNull();
    await t.run((ctx) =>
      ctx.db.patch(automationId, { oneDriveSend: { connectionId, by: owner.id } }),
    );
    expect(await t.run((ctx) => runToSend(ctx, "oneDrive", { runId, keys: [] }))).toBeNull();
    const found = await t.run((ctx) => runToSend(ctx, "oneDrive", args));
    expect(found?.target._id).toBe(connectionId);
    expect(found?.automation._id).toBe(automationId);
    await t.run((ctx) =>
      ctx.db.insert("oneDriveSends", {
        organizationId: team,
        connectionId,
        runId,
        automationName: "Weekly shorts",
        key: "a.mp4",
        name: "a.mp4",
        size: 0,
        folder: "/takewon/Weekly shorts",
        status: "sending",
        offset: 0,
        createdAt: 0,
      }),
    );
    expect(await t.run((ctx) => runToSend(ctx, "oneDrive", args))).toBeNull();
  });
});
