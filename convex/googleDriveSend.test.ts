import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { PIECE_BYTES } from "./lib/dropbox";
import { GOOGLE_DRIVE_SCOPES } from "./lib/googleDrive";
import { addPerson, addTeam, backend } from "./test.setup";
import { connectToolkit, fakeToolkitStorage } from "./test.toolkit";

// An automation switched to "Send to Google Drive" sends each finished run's files to a
// "takewon/<automation>" folder the dashboard makes in the member's Drive, in pieces
// through one Drive upload session.

const G = "https://google.test";

let bucketSizes: Record<string, number> = {};
let folders: { id: string; name: string; parents?: string[] }[] = [];
let trashed = new Set<string>();
let opened: { body: Record<string, unknown>; length: string | null }[] = [];
let pieces: { range: string; bytes: number }[] = [];
let forgetSession = false;
let toolkit: ReturnType<typeof fakeToolkitStorage>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  process.env.GOOGLE_MEET_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_MEET_CLIENT_SECRET = "google-client-secret";
  process.env.GOOGLE_MEET_STAND_IN_URL = G;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  bucketSizes = {};
  folders = [];
  trashed = new Set();
  opened = [];
  pieces = [];
  forgetSession = false;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (url.href === `${G}/token`) {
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
        name: "Jordan Lee",
      });
    }
    if (url.pathname === "/drive/v3/files" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { name: string; parents?: string[] };
      const id = `folder-${folders.length + 1}`;
      folders.push({ id, ...body });
      return Response.json({ id });
    }
    const one = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (one) {
      return folders.some((f) => f.id === one[1])
        ? Response.json({ id: one[1], trashed: trashed.has(one[1]) })
        : new Response("no", { status: 404 });
    }
    if (url.pathname === "/upload/drive/v3/files") {
      expect(url.searchParams.get("uploadType")).toBe("resumable");
      opened.push({
        body: JSON.parse(String(init?.body)),
        length: headers.get("x-upload-content-length"),
      });
      return new Response(null, {
        status: 200,
        headers: { location: `${G}/session/${opened.length}` },
      });
    }
    if (url.pathname.startsWith("/session/")) {
      if (forgetSession) {
        forgetSession = false;
        return new Response("gone", { status: 404 });
      }
      const range = headers.get("content-range") ?? "";
      const bytes = (init?.body as ArrayBuffer | undefined)?.byteLength ?? 0;
      pieces.push({ range, bytes });
      const [, , end, total] = /bytes (\d+)-(\d+)\/(\d+)/.exec(range) ?? [];
      if (Number(end) + 1 >= Number(total)) return Response.json({ id: "drive-file-1" });
      return new Response(null, { status: 308, headers: { range: `bytes=0-${end}` } });
    }
    if (url.href.startsWith("https://r2.example/")) {
      const key = decodeURIComponent(url.pathname.split("/").slice(2).join("/"));
      const size = bucketSizes[key];
      if (size === undefined) return new Response("no", { status: 404 });
      const range = /bytes=(\d+)-(\d+)/.exec(headers.get("range") ?? "");
      const start = range ? Number(range[1]) : 0;
      const end = range ? Math.min(Number(range[2]), size - 1) : size - 1;
      return new Response(new Uint8Array(end - start + 1), {
        status: range ? 206 : 200,
        headers: { "content-range": `bytes ${start}-${end}/${size}` },
      });
    }
    return new Response("unknown", { status: 404 });
  });
  toolkit = fakeToolkitStorage();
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

async function setUp() {
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}
type SetUp = Awaited<ReturnType<typeof setUp>>;

async function connect(setup: SetUp) {
  const url = await setup.owner.as.mutation(api.googleDrive.startLink, {
    organizationId: setup.team,
  });
  const state = new URL(url).searchParams.get("state") ?? "";
  await setup.t.fetch(`/google-meet/callback?code=c1&state=${encodeURIComponent(state)}`, {
    method: "GET",
  });
}

async function finishedRun(setup: SetUp, size: number) {
  const automationId = await setup.t.run((ctx) =>
    ctx.db.insert("automations", {
      organizationId: setup.team,
      name: "Weekly shorts",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: setup.owner.id,
      updatedAt: Date.now(),
    }),
  );
  const LINK = "https://r2.example/test-bucket";
  const JOB = "ca4934e3-5b1f-4c3e-9a77-0d2f1b6e8a10";
  const runId = await setup.t.run(async (ctx) => {
    const runId = await ctx.db.insert("runs", {
      organizationId: setup.team,
      automationId,
      automationName: "Weekly shorts",
      status: "done",
      triggerKind: "manual",
      trigger: { file_url: `${LINK}/teams/${setup.team}/uploads/x/space.mp4` },
      nodes: [
        { id: "caps", kind: "step", stepId: "video-caption", input: {}, position: { x: 0, y: 0 } },
      ],
      edges: [],
      error: null,
      startedBy: null,
      finishedAt: Date.now(),
    });
    await ctx.db.insert("runSteps", {
      runId,
      organizationId: setup.team,
      nodeId: "caps",
      status: "done",
      jobIds: [],
      outputs: [`${LINK}/${JOB}_captioned.mp4`],
      error: null,
      startedAt: 0,
      finishedAt: 0,
    });
    return runId;
  });
  toolkit.put(`${JOB}_captioned.mp4`, size);
  return { automationId, runId };
}

async function keep(setup: SetUp, runId: Id<"runs">, size: number) {
  const kept = await setup.t.action(internal.files.keepFinished, { runId });
  for (const key of kept) bucketSizes[`teams/${setup.team}/${key}`] = size;
  await setup.t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000), 10_000);
  return kept;
}

describe("sending finished files to Google Drive", () => {
  test("the switch shows only with Google Drive connected, and is off at first", async () => {
    const setup = await setUp();
    const { automationId } = await finishedRun(setup, 1000);
    expect(
      await setup.owner.as.query(api.googleDriveSend.forAutomation, { automationId }),
    ).toBeNull();
    await connect(setup);
    expect(await setup.owner.as.query(api.googleDriveSend.forAutomation, { automationId })).toEqual(
      {
        on: false,
        canSwitch: true,
        account: "Jordan Lee",
        mine: true,
        folder: "takewon/Weekly shorts",
      },
    );
    await expect(
      setup.member.as.mutation(api.googleDriveSend.setSend, { automationId, on: true }),
    ).rejects.toThrow(/Connect your Google Drive/);
  });

  test("switched off, nothing is sent", async () => {
    const setup = await setUp();
    await connect(setup);
    const { runId } = await finishedRun(setup, 1000);
    await keep(setup, runId, 1000);
    expect(opened).toEqual([]);
  });

  test("a file goes into takewon/<automation>, folders made once, sent once", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId, runId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.googleDriveSend.setSend, { automationId, on: true });
    await keep(setup, runId, 1000);
    expect(folders).toEqual([
      { id: "folder-1", name: "takewon", mimeType: "application/vnd.google-apps.folder" },
      {
        id: "folder-2",
        name: "Weekly shorts",
        mimeType: "application/vnd.google-apps.folder",
        parents: ["folder-1"],
      },
    ]);
    expect(opened).toHaveLength(1);
    expect(opened[0].body).toMatchObject({ parents: ["folder-2"] });
    expect(String(opened[0].body.name)).toMatch(/\.mp4$/);
    expect(opened[0].length).toBe("1000");
    expect(pieces).toEqual([{ range: "bytes 0-999/1000", bytes: 1000 }]);
    const sends = await setup.owner.as.query(api.googleDriveSend.recent, {
      organizationId: setup.team,
    });
    expect(sends).toMatchObject([{ status: "done", size: 1000, automationName: "Weekly shorts" }]);
    // Keeping the run's files again does not send them twice.
    await keep(setup, runId, 1000);
    expect(opened).toHaveLength(1);
  });

  test("a big file goes in 8 MiB pieces; a folder put in the bin is made again", async () => {
    const setup = await setUp();
    await connect(setup);
    const size = PIECE_BYTES * 2 + 1234;
    const { automationId, runId } = await finishedRun(setup, size);
    await setup.t.run(async (ctx) => {
      const [row] = await ctx.db.query("googleDriveConnections").collect();
      await ctx.db.patch(row._id, { sendRootId: "folder-old" });
    });
    folders.push({ id: "folder-old", name: "takewon" });
    trashed.add("folder-old");
    await setup.owner.as.mutation(api.googleDriveSend.setSend, { automationId, on: true });
    await keep(setup, runId, size);
    expect(folders.map((one) => one.name)).toEqual(["takewon", "takewon", "Weekly shorts"]);
    expect(pieces).toEqual([
      { range: `bytes 0-${PIECE_BYTES - 1}/${size}`, bytes: PIECE_BYTES },
      { range: `bytes ${PIECE_BYTES}-${PIECE_BYTES * 2 - 1}/${size}`, bytes: PIECE_BYTES },
      { range: `bytes ${PIECE_BYTES * 2}-${size - 1}/${size}`, bytes: 1234 },
    ]);
    const [sent] = await setup.t.run((ctx) => ctx.db.query("googleDriveSends").collect());
    expect(sent).toMatchObject({ status: "done", offset: size, driveFileId: "drive-file-1" });
  });

  test("an upload Google forgot starts over", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId, runId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.googleDriveSend.setSend, { automationId, on: true });
    forgetSession = true;
    await keep(setup, runId, 1000);
    expect(opened).toHaveLength(2);
    const [sent] = await setup.t.run((ctx) => ctx.db.query("googleDriveSends").collect());
    expect(sent.status).toBe("done");
  });

  test("disconnecting Google Drive switches sending off", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.googleDriveSend.setSend, { automationId, on: true });
    await setup.owner.as.mutation(api.googleDrive.disconnect, { organizationId: setup.team });
    expect((await setup.t.run((ctx) => ctx.db.get(automationId)))?.googleDriveSend).toBeUndefined();
  });
});
