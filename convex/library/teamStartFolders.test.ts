import { TEAM_FOLDERS } from "@takewon/automation-core";
import { afterEach, describe, expect, test, vi } from "vitest";

import { api, internal } from "../_generated/api";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

/**
 * Every team's storage starts with the same folders, hosted or self-hosted: Uploads (with
 * a folder per import), Source Videos and Audio, a folder per platform and format, and
 * Finished, Clients, Subtitles, Page Recordings and Brand. Uploads keep their own names,
 * and a clip made for one platform lands in that platform's folder.
 */
let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
afterEach(() => {
  toolkit?.restore();
  vi.useRealTimers();
});

const JOB = "ca4934e3-5b1f-4c3e-9a77-0d2f1b6e8a10";
const LINK = "https://r2.example/test-bucket";

async function newTeam() {
  process.env.CONNECTIONS_SECRET = "a-test-secret-that-is-long-enough-1234";
  toolkit = fakeToolkitStorage();
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  return { t, team, maya, toolkit };
}

async function connected() {
  const setup = await newTeam();
  vi.useFakeTimers();
  const result = await setup.maya.as.action(api.integrations.toolkitConnections.connect, {
    organizationId: setup.team,
    baseUrl: setup.toolkit.baseUrl,
    apiKey: "toolkit-key",
  });
  expect(result.ok).toBe(true);
  await setup.t.finishAllScheduledFunctions(vi.runAllTimers);
  vi.useRealTimers();
  return setup;
}

describe("a team's storage starts with the same folders", () => {
  test("every folder is made when storage is connected", async () => {
    const { team, toolkit } = await connected();
    for (const folder of TEAM_FOLDERS) {
      expect(toolkit.files.has(`teams/${team}/${folder}`), folder).toBe(true);
    }
  });

  test("they show on the Files page", async () => {
    const { team, maya } = await connected();
    const top = await maya.as.action(api.library.files.list, { organizationId: team, prefix: "" });
    expect(top.folders.map((folder) => folder.name)).toEqual(
      expect.arrayContaining(["Uploads", "Instagram", "TikTok", "YouTube", "Finished", "Brand"]),
    );
    const instagram = await maya.as.action(api.library.files.list, {
      organizationId: team,
      prefix: "Instagram/",
    });
    expect(instagram.folders.map((folder) => folder.name).sort()).toEqual([
      "Feed",
      "Reels",
      "Stories",
    ]);
  });

  test("settling again leaves what is there alone and only adds what is missing", async () => {
    const { t, team, toolkit } = await connected();
    toolkit.put(`teams/${team}/TikTok/keep me.mp4`);
    toolkit.files.delete(`teams/${team}/Brand/`);
    await t.action(internal.library.files.settleTeamFolder, { organizationId: team });
    expect(toolkit.files.has(`teams/${team}/TikTok/keep me.mp4`)).toBe(true);
    expect(toolkit.files.has(`teams/${team}/Brand/`)).toBe(true);
  });

  test("every team with storage can be settled in one go", async () => {
    const { t } = await connected();
    expect(await t.action(internal.library.files.settleEveryTeam, {})).toBe(1);
  });
});

describe("uploads keep their own names", () => {
  test("a new upload goes into Uploads under its name, and a second gets a number", async () => {
    const { team, maya, t } = await connected();
    const start = async (fileName: string, purpose?: "brand") => {
      const { uploadId } = await maya.as.action(api.library.storage.startUpload, {
        organizationId: team,
        fileName,
        contentType: "video/mp4",
        size: 5000,
        ...(purpose ? { purpose } : {}),
      });
      return (await t.run((ctx) => ctx.db.get(uploadId)))!.key;
    };
    expect(await start("Weekly call.mp4")).toBe("Uploads/Weekly call.mp4");
    expect(await start("Weekly call.mp4")).toBe("Uploads/Weekly call (2).mp4");
    expect(await start("logo.png", "brand")).toBe("Brand/logo.png");
  });
});

describe("a clip made for a platform", () => {
  test("lands in that platform's folder", async () => {
    const { t, team, maya, toolkit } = await newTeam();
    await connectToolkit(t, team, maya.id);
    const runId = await t.run(async (ctx) => {
      const automationId = await ctx.db.insert("automations", {
        organizationId: team,
        name: "Shorts",
        enabled: true,
        trigger: { kind: "upload", fileType: "video" },
        nodes: [],
        edges: [],
        hookToken: "token",
        nextRunAt: null,
        createdBy: maya.id,
        updatedAt: Date.now(),
      });
      const at = { x: 0, y: 0 };
      const id = await ctx.db.insert("runs", {
        organizationId: team,
        automationId,
        automationName: "Shorts",
        status: "done",
        triggerKind: "upload",
        trigger: { file_url: `${LINK}/teams/${team}/Uploads/talk.mp4`, file_name: "talk.mp4" },
        nodes: [
          { id: "cut", kind: "moments", input: { platform: "Instagram Reels" }, position: at },
        ],
        edges: [],
        error: null,
        startedBy: null,
        finishedAt: Date.now(),
      });
      await ctx.db.insert("runSteps", {
        runId: id,
        organizationId: team,
        nodeId: "cut",
        status: "done",
        jobIds: [],
        outputs: [`${LINK}/${JOB}_output_0.mp4`],
        error: null,
        startedAt: 0,
        finishedAt: 0,
      });
      return id;
    });
    toolkit.put(`${JOB}_output_0.mp4`);
    const kept = await t.action(internal.library.files.keepFinished, { runId });
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(/^Instagram\/Reels\/.+\.mp4$/);
    expect(toolkit.files.has(`teams/${team}/${kept[0]}`)).toBe(true);
  });
});

describe("a video brought in from a link", () => {
  test("takes its title as its name in Uploads/Links once its details are read", async () => {
    const { t, team, maya, toolkit } = await connected();
    const placeholder = "Uploads/Links/31dd7c40-27ed-47f0-9548-2faefc3d3ca0.webm";
    toolkit.put(`teams/${team}/${placeholder}`);
    const uploadId = await t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: team,
        key: placeholder,
        fileName: "Morning routine 5 tips.webm",
        contentType: "video/webm",
        size: 1000,
        status: "ready",
        source: "link",
        createdBy: maya.id,
      }),
    );
    vi.useFakeTimers();
    await t.mutation(internal.library.links.detailsRead, { uploadId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const upload = await t.run((ctx) => ctx.db.get(uploadId));
    expect(upload?.key).toBe("Uploads/Links/Morning routine 5 tips.webm");
    expect(toolkit.files.has(`teams/${team}/Uploads/Links/Morning routine 5 tips.webm`)).toBe(true);
    expect(toolkit.files.has(`teams/${team}/${placeholder}`)).toBe(false);
  });
});
