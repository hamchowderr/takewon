import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { backend } from "../test.setup";
import { freshToolkit, restoreToolkit, LINK, JOB, studio } from "./library.testkit";

afterEach(() => {
  restoreToolkit();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("catching up files brought in before every upload was transcribed", () => {
  test("each older video and sound, brought in or made, is transcribed once, by itself", async () => {
    vi.useFakeTimers();
    const { t, team, maya, sam } = await studio();
    const old = (title: string, kind: "video" | "audio" | "image", extra = {}) =>
      t.run((ctx) =>
        ctx.db.insert("libraryItems", {
          organizationId: team,
          kind,
          source: "upload",
          title,
          key: `uploads/old/${title}`,
          shortId: title,
          tags: [],
          searchText: title,
          createdBy: maya.id,
          ...extra,
        }),
      );
    const episode = await old("episode.mp4", "video");
    const theme = await old("theme.mp3", "audio");
    await old("still.png", "image");
    const clip = await old("clip.mp4", "video", { source: "automation" });
    await old("done.mp4", "video", { transcript: { status: "ready", at: 1 } });
    await old("failed.mp4", "video", {
      transcript: { status: "failed", error: "No sound.", at: 1 },
    });

    // Anyone on the team may set it off; it is what opening the dashboard does.
    expect(
      await sam.as.mutation(api.library.library.catchUpTranscripts, { organizationId: team }),
    ).toBe(3);
    // Already on their way: a second visit sends nothing more.
    expect(
      await maya.as.mutation(api.library.library.catchUpTranscripts, { organizationId: team }),
    ).toBe(0);
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "https://toolkit.example/v1/media/transcribe"
        ? new Response(JSON.stringify({ code: 202, job_id: "tk-transcribe" }), { status: 202 })
        : realFetch(input, init),
    );
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(5_000));

    const jobs = (await t.run((ctx) => ctx.db.query("jobs").collect())).filter(
      (job) => job.stepId === "media-transcribe",
    );
    expect(jobs.map((job) => job.libraryItemId).sort()).toEqual([episode, theme, clip].sort());
    for (const itemId of [episode, theme, clip]) {
      const item = await t.run((ctx) => ctx.db.get(itemId));
      expect(item?.transcript).toMatchObject({ status: "working" });
      expect(item?.transcript?.jobId).toBeTruthy();
    }
  });

  test("another team cannot set it off", async () => {
    const { team, olu } = await studio();
    await expect(
      olu.as.mutation(api.library.library.catchUpTranscripts, { organizationId: team }),
    ).rejects.toThrow();
  });
});

describe("running an automation on a library file", () => {
  test("starts the automation on that file, and what it makes is made from it", async () => {
    const { t, maya, team, upload, itemOf, finishedRun } = await studio();
    const episode = await itemOf(await upload("episode.mp4"));
    const { automationId } = await finishedRun(null, []);
    await t.run((ctx) =>
      ctx.db.patch(automationId, {
        nodes: [
          {
            id: "thumb",
            kind: "step",
            stepId: "video-thumbnail",
            input: {},
            position: { x: 0, y: 0 },
          },
        ],
      }),
    );
    const runId = await maya.as.action(api.library.library.runAutomation, {
      itemId: episode._id,
      automationId,
    });
    const run = (await t.run((ctx) => ctx.db.get(runId)))!;
    expect(run.trigger).toMatchObject({ library_item: episode._id, file_name: "episode" });
    expect(String(run.trigger.file_url)).toContain(`teams/${team}/${episode.key}`);
  });

  test("only the team's own automations", async () => {
    const { t, other, olu, maya, upload, itemOf } = await studio();
    const episode = await itemOf(await upload("episode.mp4"));
    const theirs = await t.run((ctx) =>
      ctx.db.insert("automations", {
        organizationId: other,
        name: "Theirs",
        enabled: true,
        trigger: { kind: "manual" },
        nodes: [],
        edges: [],
        hookToken: "t",
        nextRunAt: null,
        createdBy: olu.id,
        updatedAt: Date.now(),
      }),
    );
    await expect(
      maya.as.action(api.library.library.runAutomation, {
        itemId: episode._id,
        automationId: theirs,
      }),
    ).rejects.toThrow(/not on your team/);
  });
});

describe("caption files", () => {
  const SRT =
    "1\n00:00:01,000 --> 00:00:03,000\nWelcome back.\n\n2\n00:00:04,500 --> 00:00:07,000\nToday we talk about pricing.\n";

  /** Answers the bucket's links to caption files with `body` (or a 404 when it is null). */
  function captionFiles(body: string | null) {
    const before = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://r2.example/") && /\.(srt|vtt|ass)\?/.test(url)) {
        return body === null ? new Response("gone", { status: 404 }) : new Response(body);
      }
      return before(input, init);
    });
  }

  /**
   * Lets what was just scheduled (reading the caption file) run to its end, on the real clock:
   * moving a fake clock far ahead would run the sign-in clean-up too.
   */
  async function settle(t: ReturnType<typeof backend>) {
    for (let round = 0; round < 3; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await t.finishInProgressScheduledFunctions();
    }
  }

  test("an uploaded SRT shows its lines with their times, and they can be searched", async () => {
    const { t, team, maya, upload, itemOf } = await studio();
    captionFiles(SRT);
    const uploadId = await upload("episode 4.srt", "application/x-subrip");
    await settle(t);

    const file = await itemOf(uploadId);
    const view = await maya.as.query(api.library.library.get, { itemId: file._id });
    expect(view).toMatchObject({ shortId: "F1", captionFormat: "srt", searchable: "ready" });
    expect(view?.pieces).toEqual([
      { start: 1, end: 3, text: "Welcome back." },
      { start: 4.5, end: 7, text: "Today we talk about pricing." },
    ]);
    const hits = await maya.as.query(api.library.library.search, {
      organizationId: team,
      text: "pricing",
    });
    expect(hits.map((hit) => [hit.shortId, hit.moments])).toEqual([
      ["F1", [{ start: 4.5, text: "Today we talk about pricing." }]],
    ]);
  });

  test("captions a run made go with the clip made alongside them", async () => {
    const { t, maya, upload, finishedRun, toolkit } = await studio();
    captionFiles("WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n");
    const episode = await upload("episode.mp4");
    const { runId } = await finishedRun(episode, [
      `${LINK}/${JOB}_output_0.mp4`,
      `${LINK}/${JOB}_output_0.vtt`,
    ]);
    toolkit.put(`${JOB}_output_0.mp4`);
    toolkit.put(`${JOB}_output_0.vtt`);
    await t.action(internal.library.files.keepFinished, { runId });
    await settle(t);

    const made = await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .collect(),
    );
    const captions = made.find((item) => item.kind === "other")!;
    const clip = made.find((item) => item.kind === "video")!;
    const view = await maya.as.query(api.library.library.get, { itemId: captions._id });
    expect(view?.captionFormat).toBe("vtt");
    expect(view?.captionsFor).toEqual({ _id: clip._id, shortId: clip.shortId, title: clip.title });
    expect(view?.pieces).toEqual([{ start: 1, end: 2, text: "Hi" }]);
  });

  test("a caption file that cannot be read says so, and can be read again", async () => {
    const { t, team, maya, upload, itemOf } = await studio();
    captionFiles(null);
    const uploadId = await upload("broken.ass", "text/x-ssa");
    await settle(t);
    const file = await itemOf(uploadId);
    expect(await maya.as.query(api.library.library.get, { itemId: file._id })).toMatchObject({
      searchable: "failed",
      transcriptError: "The caption file could not be read.",
    });

    vi.unstubAllGlobals();
    freshToolkit();
    captionFiles(
      "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\an2}Fixed\n",
    );
    const sent = await maya.as.action(api.library.library.makeSearchable, {
      organizationId: team,
      itemIds: [file._id],
    });
    expect(sent).toBe(1);
    await settle(t);
    const view = await maya.as.query(api.library.library.get, { itemId: file._id });
    expect(view?.searchable).toBe("ready");
    expect(view?.pieces).toEqual([{ start: 1, end: 2, text: "Fixed" }]);
    // No transcription job: the lines were already in the file.
    const jobs = await t.run((ctx) => ctx.db.query("jobs").collect());
    expect(jobs.filter((job) => job.stepId === "media-transcribe")).toEqual([]);
  });
});

describe("renaming an upload renames what was made from it", () => {
  async function madeFromUpload(fileName = "IMG_4521.mp4") {
    vi.useFakeTimers();
    const s = await studio();
    const shot = await s.upload(fileName);
    await s.t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
    const parts = [0, 1].map((n) => `${LINK}/${JOB}_output_${n}.mp4`);
    const { runId } = await s.finishedRun(shot, parts);
    // The run started from the upload under the name it had then.
    await s.t.run(async (ctx) => {
      const run = (await ctx.db.get(runId))!;
      await ctx.db.patch(runId, {
        trigger: { ...(run.trigger as object), file_name: fileName },
      });
    });
    for (const n of [0, 1]) s.toolkit.put(`${JOB}_output_${n}.mp4`);
    await s.t.action(internal.library.files.keepFinished, { runId });
    await s.t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
    const parent = await s.itemOf(shot);
    const made = async () =>
      (
        await s.t.run((ctx) =>
          ctx.db
            .query("libraryItems")
            .withIndex("by_parent", (q) => q.eq("parentId", parent._id))
            .collect(),
        )
      ).sort((a, b) => a.title.localeCompare(b.title));
    return { ...s, shot, runId, parent, made };
  }

  test("each made file is named after the upload and what the step did", async () => {
    const { made } = await madeFromUpload();
    const files = await made();
    expect(files.map((one) => one.title)).toEqual(["IMG 4521 part 1", "IMG 4521 part 2"]);
    expect(files.map((one) => one.key)).toEqual([
      "Finished/Podcast clips/IMG 4521 part 1.mp4",
      "Finished/Podcast clips/IMG 4521 part 2.mp4",
    ]);
  });

  test("renaming it in the library renames the made files, their copies and the run", async () => {
    const { t, maya, team, runId, parent, made, toolkit } = await madeFromUpload();
    const result = await maya.as.mutation(api.library.library.rename, {
      itemId: parent._id,
      title: "Moon interview",
    });
    expect(result).toEqual({ followed: 2 });
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
    const files = await made();
    expect(files.map((one) => one.title)).toEqual([
      "Moon interview part 1",
      "Moon interview part 2",
    ]);
    expect(files.map((one) => one.key)).toEqual([
      "Finished/Podcast clips/Moon interview part 1.mp4",
      "Finished/Podcast clips/Moon interview part 2.mp4",
    ]);
    const root = `teams/${team}/`;
    expect(toolkit.files.has(`${root}Finished/Podcast clips/Moon interview part 1.mp4`)).toBe(true);
    expect(toolkit.files.has(`${root}Finished/Podcast clips/IMG 4521 part 1.mp4`)).toBe(false);
    // The run's pages name its files after the new name too.
    const run = await t.run((ctx) => ctx.db.get(runId));
    expect((run!.trigger as { file_name: string }).file_name).toBe("Moon interview.mp4");
    const view = await maya.as.query(api.library.library.get, { itemId: files[0]._id });
    expect(view?.parent).toMatchObject({ title: "Moon interview" });
  });

  test("a made file someone renamed keeps their name", async () => {
    const { maya, parent, made } = await madeFromUpload();
    const [first] = await made();
    await maya.as.mutation(api.library.library.rename, { itemId: first._id, title: "Best bit" });
    await maya.as.mutation(api.library.library.rename, {
      itemId: parent._id,
      title: "Moon interview",
    });
    expect((await made()).map((one) => one.title)).toEqual(["Best bit", "Moon interview part 2"]);
  });

  test("renaming the upload on the Files page carries over the same way", async () => {
    const { t, team, parent, made } = await madeFromUpload();
    await t.mutation(internal.library.fileRecords.followRecords, {
      organizationId: team,
      moves: [{ from: parent.key!, to: "uploads/x/moon-interview.mp4", etag: "e" }],
    });
    expect((await t.run((ctx) => ctx.db.get(parent._id)))?.title).toBe("moon-interview");
    expect((await made()).map((one) => one.title)).toEqual([
      "Moon interview part 1",
      "Moon interview part 2",
    ]);
  });
});

describe("a run started by hand from an upload", () => {
  test("carries the upload, so what it makes is named after it and made from it", async () => {
    const { t, maya, olu, upload, finishedRun } = await studio();
    const shot = await upload("IMG_4521.mp4");
    const { automationId } = await finishedRun(null, []);
    await t.run((ctx) =>
      ctx.db.patch(automationId, {
        nodes: [
          {
            id: "caps",
            kind: "step",
            stepId: "video-caption",
            input: {},
            position: { x: 0, y: 0 },
          },
        ],
        edges: [],
      }),
    );
    const runId = await maya.as.mutation(api.automations.automations.runNow, {
      automationId,
      fileUrl: `${LINK}/uploads/x/IMG_4521.mp4?sig=1`,
      uploadId: shot,
    });
    const run = await t.run((ctx) => ctx.db.get(runId));
    expect(run?.trigger).toMatchObject({ file_name: "IMG_4521.mp4", upload_id: shot });

    // Another team's upload is not carried.
    const theirs = await t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: "someone-else",
        key: "uploads/y/theirs.mp4",
        fileName: "theirs.mp4",
        contentType: "video/mp4",
        size: 10,
        status: "ready",
        createdBy: olu.id,
      }),
    );
    const other = await maya.as.mutation(api.automations.automations.runNow, {
      automationId,
      fileUrl: `${LINK}/uploads/y/theirs.mp4?sig=1`,
      uploadId: theirs,
    });
    const otherRun = await t.run((ctx) => ctx.db.get(other));
    expect(otherRun?.trigger).toEqual({ file_url: `${LINK}/uploads/y/theirs.mp4?sig=1` });
  });
});
