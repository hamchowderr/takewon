import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { type DriveItem, GOOGLE_DRIVE_SCOPES } from "../lib/googleDrive";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

// Footage kept in Google Drive comes into the Library: a member ticks the Drive folders
// that hold it, what is in them comes in, and files added to them later come in by
// themselves, found through Drive's list of changes.

const G = "https://google.test";
const FOLDER = "application/vnd.google-apps.folder";

let items: Record<string, DriveItem> = {};
/** Drive's list of changes: each entry is a file id, read from the page token onward. */
let changes: string[] = [];
let toolkitCalls: { url: string; body: Record<string, unknown> }[] = [];
let lists: string[] = [];
let refreshes = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  process.env.GOOGLE_MEET_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_MEET_CLIENT_SECRET = "google-client-secret";
  process.env.GOOGLE_MEET_STAND_IN_URL = G;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  items = {};
  changes = [];
  toolkitCalls = [];
  lists = [];
  refreshes = 0;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const bearer = String(new Headers(init?.headers).get("authorization")).replace("Bearer ", "");
    if (url.href === `${G}/token`) {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("grant_type") === "refresh_token") {
        refreshes++;
        return Response.json({ access_token: `access-renewed-${refreshes}`, expires_in: 3599 });
      }
      return Response.json({
        access_token: "access-c1",
        refresh_token: "refresh-1",
        expires_in: 3599,
        scope: GOOGLE_DRIVE_SCOPES.join(" "),
      });
    }
    if (url.href === `${G}/v1/userinfo`) {
      return Response.json({
        sub: "google-jordan",
        email: "jordan@salthouse.test",
        name: "Jordan",
      });
    }
    if (url.href.startsWith("https://toolkit.example/")) {
      toolkitCalls.push({ url: url.href, body: JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
    }
    if (url.origin === G && !bearer.startsWith("access-"))
      return new Response("no", { status: 401 });
    if (url.pathname === "/drive/v3/files") {
      const q = url.searchParams.get("q") ?? "";
      lists.push(q);
      const parent = /'([^']+)' in parents/.exec(q)?.[1];
      const all = Object.values(items).filter((one) => {
        if (one.trashed) return false;
        if (parent && !one.parents?.includes(parent)) return false;
        if (q.includes(`mimeType = '${FOLDER}'`)) return one.mimeType === FOLDER;
        // Drive answers only the kinds the query names.
        const kinds = [...q.matchAll(/mimeType contains '(\w+)\/'/g)].map((m) => m[1]);
        return kinds.includes((one.mimeType ?? "").split("/")[0]);
      });
      return Response.json({ files: all });
    }
    if (url.pathname === "/drive/v3/changes/startPageToken") {
      return Response.json({ startPageToken: String(changes.length) });
    }
    if (url.pathname === "/drive/v3/changes") {
      const from = Number(url.searchParams.get("pageToken"));
      return Response.json({
        changes: changes.slice(from).map((fileId) => ({ fileId, file: items[fileId] })),
        newStartPageToken: String(changes.length),
      });
    }
    const one = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (one)
      return items[one[1]] ? Response.json(items[one[1]]) : new Response("no", { status: 404 });
    return new Response("unknown", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const key of [
    "GOOGLE_MEET_CLIENT_ID",
    "GOOGLE_MEET_CLIENT_SECRET",
    "GOOGLE_MEET_STAND_IN_URL",
    "CONVEX_SITE_URL",
  ]) {
    delete process.env[key];
  }
});

function folder(id: string, name: string) {
  items[id] = { id, name, mimeType: FOLDER, parents: ["root-id"] };
}

function file(id: string, parent: string, { md5 = `md5-${id}`, type = "video/mp4" } = {}) {
  items[id] = {
    id,
    name: `${id}.mp4`,
    mimeType: type,
    size: "4096",
    md5Checksum: md5,
    modifiedTime: "2026-12-01T10:00:00Z",
    parents: [parent],
  };
}

async function setUp({ toolkit = true } = {}) {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  if (toolkit) await connectToolkit(t, team, owner.id);
  const url = await owner.as.mutation(api.integrations.googleDrive.startLink, {
    organizationId: team,
  });
  const state = new URL(url).searchParams.get("state") ?? "";
  await t.fetch(`/google-meet/callback?code=c1&state=${encodeURIComponent(state)}`, {
    method: "GET",
  });
  const [row] = await t.run((ctx) => ctx.db.query("googleDriveConnections").collect());
  return { t, team, owner, row: row as Doc<"googleDriveConnections"> };
}

describe("ticking Drive folders", () => {
  test("the scan lists folders holding media, fullest first, with what is new", async () => {
    const { owner, team } = await setUp();
    folder("shoots", "Shoots");
    folder("docs", "Docs");
    file("a", "shoots");
    file("b", "shoots");
    file("c", "root-id", { type: "image/png" });
    items.pdf = { id: "pdf", name: "x.pdf", mimeType: "application/pdf", parents: ["docs"] };
    const scan = await owner.as.action(api.integrations.googleDrive.scan, { organizationId: team });
    expect(scan.partial).toBe(false);
    expect(scan.folders).toEqual([
      { folderId: "shoots", name: "Shoots", files: 2, fresh: 2, watched: false },
      { folderId: "root-id", name: "My Drive", files: 1, fresh: 1, watched: false },
    ]);
  });

  test("the scan reads each kind of file as its own list and keeps the result", async () => {
    const { owner, team } = await setUp();
    folder("shoots", "Shoots");
    file("a", "shoots");
    file("b", "shoots", { type: "image/png" });
    file("c", "shoots", { type: "audio/mpeg" });
    lists = [];
    await owner.as.action(api.integrations.googleDrive.scan, { organizationId: team });
    expect([...new Set(lists.filter((q) => q.includes("mimeType contains")))].sort()).toEqual([
      "trashed = false and mimeType contains 'audio/'",
      "trashed = false and mimeType contains 'image/'",
      "trashed = false and mimeType contains 'video/'",
    ]);
    const view = await owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: team,
    });
    expect(view?.me?.lastScan).toEqual({
      partial: false,
      folders: [{ folderId: "shoots", name: "Shoots", files: 3, fresh: 3 }],
    });
  });

  test("connecting reads the Drive straight away, so the folder list is ready", async () => {
    folder("shoots", "Shoots");
    file("a", "shoots");
    const { t, owner, team } = await setUp();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const view = await owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: team,
    });
    expect(view?.me?.lastScan?.folders).toEqual([
      { folderId: "shoots", name: "Shoots", files: 1, fresh: 1 },
    ]);
  });

  test("bringing a folder in watches it and streams each file through the toolkit once", async () => {
    const { t, owner, team } = await setUp();
    folder("shoots", "Shoots");
    file("a", "shoots");
    file("b", "shoots", { type: "audio/mpeg" });
    expect(
      await owner.as.action(api.integrations.googleDrive.pullIn, {
        organizationId: team,
        folderIds: ["shoots"],
      }),
    ).toEqual({ watching: 1, started: 2, more: false });

    const uploads = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads.map((one) => one.source)).toEqual(["google_drive", "google_drive"]);
    expect(uploads[0].key).toBe("Uploads/Google Drive/a.mp4");
    const jobs = await t.run((ctx) => ctx.db.query("jobs").collect());
    expect(jobs[0].input).toEqual({
      file_url: `${G}/drive/v3/files/a?alt=media&supportsAllDrives=true`,
      filename: `teams/${team}/Uploads/Google Drive/a.mp4`,
    });
    expect(JSON.stringify(jobs)).not.toContain("access-");

    // Pressing again brings nothing twice, and the scan shows the folder as watched.
    expect(
      await owner.as.action(api.integrations.googleDrive.pullIn, {
        organizationId: team,
        folderIds: ["shoots"],
      }),
    ).toMatchObject({ started: 0 });
    const scan = await owner.as.action(api.integrations.googleDrive.scan, { organizationId: team });
    expect(scan.folders).toMatchObject([{ folderId: "shoots", fresh: 0, watched: true }]);
    const view = await owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: team,
    });
    expect(view?.me?.folders).toMatchObject([{ folderId: "shoots", name: "Shoots" }]);
  });

  test("a folder that is gone, or a made-up id, is refused", async () => {
    const { owner, team } = await setUp();
    await expect(
      owner.as.action(api.integrations.googleDrive.pullIn, {
        organizationId: team,
        folderIds: ["gone"],
      }),
    ).rejects.toThrow("not in your Google Drive");
    file("a", "root-id");
    await expect(
      owner.as.action(api.integrations.googleDrive.pullIn, {
        organizationId: team,
        folderIds: ["a"],
      }),
    ).rejects.toThrow("not in your Google Drive");
    expect(lists.every((q) => !q.includes("gone"))).toBe(true);
  });

  test("with no toolkit, bringing in says what to do", async () => {
    const { owner, team } = await setUp({ toolkit: false });
    folder("shoots", "Shoots");
    file("a", "shoots");
    await expect(
      owner.as.action(api.integrations.googleDrive.pullIn, {
        organizationId: team,
        folderIds: ["shoots"],
      }),
    ).rejects.toThrow("Connect your toolkit first");
  });
});

describe("new files in watched folders", () => {
  test("a file added later comes in on the next check; files elsewhere do not", async () => {
    const { t, owner, team, row } = await setUp();
    folder("shoots", "Shoots");
    await owner.as.action(api.integrations.googleDrive.pullIn, {
      organizationId: team,
      folderIds: ["shoots"],
    });
    file("new", "shoots");
    file("elsewhere", "root-id");
    changes.push("new", "elsewhere");
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    const uploads = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(uploads.map((one) => one.fileName)).toEqual(["new.mp4"]);
    // The same change read again brings nothing twice.
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toHaveLength(1);
  });

  test("the same contents in two folders come in once", async () => {
    const { t, owner, team } = await setUp();
    folder("one", "One");
    folder("two", "Two");
    file("a", "one", { md5: "same" });
    file("b", "two", { md5: "same" });
    await owner.as.action(api.integrations.googleDrive.pullIn, {
      organizationId: team,
      folderIds: ["one", "two"],
    });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toHaveLength(1);
    const imports = await t.run((ctx) => ctx.db.query("googleDriveImports").collect());
    expect(imports.map((one) => one.status).sort()).toEqual(["duplicate", "importing"]);
  });

  test("switched off, or with the sign-in lost, nothing is checked", async () => {
    const { t, owner, team, row } = await setUp();
    folder("shoots", "Shoots");
    await owner.as.action(api.integrations.googleDrive.pullIn, {
      organizationId: team,
      folderIds: ["shoots"],
    });
    await owner.as.mutation(api.integrations.googleDrive.setAutoImport, {
      organizationId: team,
      autoImport: false,
    });
    file("new", "shoots");
    changes.push("new");
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
    // Switched back on, it starts from then: what was added while off waits.
    await owner.as.mutation(api.integrations.googleDrive.setAutoImport, {
      organizationId: team,
      autoImport: true,
    });
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);

    await t.run((ctx) => ctx.db.patch(row._id, { signInLostAt: Date.now() }));
    file("later", "shoots");
    changes.push("later");
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
  });

  test("stopping watching a folder leaves what came in", async () => {
    const { t, owner, team, row } = await setUp();
    folder("shoots", "Shoots");
    file("a", "shoots");
    await owner.as.action(api.integrations.googleDrive.pullIn, {
      organizationId: team,
      folderIds: ["shoots"],
    });
    const [watched] = await t.run((ctx) => ctx.db.query("googleDriveFolders").collect());
    await owner.as.mutation(api.integrations.googleDrive.removeFolder, { folderId: watched._id });
    file("new", "shoots");
    changes.push("new");
    await t.action(internal.integrations.googleDrive.check, { connectionId: row._id });
    expect(
      (await t.run((ctx) => ctx.db.query("uploads").collect())).map((u) => u.fileName),
    ).toEqual(["a.mp4"]);
  });
});

describe("the toolkit bringing a Drive file in", () => {
  async function started() {
    const setup = await setUp();
    folder("shoots", "Shoots");
    file("a", "shoots");
    await setup.owner.as.action(api.integrations.googleDrive.pullIn, {
      organizationId: setup.team,
      folderIds: ["shoots"],
    });
    const [job] = await setup.t.run((ctx) => ctx.db.query("jobs").collect());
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

  test("the toolkit gets a fresh Google sign-in as a header, made as the job is sent", async () => {
    const { t, row, job } = await started();
    await t.run((ctx) => ctx.db.patch(row._id, { expiresAt: Date.now() + 30 * 60 * 1000 }));
    await t.action(internal.automations.jobs.dispatch, { jobId: job._id });
    expect(toolkitCalls).toHaveLength(1);
    expect(toolkitCalls[0].body).toMatchObject({
      file_url: `${G}/drive/v3/files/a?alt=media&supportsAllDrives=true`,
      download_headers: { Authorization: `Bearer access-renewed-${refreshes}` },
    });
  });

  test("once the file is in, it is a ready upload in the library, from Google Drive", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { file_url: "https://r2.example/a.mp4" },
    });
    const [upload] = await t.run((ctx) => ctx.db.query("uploads").collect());
    expect(upload.status).toBe("ready");
    const library = await t.run((ctx) => ctx.db.query("libraryItems").collect());
    expect(library.map((item) => item.uploadId)).toEqual([upload._id]);
    const view = await owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: team,
    });
    expect(view?.imports).toMatchObject([{ name: "a.mp4", status: "done" }]);
    expect(await owner.as.query(api.automations.jobs.outputs, { organizationId: team })).toEqual(
      [],
    );
  });

  test("a failed copy says why, takes the upload away, and the next press tries again", async () => {
    const { t, team, owner, job } = await started();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "403 Forbidden",
    });
    expect(await t.run((ctx) => ctx.db.query("uploads").collect())).toEqual([]);
    const view = await owner.as.query(api.integrations.googleDrive.forTeam, {
      organizationId: team,
    });
    expect(view?.imports).toMatchObject([{ status: "failed", error: "403 Forbidden" }]);
    expect(
      await owner.as.action(api.integrations.googleDrive.pullIn, {
        organizationId: team,
        folderIds: ["shoots"],
      }),
    ).toMatchObject({ started: 1 });
  });
});
