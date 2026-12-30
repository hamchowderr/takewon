import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { addLinked } from "../lib/linkAccount.testkit";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// New files in watched OneDrive folders come in by themselves: Microsoft watches the whole
// OneDrive and says when it changed, the dashboard asks what changed since it last looked,
// and new media in a watched folder comes into the Library. A sweep every 15 minutes renews
// the watch and looks again in case a notice was lost.

const LOGIN = "https://login.test/common";
const GRAPH = "https://graph.test/v1.0";

const RAW = { id: "f-raw", name: "Raw footage", folder: {}, parentReference: { id: "root" } };
const OTHER = { id: "f-other", name: "Other", folder: {}, parentReference: { id: "root" } };

function file(id: string, name: string, folderId: string, mimeType = "video/mp4") {
  return {
    id,
    name,
    size: 5_000_000,
    lastModifiedDateTime: "2026-12-01T10:00:00Z",
    file: { mimeType, hashes: { quickXorHash: `hash-${id}` } },
    parentReference: { id: folderId },
  };
}

/** Files in the OneDrive, and the ones added after each place in the changes. */
let items: Record<string, unknown>[] = [];
let changes: Record<string, unknown>[][] = [];
let deltaGone = false;
let renewRefused = false;
const subscriptions: { method: string; url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  process.env.MICROSOFT_CLIENT_ID = "ms-client-id";
  process.env.MICROSOFT_CLIENT_SECRET = "ms-client-secret";
  process.env.MICROSOFT_LOGIN_URL = LOGIN;
  process.env.MICROSOFT_GRAPH_URL = GRAPH;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  items = [RAW, OTHER, file("v1", "Interview.mp4", "f-raw")];
  changes = [];
  deltaGone = false;
  renewRefused = false;
  subscriptions.length = 0;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url === `${LOGIN}/oauth2/v2.0/token`) {
      return Response.json({ access_token: "access-2", refresh_token: "r2", expires_in: 3600 });
    }
    if (url.startsWith(`${GRAPH}/subscriptions`)) {
      subscriptions.push({ method, url, body: JSON.parse(String(init?.body ?? "{}")) });
      if (method === "PATCH" && renewRefused) return new Response("gone", { status: 404 });
      if (method === "POST") {
        return Response.json(
          { id: `sub-${subscriptions.length}`, expirationDateTime: "2026-12-30T00:00:00Z" },
          { status: 201 },
        );
      }
      return Response.json({});
    }
    if (url.startsWith(`${GRAPH}/me/drive/root/delta`)) {
      if (url.includes("token=latest")) {
        return Response.json({
          value: [],
          "@odata.deltaLink": `${GRAPH}/delta?token=${changes.length}`,
        });
      }
    }
    const delta = url.match(/\/delta\?token=(\d+)/);
    if (delta) {
      if (deltaGone) return Response.json({ error: { code: "resyncRequired" } }, { status: 410 });
      const from = Number(delta[1]);
      return Response.json({
        value: changes.slice(from).flat(),
        "@odata.deltaLink": `${GRAPH}/delta?token=${changes.length}`,
      });
    }
    const children = url.match(/\/me\/drive\/items\/([^/?]+)\/children/);
    if (children) {
      return Response.json({
        value: items.filter((one) => (one.parentReference as { id?: string })?.id === children[1]),
      });
    }
    const item = url.match(/\/me\/drive\/items\/([^/?]+)/);
    if (item) {
      const found = items.find((one) => one.id === item[1]);
      if (!found) return Response.json({ error: { code: "itemNotFound" } }, { status: 404 });
      return Response.json({ ...found, parentReference: { id: "root", path: "/drive/root:" } });
    }
    if (url.startsWith("https://toolkit.example/")) {
      return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
    }
    return new Response("unknown", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "MICROSOFT_CLIENT_ID",
    "MICROSOFT_CLIENT_SECRET",
    "MICROSOFT_LOGIN_URL",
    "MICROSOFT_GRAPH_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

/** Someone adds files to the OneDrive. */
function add(...files: Record<string, unknown>[]) {
  items.push(...files);
  changes.push(files);
}

async function setUp({ toolkit = true } = {}) {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  if (toolkit) await connectToolkit(t, team, owner.id);
  const authAccountId = await addLinked(t, {
    userId: owner.id,
    providerId: "microsoft",
    accountId: "ms-user-jordan",
    accessToken: "access-1",
    refreshToken: "refresh-1",
    scope: "offline_access,User.Read,Files.ReadWrite",
  });
  const connectionId = await t.run((ctx) =>
    ctx.db.insert("oneDriveConnections", {
      organizationId: team,
      userId: owner.id,
      msUserId: "ms-user-jordan",
      email: "jordan@salthouse.test",
      name: "Jordan Lee",
      authAccountId,
      connectedAt: Date.now(),
      autoImport: true,
    }),
  );
  await t.run((ctx) =>
    ctx.db.insert("oneDriveFolders", {
      organizationId: team,
      connectionId,
      folderId: "f-raw",
      path: "/Raw footage",
      addedAt: Date.now(),
    }),
  );
  const brought = async () =>
    (await t.run((ctx) => ctx.db.query("oneDriveImports").collect())).map((one) => one.path).sort();
  const scheduled = async (name: string) =>
    (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
      (one) => one.name === name && one.state.kind === "pending",
    ).length;
  const connection = async () => (await t.run((ctx) => ctx.db.get(connectionId)))!;
  return { t, team, owner, connectionId, brought, scheduled, connection };
}

const look = (t: ReturnType<typeof backend>, connectionId: Id<"oneDriveConnections">) =>
  t.action(internal.integrations.oneDriveWatch.check, { connectionId });

describe("watching a OneDrive for new files", () => {
  test("bringing folders in starts a watch on the whole OneDrive", async () => {
    const { team, owner, scheduled } = await setUp();
    await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      organizationId: team,
      folderIds: ["f-raw"],
    });
    expect(await scheduled("integrations/oneDriveWatch:watch")).toBe(1);
  });

  test("the watch points Microsoft at the notices address with a secret", async () => {
    const { t, connectionId, connection, brought } = await setUp();
    await t.action(internal.integrations.oneDriveWatch.watch, { connectionId });
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0].body).toMatchObject({
      changeType: "updated",
      notificationUrl: "https://site.test/onedrive/events",
      resource: "/me/drive/root",
    });
    const row = await connection();
    expect(row.subscriptionId).toBe("sub-1");
    expect(row.clientState).toBe(subscriptions[0].body.clientState);
    // The first look marks where changes start and reads the watched folder.
    expect(row.deltaLink).toBe(`${GRAPH}/delta?token=0`);
    expect(await brought()).toEqual(["/Raw footage/Interview.mp4"]);
  });

  test("a new video in a watched folder comes in; elsewhere and documents do not", async () => {
    const { t, connectionId, brought } = await setUp();
    await look(t, connectionId);
    add(
      file("v2", "Walk.mp4", "f-raw"),
      file("v3", "Elsewhere.mp4", "f-other"),
      file("d1", "Notes.docx", "f-raw", "application/msword"),
    );
    await look(t, connectionId);
    expect(await brought()).toEqual(["/Raw footage/Interview.mp4", "/Raw footage/Walk.mp4"]);
    // Looking again brings nothing twice.
    await look(t, connectionId);
    expect(await brought()).toHaveLength(2);
  });

  test("Microsoft's address check is answered, and only notices with the secret count", async () => {
    const { t, connectionId, connection, scheduled } = await setUp();
    await t.action(internal.integrations.oneDriveWatch.watch, { connectionId });
    const check = await t.fetch("/onedrive/events?validationToken=abc%20123", { method: "POST" });
    expect(check.status).toBe(200);
    expect(check.headers.get("content-type")).toBe("text/plain");
    expect(await check.text()).toBe("abc 123");

    const { subscriptionId, clientState } = await connection();
    const wrong = await t.fetch("/onedrive/events", {
      method: "POST",
      body: JSON.stringify({ value: [{ subscriptionId, clientState: "not-it" }] }),
    });
    expect(wrong.status).toBe(202);
    expect(await scheduled("integrations/oneDriveWatch:check")).toBe(0);
    await t.fetch("/onedrive/events", {
      method: "POST",
      body: JSON.stringify({ value: [{ subscriptionId, clientState }] }),
    });
    expect(await scheduled("integrations/oneDriveWatch:check")).toBe(1);
    expect((await t.fetch("/onedrive/events", { method: "POST", body: "{" })).status).toBe(400);
  });

  test("the sweep renews a watch running out, and makes a new one if Microsoft refuses", async () => {
    const { t, connectionId, connection, scheduled } = await setUp();
    await t.action(internal.integrations.oneDriveWatch.watch, { connectionId });
    // Plenty of time left: the sweep only looks.
    await t.run((ctx) =>
      ctx.db.patch(connectionId, { subscriptionExpiresAt: Date.now() + 20 * 86_400_000 }),
    );
    await t.action(internal.integrations.oneDriveWatch.sweep, {});
    expect(await scheduled("integrations/oneDriveWatch:check")).toBe(1);
    expect(await scheduled("integrations/oneDriveWatch:watch")).toBe(0);
    // Running out: renewed.
    await t.run((ctx) =>
      ctx.db.patch(connectionId, { subscriptionExpiresAt: Date.now() + 3_600_000 }),
    );
    await t.action(internal.integrations.oneDriveWatch.sweep, {});
    expect(await scheduled("integrations/oneDriveWatch:watch")).toBe(1);
    await t.action(internal.integrations.oneDriveWatch.watch, { connectionId });
    expect(subscriptions.at(-1)?.method).toBe("PATCH");
    expect((await connection()).subscriptionId).toBe("sub-1");
    // Microsoft no longer knows the watch: a new one is made.
    renewRefused = true;
    await t.action(internal.integrations.oneDriveWatch.watch, { connectionId });
    expect(subscriptions.at(-1)?.method).toBe("POST");
    expect((await connection()).subscriptionId).toBe(`sub-${subscriptions.length}`);
  });

  test("with bringing in switched off nothing comes in; switching it on looks at once", async () => {
    const { t, team, owner, connectionId, brought, scheduled } = await setUp();
    await t.run((ctx) => ctx.db.patch(connectionId, { autoImport: false }));
    expect(await look(t, connectionId)).toBe("off");
    expect(await brought()).toEqual([]);
    await owner.as.mutation(api.integrations.oneDrive.setAutoImport, {
      organizationId: team,
      autoImport: true,
    });
    expect(await scheduled("integrations/oneDriveWatch:check")).toBe(1);
  });

  test("when Microsoft loses the place, it starts again and catches up", async () => {
    const { t, connectionId, connection, brought, scheduled } = await setUp();
    await look(t, connectionId);
    add(file("v2", "Walk.mp4", "f-raw"));
    deltaGone = true;
    await look(t, connectionId);
    expect((await connection()).deltaLink).toBeUndefined();
    expect(await scheduled("integrations/oneDriveWatch:check")).toBe(1);
    deltaGone = false;
    await look(t, connectionId);
    expect(await brought()).toEqual(["/Raw footage/Interview.mp4", "/Raw footage/Walk.mp4"]);
  });

  test("without a toolkit the place is kept, so the files come in later", async () => {
    const { t, team, owner, connectionId, connection, brought } = await setUp({ toolkit: false });
    expect(await look(t, connectionId)).toBe("no_toolkit");
    expect((await connection()).deltaLink).toBeUndefined();
    await connectToolkit(t, team, owner.id);
    expect(await look(t, connectionId)).toBe("started");
    expect(await brought()).toEqual(["/Raw footage/Interview.mp4"]);
  });

  test("disconnecting ends Microsoft's watch", async () => {
    const { t, team, owner, connectionId } = await setUp();
    await t.action(internal.integrations.oneDriveWatch.watch, { connectionId });
    await owner.as.mutation(api.integrations.oneDrive.disconnect, { organizationId: team });
    const [ending] = (
      await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())
    ).filter((one) => one.name === "integrations/microsoftAccount:letGo");
    expect(ending.args[0]).toMatchObject({ subscriptionId: "sub-1" });
    await t.action(internal.integrations.microsoftAccount.letGo, ending.args[0] as never);
    expect(subscriptions.at(-1)).toMatchObject({
      method: "DELETE",
      url: `${GRAPH}/subscriptions/sub-1`,
    });
  });
});
