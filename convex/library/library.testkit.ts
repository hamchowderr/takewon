import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit, fakeToolkitStorage } from "../test.toolkit";

/**
 * Shared setup for the content library tests. Not a function module: the dotted name keeps it
 * out of deploys.
 */

let toolkit: ReturnType<typeof fakeToolkitStorage> | null = null;
/** Puts back the fetch that `studio`'s stand-in toolkit replaced. */
export function restoreToolkit() {
  toolkit?.restore();
}

/** Swaps the stand-in toolkit for a fresh one, with no files in it. */
export function freshToolkit() {
  toolkit!.restore();
  toolkit = fakeToolkitStorage();
}

export const LINK = "https://r2.example/test-bucket";
export const JOB = "ca4934e3-5b1f-4c3e-9a77-0d2f1b6e8a10";

export async function studio() {
  toolkit = fakeToolkitStorage();
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const sam = await addPerson(t, "Sam Lee", [team], "member");
  const other = await addTeam(t, "Pine Studio");
  const olu = await addPerson(t, "Olu Bello", [other], "owner");
  await connectToolkit(t, team, maya.id);

  /** Uploads a file the way the browser does: start, send the bytes, finish. */
  const upload = async (fileName: string, contentType = "video/mp4", purpose?: "brand") => {
    const { uploadId } = await maya.as.action(api.library.storage.startUpload, {
      organizationId: team,
      fileName,
      contentType,
      size: 5000,
      ...(purpose ? { purpose } : {}),
    });
    await maya.as.mutation(api.library.storage.finishUpload, { uploadId });
    return uploadId;
  };
  const items = async () =>
    (await maya.as.query(api.library.library.list, { organizationId: team })).items;
  const itemOf = async (uploadId: Id<"uploads">) =>
    (await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_upload", (q) => q.eq("uploadId", uploadId))
        .first(),
    ))!;

  /** An automation, and a finished run of it that started from `uploadId`. */
  const finishedRun = async (uploadId: Id<"uploads"> | null, made: string[]) =>
    await t.run(async (ctx) => {
      const automationId = await ctx.db.insert("automations", {
        organizationId: team,
        name: "Podcast clips",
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
      const runId = await ctx.db.insert("runs", {
        organizationId: team,
        automationId,
        automationName: "Podcast clips",
        status: "done",
        triggerKind: "upload",
        trigger: {
          file_url: `${LINK}/teams/${team}/uploads/x/episode.mp4?sig=1`,
          file_name: "episode.mp4",
          ...(uploadId ? { upload_id: uploadId } : {}),
        },
        nodes: [{ id: "cut", kind: "step", stepId: "video-split", input: {}, position: at }],
        edges: [],
        error: null,
        startedBy: null,
        finishedAt: Date.now(),
      });
      await ctx.db.insert("runSteps", {
        runId,
        organizationId: team,
        nodeId: "cut",
        status: "done",
        jobIds: [],
        outputs: made,
        error: null,
        startedAt: 0,
        finishedAt: 0,
      });
      return { runId, automationId };
    });

  return { t, team, maya, sam, other, olu, upload, items, itemOf, finishedRun, toolkit: toolkit! };
}
