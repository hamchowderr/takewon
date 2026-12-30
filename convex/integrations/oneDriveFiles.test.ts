import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { addLinked, expireLinked } from "../lib/linkAccount.testkit";
import { folderPathOf, pickOneDriveFile } from "../lib/oneDrive";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// OneDrive footage, brought in: a member's whole OneDrive is read to list the folders with
// videos, sounds or pictures; the ones ticked are watched, and what is in them comes into
// the Library through the team's toolkit, which is handed a fresh download link.

const LOGIN = "https://login.test/common";
const GRAPH = "https://graph.test/v1.0";

const ROOT = { id: "root", name: "root", folder: {}, root: {} };
const RAW = { id: "f-raw", name: "Raw footage", folder: {}, parentReference: { id: "root" } };
const DAY1 = { id: "f-day1", name: "Day 1", folder: {}, parentReference: { id: "f-raw" } };
const DOCS = { id: "f-docs", name: "Docs", folder: {}, parentReference: { id: "root" } };

function file(id: string, name: string, folder: { id: string }, hash = `hash-${id}`) {
  return {
    id,
    name,
    size: 5_000_000,
    lastModifiedDateTime: "2026-12-01T10:00:00Z",
    file: { mimeType: "video/mp4", hashes: { quickXorHash: hash } },
    parentReference: { id: folder.id },
  };
}

/** What the OneDrive holds: folders and files, as Graph's change list gives them. */
let items: Record<string, unknown>[] = [];
let refuseRefresh = false;
let gone = new Set<string>();
let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];

const PATHS: Record<string, string> = {
  root: "/drive/root:",
  "f-raw": "/drive/root:",
  "f-day1": "/drive/root:/Raw%20footage",
  "f-docs": "/drive/root:",
};

/** The OneDrive over `items`: the delta list in two pages, a folder's children, one item. */
function driveAnswer(url: string): Response | null {
  if (url.startsWith(`${GRAPH}/me/drive/root/delta`)) {
    // Two pages, the way Graph splits a long list.
    const half = Math.ceil(items.length / 2);
    return url.includes("page=2")
      ? Response.json({ value: items.slice(half), "@odata.deltaLink": `${GRAPH}/delta?token=1` })
      : Response.json({
          value: items.slice(0, half),
          "@odata.nextLink": `${GRAPH}/me/drive/root/delta?page=2`,
        });
  }
  const children = url.match(/\/me\/drive\/items\/([^/?]+)\/children/);
  if (children) {
    const id = decodeURIComponent(children[1]);
    return Response.json({
      value: items
        .filter((one) => (one.parentReference as { id?: string })?.id === id)
        .map((one) => ({
          ...one,
          parentReference: { id, path: id === "f-raw" ? "/drive/root:/Raw%20footage" : "" },
        })),
    });
  }
  const item = url.match(/\/me\/drive\/items\/([^/?]+)/);
  if (!item) return null;
  const id = decodeURIComponent(item[1]);
  const found = items.find((one) => one.id === id);
  if (!found || gone.has(id)) {
    return Response.json({ error: { code: "itemNotFound" } }, { status: 404 });
  }
  return Response.json({
    ...found,
    parentReference: { ...(found.parentReference as object), path: PATHS[id] ?? "" },
    ...(found.file ? { "@microsoft.graph.downloadUrl": `https://onedrive.test/dl/${id}` } : {}),
  });
}

beforeEach(() => {
  process.env.MICROSOFT_CLIENT_ID = "ms-client-id";
  process.env.MICROSOFT_CLIENT_SECRET = "ms-client-secret";
  process.env.MICROSOFT_LOGIN_URL = LOGIN;
  process.env.MICROSOFT_GRAPH_URL = GRAPH;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  items = [
    ROOT,
    RAW,
    DAY1,
    DOCS,
    file("v1", "Interview.mp4", RAW),
    file("v2", "Broll.mov", RAW),
    file("v3", "Walk.mp4", DAY1),
    { ...file("d1", "Notes.docx", DOCS), file: { mimeType: "application/msword" } },
  ];
  refuseRefresh = false;
  gone = new Set();
  toolkitCalls = [];
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const bearer = String(new Headers(init?.headers).get("authorization")).replace("Bearer ", "");
    if (url === `${LOGIN}/oauth2/v2.0/token`) {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("grant_type") === "refresh_token" && refuseRefresh) {
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      return Response.json({ access_token: "access-2", refresh_token: "r2", expires_in: 3600 });
    }
    if (url.startsWith(GRAPH) && !bearer.startsWith("access-")) {
      return new Response("no", { status: 401 });
    }
    if (url.startsWith("https://toolkit.example/")) {
      toolkitCalls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
    }
    return driveAnswer(url) ?? new Response("unknown", { status: 404 });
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

async function setUp({ toolkit = true } = {}) {
  // Scheduled work (sending jobs) waits until a test runs it, so each test says when.
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  if (toolkit) await connectToolkit(t, team, owner.id);
  // Connected, with an access token that has run out, so each test renews it first.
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
  return { t, team, owner, member, connectionId };
}

const args = (team: string) => ({ organizationId: team });

describe("reading OneDrive's lists", () => {
  test("a file's folder path comes from Graph's escaped parent path", () => {
    expect(folderPathOf("/drive/root:")).toBe("/");
    expect(folderPathOf("/drive/root:/Raw%20footage/Day%201")).toBe("/Raw footage/Day 1");
    expect(folderPathOf(undefined)).toBe("/");
  });

  test("only whole videos, sounds and pictures are picked, never documents or folders", () => {
    expect(pickOneDriveFile(file("v1", "Interview.mp4", RAW))).toMatchObject({
      itemId: "v1",
      folderId: "f-raw",
      contentHash: "hash-v1",
      kind: "video",
    });
    expect(pickOneDriveFile(file("d", "Notes.docx", DOCS))).toBeNull();
    expect(pickOneDriveFile(RAW)).toBeNull();
    expect(pickOneDriveFile({ ...file("v", "a.mp4", RAW), size: 0 })).toBeNull();
    expect(pickOneDriveFile({ ...file("v", "a.mp4", RAW), deleted: {} })).toBeNull();
  });
});

describe("bringing OneDrive folders in", () => {
  test("the scan lists folders with media, with their paths and counts", async () => {
    const { team, owner } = await setUp();
    const { folders, partial } = await owner.as.action(
      api.integrations.oneDriveFiles.scan,
      args(team),
    );
    expect(partial).toBe(false);
    expect(folders).toEqual([
      {
        folderId: "f-raw",
        path: "/Raw footage",
        name: "Raw footage",
        files: 2,
        fresh: 2,
        watched: false,
      },
      {
        folderId: "f-day1",
        path: "/Raw footage/Day 1",
        name: "Day 1",
        files: 1,
        fresh: 1,
        watched: false,
      },
    ]);
  });

  test("ticking a folder watches it and brings in what is right in it", async () => {
    const { t, team, owner } = await setUp();
    const outcome = await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      ...args(team),
      folderIds: ["f-raw"],
    });
    expect(outcome).toEqual({ watching: 1, started: 2, more: false });
    const view = await owner.as.query(api.integrations.oneDrive.forTeam, args(team));
    expect(view?.me?.folders).toMatchObject([{ folderId: "f-raw", path: "/Raw footage" }]);
    expect(view?.imports.map((one) => one.path).sort()).toEqual([
      "/Raw footage/Broll.mov",
      "/Raw footage/Interview.mp4",
    ]);
    const uploads = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads.map((one) => [one.key, one.source]).sort()).toEqual([
      ["Uploads/OneDrive/Broll.mov", "onedrive"],
      ["Uploads/OneDrive/Interview.mp4", "onedrive"],
    ]);
    // Pressing again brings nothing twice, and the scan says they are in.
    expect(
      await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
        ...args(team),
        folderIds: ["f-raw"],
      }),
    ).toEqual({ watching: 1, started: 0, more: false });
    const { folders } = await owner.as.action(api.integrations.oneDriveFiles.scan, args(team));
    expect(folders[0]).toMatchObject({ folderId: "f-raw", fresh: 0, watched: true });
  });

  test("bringing a file in leaves the shared line alone; the job is put in line right after", async () => {
    // The line is shared by every team, so an import that wrote to it clashed with jobs
    // starting or finishing at the same moment, and the file was lost.
    const { t, owner, team } = await setUp();
    await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      ...args(team),
      folderIds: ["f-day1"],
    });
    const jobs = () => t.run((ctx) => ctx.db.query("jobs").collect());
    expect((await jobs()).map((one) => one.queueItemId)).toEqual([undefined]);
    expect(toolkitCalls).toHaveLength(0);
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000), 10_000);
    expect(toolkitCalls.map((one) => one.body.file_url)).toEqual(["https://onedrive.test/dl/v3"]);
  });

  test("the same contents in another folder come in once", async () => {
    const { team, owner } = await setUp();
    items.push(file("v4", "Copy of Walk.mp4", RAW, "hash-v3"));
    await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      ...args(team),
      folderIds: ["f-day1"],
    });
    const outcome = await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      ...args(team),
      folderIds: ["f-raw"],
    });
    expect(outcome.started).toBe(2);
    const view = await owner.as.query(api.integrations.oneDrive.forTeam, args(team));
    expect(view?.imports.find((one) => one.name === "Copy of Walk.mp4")?.status).toBe("duplicate");
  });

  test("a folder that is gone, or no toolkit, says so", async () => {
    const { team, owner } = await setUp({ toolkit: false });
    await expect(
      owner.as.action(api.integrations.oneDriveFiles.pullIn, {
        ...args(team),
        folderIds: ["nope"],
      }),
    ).rejects.toThrow(/not in your OneDrive any more/);
    await expect(
      owner.as.action(api.integrations.oneDriveFiles.pullIn, {
        ...args(team),
        folderIds: ["f-raw"],
      }),
    ).rejects.toThrow(/Connect your toolkit first/);
  });

  test("a sign-in Microsoft refuses asks the member to connect again", async () => {
    const { t, team, owner } = await setUp();
    refuseRefresh = true;
    await expireLinked(t, "microsoft");
    await expect(owner.as.action(api.integrations.oneDriveFiles.scan, args(team))).rejects.toThrow(
      /Connect it again/,
    );
    const view = await owner.as.query(api.integrations.oneDrive.forTeam, args(team));
    expect(view?.me?.needsReconnect).toBe(true);
  });

  test("only the folder's owner can stop watching it; disconnecting forgets folders", async () => {
    const { t, team, owner, member } = await setUp();
    await owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      ...args(team),
      folderIds: ["f-day1"],
    });
    const [folder] = await t.run((ctx) => ctx.db.query("oneDriveFolders").collect());
    await expect(
      member.as.mutation(api.integrations.oneDriveFiles.removeFolder, { folderId: folder._id }),
    ).rejects.toThrow(/someone else's/);
    await owner.as.mutation(api.integrations.oneDrive.disconnect, args(team));
    expect(await t.run((ctx) => ctx.db.query("oneDriveFolders").collect())).toEqual([]);
  });
});

describe("a OneDrive file's job", () => {
  async function started() {
    const setup = await setUp();
    await setup.owner.as.action(api.integrations.oneDriveFiles.pullIn, {
      ...args(setup.team),
      folderIds: ["f-day1"],
    });
    const [job] = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
    toolkitCalls = [];
    return { ...setup, job };
  }

  test("the toolkit is sent a fresh download link as the job goes, never a sign-in", async () => {
    const { t, job } = await started();
    expect(job.oneDriveImportId).toBeDefined();
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toHaveLength(1);
    expect(toolkitCalls[0].body.file_url).toBe("https://onedrive.test/dl/v3");
    expect(JSON.stringify(toolkitCalls[0].body)).not.toContain("access-");
  });

  test("a file deleted from OneDrive fails for good, saying so", async () => {
    const { t, team, owner, job } = await started();
    gone.add("v3");
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toEqual([]);
    const view = await owner.as.query(api.integrations.oneDrive.forTeam, args(team));
    expect(view?.imports).toMatchObject([
      { status: "failed", error: "The file is no longer in OneDrive." },
    ]);
  });

  test("once the file is in, it is a ready upload in the Library, from OneDrive", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { file_url: "https://r2.example/x.mp4" },
    });
    const [upload] = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(upload.status).toBe("ready");
    const [item] = await t.run((ctx) => ctx.db.query("libraryItems").collect());
    expect(item.uploadId).toBe(upload._id);
    expect(item.importedFrom).toBe("onedrive");
    const view = await owner.as.query(api.integrations.oneDrive.forTeam, args(team));
    expect(view?.imports).toMatchObject([{ name: "Walk.mp4", status: "done" }]);
    expect(await owner.as.query(api.automations.jobs.outputs, args(team))).toEqual([]);
  });

  test("a failed copy says why and takes the upload away", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "403 Forbidden",
    });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
    const view = await owner.as.query(api.integrations.oneDrive.forTeam, args(team));
    expect(view?.imports).toMatchObject([{ status: "failed", error: "403 Forbidden" }]);
  });
});
