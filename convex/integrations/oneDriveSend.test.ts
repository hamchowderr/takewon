import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { addLinked } from "../lib/linkAccount.testkit";
import { PIECE_BYTES, sentPath } from "./oneDriveSend";
import { addPerson, addTeam, backend } from "../test.setup";
import { bucketRead, connectToolkit, fakeToolkitStorage } from "../test.toolkit";

// Finished files sent back to OneDrive: an automation switched to "Send to OneDrive" sends
// each finished run's files to the member's OneDrive, making the folder when it is not
// there, through a Microsoft upload session in pieces of whole 320 KiB blocks.

const LOGIN = "https://login.test/common";
const GRAPH = "https://graph.test/v1.0";
const UPLOAD = "https://upload.onedrive.test/session-1";

/** Folders already in the OneDrive, by path. */
let folders = new Set<string>();
let made: string[] = [];
let sessions: { path: string; body: Record<string, unknown> }[] = [];
let pieces: { range: string; bytes: number; signedIn: boolean }[] = [];
let bucketSizes: Record<string, number> = {};
let forgetUpload = false;
let full = false;
let toolkit: ReturnType<typeof fakeToolkitStorage>;

/** OneDrive's folders and upload sessions, over `folders`. Null for other requests. */
function driveAnswer(url: string, init?: RequestInit): Response | null {
  const method = init?.method ?? "GET";
  const session = url.match(/\/me\/drive\/root:\/(.+):\/createUploadSession$/);
  if (session && method === "POST") {
    sessions.push({ path: decodeURIComponent(session[1]), body: JSON.parse(String(init?.body)) });
    return Response.json({ uploadUrl: UPLOAD });
  }
  const children = url.match(/\/me\/drive\/root(?::\/(.+):)?\/children$/);
  if (children && method === "POST") {
    const parent = children[1] ? decodeURIComponent(children[1]) : "";
    const { name } = JSON.parse(String(init?.body)) as { name: string };
    const path = parent ? `${parent}/${name}` : name;
    if (folders.has(path)) return Response.json({}, { status: 409 });
    folders.add(path);
    made.push(path);
    return Response.json({ id: path }, { status: 201 });
  }
  const item = url.match(/\/me\/drive\/root:\/([^?]+)/);
  if (item && method === "GET") {
    const path = decodeURIComponent(item[1]);
    return folders.has(path)
      ? Response.json({ id: path, folder: {} })
      : Response.json({ error: { code: "itemNotFound" } }, { status: 404 });
  }
  return null;
}

/** One piece put to the upload session: asks for the next, or names the finished file. */
function uploadAnswer(url: string, init?: RequestInit): Response | null {
  if (url !== UPLOAD || init?.method !== "PUT") return null;
  const headers = new Headers(init.headers);
  const range = headers.get("content-range") ?? "";
  const bytes = (init.body as ArrayBuffer).byteLength;
  pieces.push({ range, bytes, signedIn: headers.has("authorization") });
  if (forgetUpload) {
    forgetUpload = false;
    return Response.json({ error: { code: "itemNotFound" } }, { status: 404 });
  }
  if (full) return Response.json({ error: { code: "quotaLimitReached" } }, { status: 507 });
  const [, end, total] = /bytes \d+-(\d+)\/(\d+)/.exec(range) ?? [];
  if (Number(end) + 1 < Number(total)) {
    return Response.json({ nextExpectedRanges: [`${Number(end) + 1}-`] }, { status: 202 });
  }
  const done = sessions.at(-1)?.path ?? "";
  const cut = done.lastIndexOf("/");
  return Response.json(
    {
      name: done.slice(cut + 1),
      webUrl: "https://onedrive.test/view/1",
      parentReference: { path: `/drive/root:/${encodeURI(done.slice(0, cut))}` },
    },
    { status: 201 },
  );
}

beforeEach(() => {
  process.env.MICROSOFT_CLIENT_ID = "ms-client-id";
  process.env.MICROSOFT_CLIENT_SECRET = "ms-client-secret";
  process.env.MICROSOFT_LOGIN_URL = LOGIN;
  process.env.MICROSOFT_GRAPH_URL = GRAPH;
  process.env.CONVEX_SITE_URL = "https://site.test";
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  folders = new Set(["takewon"]);
  made = [];
  sessions = [];
  pieces = [];
  bucketSizes = {};
  forgetUpload = false;
  full = false;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${LOGIN}/oauth2/v2.0/token`) {
      return Response.json({ access_token: "access-2", refresh_token: "r2", expires_in: 3600 });
    }
    if (url.startsWith("https://toolkit.example/")) {
      return Response.json({ code: 202, job_id: "toolkit-job-1" }, { status: 202 });
    }
    return (
      driveAnswer(url, init) ??
      uploadAnswer(url, init) ??
      bucketRead(url, init, bucketSizes) ??
      new Response("unknown", { status: 404 })
    );
  });
  toolkit = fakeToolkitStorage();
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

async function setUp() {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const owner = await addPerson(t, "Jordan Lee", [team], "owner");
  const member = await addPerson(t, "Maya Ortiz", [team], "member");
  await connectToolkit(t, team, owner.id);
  return { t, team, owner, member };
}
type SetUp = Awaited<ReturnType<typeof setUp>>;

async function connect(setup: SetUp, person = setup.owner) {
  const authAccountId = await addLinked(setup.t, {
    userId: person.id,
    providerId: "microsoft",
    accountId: `ms-${person.id}`,
    accessToken: "access-1",
    refreshToken: "refresh-1",
    scope: "offline_access,User.Read,Files.ReadWrite",
  });
  return await setup.t.run((ctx) =>
    ctx.db.insert("oneDriveConnections", {
      organizationId: setup.team,
      userId: person.id,
      msUserId: `ms-${person.id}`,
      email: "jordan@salthouse.test",
      name: "Jordan Lee",
      authAccountId,
      connectedAt: Date.now(),
      autoImport: true,
    }),
  );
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
  const kept = await setup.t.action(internal.library.files.keepFinished, { runId });
  for (const key of kept) bucketSizes[`teams/${setup.team}/${key}`] = size;
  await setup.t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000), 10_000);
  return kept;
}

const sends = (setup: SetUp) => setup.t.run((ctx) => ctx.db.query("oneDriveSends").collect());

describe("sending finished files to OneDrive", () => {
  test("pieces are whole 320 KiB blocks", () => {
    expect(PIECE_BYTES % (320 * 1024)).toBe(0);
    expect(PIECE_BYTES).toBe(10 * 1024 * 1024);
  });

  test("a sent file's path comes from where OneDrive put it", () => {
    const send = { folder: "/takewon/Shorts", name: "clip.mp4" };
    expect(
      sentPath(
        { name: "clip 1.mp4", parentReference: { path: "/drive/root:/takewon/My%20Shorts" } },
        send,
      ),
    ).toBe("/takewon/My Shorts/clip 1.mp4");
    expect(sentPath({}, send)).toBe("/takewon/Shorts/clip.mp4");
    expect(sentPath({ parentReference: { path: "/drive/root:/bad%E0" } }, send)).toBe(
      "/bad%E0/clip.mp4",
    );
    expect(sentPath({ parentReference: { path: "/drive/root:" } }, send)).toBe("/clip.mp4");
  });

  test("the switch shows only to someone with OneDrive connected, and is off at first", async () => {
    const setup = await setUp();
    const { automationId } = await finishedRun(setup, 1000);
    expect(
      await setup.owner.as.query(api.integrations.oneDriveSend.forAutomation, { automationId }),
    ).toBeNull();
    await connect(setup);
    expect(
      await setup.owner.as.query(api.integrations.oneDriveSend.forAutomation, { automationId }),
    ).toEqual({
      on: false,
      canSwitch: true,
      account: "Jordan Lee",
      mine: true,
      folder: "/takewon/Weekly shorts",
    });
    await expect(
      setup.member.as.mutation(api.integrations.oneDriveSend.setSend, { automationId, on: true }),
    ).rejects.toThrow(/Connect your OneDrive/);
    await expect(
      setup.owner.as.mutation(api.integrations.oneDriveSend.setSend, {
        automationId,
        on: true,
        folder: "x",
      }),
    ).rejects.toThrow(/starts with \//);
  });

  test("switched off, nothing is sent", async () => {
    const setup = await setUp();
    await connect(setup);
    const { runId } = await finishedRun(setup, 1000);
    await keep(setup, runId, 1000);
    expect(sessions).toHaveLength(0);
    expect(await sends(setup)).toHaveLength(0);
  });

  test("a file goes to the automation's folder, which is made when missing", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId, runId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.integrations.oneDriveSend.setSend, {
      automationId,
      on: true,
    });
    await keep(setup, runId, 1000);
    expect(made).toEqual(["takewon/Weekly shorts"]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].path).toMatch(/^takewon\/Weekly shorts\/.+\.mp4$/);
    expect(sessions[0].body).toEqual({ item: { "@microsoft.graph.conflictBehavior": "rename" } });
    expect(pieces).toEqual([{ range: "bytes 0-999/1000", bytes: 1000, signedIn: false }]);
    const [sent] = await sends(setup);
    expect(sent).toMatchObject({
      status: "done",
      size: 1000,
      webUrl: "https://onedrive.test/view/1",
    });
    expect(sent.oneDrivePath).toMatch(/^\/takewon\/Weekly shorts\/.+\.mp4$/);
    // The upload address is kept encrypted, never as it is.
    expect(sent.uploadUrlCipher).not.toContain("upload.onedrive.test");
    // Keeping the run's files again does not send them twice.
    await keep(setup, runId, 1000);
    expect(sessions).toHaveLength(1);
  });

  test("a big file goes in 10 MiB pieces and arrives whole, into a picked folder", async () => {
    const setup = await setUp();
    await connect(setup);
    const size = PIECE_BYTES * 2 + 1234;
    const { automationId, runId } = await finishedRun(setup, size);
    await setup.owner.as.mutation(api.integrations.oneDriveSend.setSend, {
      automationId,
      on: true,
      folder: "/Marketing/Shorts/",
    });
    await keep(setup, runId, size);
    expect(made).toEqual(["Marketing", "Marketing/Shorts"]);
    expect(pieces.map((one) => one.range)).toEqual([
      `bytes 0-${PIECE_BYTES - 1}/${size}`,
      `bytes ${PIECE_BYTES}-${PIECE_BYTES * 2 - 1}/${size}`,
      `bytes ${PIECE_BYTES * 2}-${size - 1}/${size}`,
    ]);
    expect(pieces.map((one) => one.bytes)).toEqual([PIECE_BYTES, PIECE_BYTES, 1234]);
    expect((await sends(setup))[0]).toMatchObject({ status: "done", offset: size });
  });

  test("when Microsoft forgets the upload partway, the file starts over and arrives", async () => {
    const setup = await setUp();
    await connect(setup);
    const size = PIECE_BYTES + 10;
    const { automationId, runId } = await finishedRun(setup, size);
    await setup.owner.as.mutation(api.integrations.oneDriveSend.setSend, {
      automationId,
      on: true,
    });
    // The first piece goes, then the second is refused as unknown.
    let calls = 0;
    const fetchNow = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      if (String(input) === UPLOAD && ++calls === 2) forgetUpload = true;
      return await fetchNow(input, init);
    });
    await keep(setup, runId, size);
    expect(sessions).toHaveLength(2);
    expect((await sends(setup))[0]).toMatchObject({ status: "done", offset: size });
  });

  test("a full OneDrive fails, says why, and can be sent again", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId, runId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.integrations.oneDriveSend.setSend, {
      automationId,
      on: true,
    });
    full = true;
    await keep(setup, runId, 1000);
    const [failed] = await sends(setup);
    expect(failed).toMatchObject({
      status: "failed",
      error: "The OneDrive is full, so the file could not be added.",
    });
    const view = await setup.owner.as.query(api.integrations.oneDrive.forTeam, {
      organizationId: setup.team,
    });
    expect(view?.sends[0]).toMatchObject({ status: "failed", automationName: "Weekly shorts" });
    full = false;
    await setup.owner.as.mutation(api.integrations.oneDriveSend.sendAgain, { sendId: failed._id });
    await setup.t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000), 10_000);
    expect((await sends(setup))[0]).toMatchObject({ status: "done" });
  });

  test("disconnecting OneDrive switches sending off", async () => {
    const setup = await setUp();
    await connect(setup);
    const { automationId } = await finishedRun(setup, 1000);
    await setup.owner.as.mutation(api.integrations.oneDriveSend.setSend, {
      automationId,
      on: true,
    });
    await setup.owner.as.mutation(api.integrations.oneDrive.disconnect, {
      organizationId: setup.team,
    });
    const automation = await setup.t.run((ctx) => ctx.db.get(automationId));
    expect(automation?.oneDriveSend).toBeUndefined();
  });
});
