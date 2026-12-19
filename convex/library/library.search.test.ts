import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { restoreToolkit, LINK, JOB, studio } from "./library.testkit";

afterEach(() => {
  restoreToolkit();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("files follow the Files page", () => {
  test("a renamed file keeps its library entry; a deleted one leaves", async () => {
    const { t, team, upload, itemOf } = await studio();
    const episode = await upload("episode.mp4");
    const item = await itemOf(episode);
    await t.mutation(internal.library.fileRecords.followRecords, {
      organizationId: team,
      moves: [{ from: item.key!, to: "shows/episode.mp4", etag: "e" }],
    });
    expect((await t.run((ctx) => ctx.db.get(item._id)))?.key).toBe("shows/episode.mp4");
    await t.mutation(internal.library.fileRecords.followRecords, {
      organizationId: team,
      moves: [{ from: "shows/episode.mp4", to: null, etag: "" }],
    });
    expect(await t.run((ctx) => ctx.db.get(item._id))).toBeNull();
  });
});

describe("names, tags and stars", () => {
  test("anyone on the team renames, tags and stars a file", async () => {
    const { sam, team, upload, itemOf } = await studio();
    const item = await itemOf(await upload("episode.mp4"));
    await sam.as.mutation(api.library.library.rename, { itemId: item._id, title: "  Episode 4  " });
    await sam.as.mutation(api.library.library.setTags, {
      itemId: item._id,
      tags: ["Pricing", "#Q&A", "pricing"],
    });
    await sam.as.mutation(api.library.library.setRating, { itemId: item._id, rating: 4 });
    const list = await sam.as.query(api.library.library.list, { organizationId: team });
    expect(list.items[0]).toMatchObject({
      title: "Episode 4",
      tags: ["pricing", "q&a"],
      rating: 4,
    });
    expect(list.tags).toEqual(["pricing", "q&a"]);
    await sam.as.mutation(api.library.library.setRating, { itemId: item._id, rating: null });
    expect(
      (await sam.as.query(api.library.library.list, { organizationId: team })).items[0].rating,
    ).toBeNull();
  });

  test("a video's brief is kept, shown on its page, and followed by files made from it", async () => {
    const { t, team, sam, olu, upload, itemOf } = await studio();
    const episode = await itemOf(await upload("episode.mp4"));
    await sam.as.mutation(api.library.library.setBrief, {
      itemId: episode._id,
      brief: "  Fast cuts. Keep the pricing story whole.  ",
    });
    expect((await sam.as.query(api.library.library.get, { itemId: episode._id }))?.brief).toBe(
      "Fast cuts. Keep the pricing story whole.",
    );
    const clipId = await t.run((ctx) =>
      ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "C1",
        kind: "video",
        source: "automation",
        title: "Episode clip",
        tags: [],
        searchText: "C1 Episode clip",
        parentId: episode._id,
        createdBy: null,
      }),
    );
    const clip = await sam.as.query(api.library.library.get, { itemId: clipId });
    expect(clip?.brief).toBe("");
    expect(clip?.briefFrom).toMatchObject({ _id: episode._id, title: episode.title });
    // A clip with its own brief follows that instead.
    await sam.as.mutation(api.library.library.setBrief, { itemId: clipId, brief: "Slower." });
    expect((await sam.as.query(api.library.library.get, { itemId: clipId }))?.briefFrom).toBeNull();
    // Emptied, it is gone.
    await sam.as.mutation(api.library.library.setBrief, { itemId: episode._id, brief: "   " });
    expect((await t.run((ctx) => ctx.db.get(episode._id)))?.brief).toBeUndefined();
    // Too long, or someone from another team, is refused.
    await expect(
      sam.as.mutation(api.library.library.setBrief, {
        itemId: episode._id,
        brief: "x".repeat(2001),
      }),
    ).rejects.toThrow(/at most 2000/);
    await expect(
      olu.as.mutation(api.library.library.setBrief, { itemId: episode._id, brief: "Mine" }),
    ).rejects.toThrow();
  });

  test("only a video or a recording has a brief", async () => {
    const { maya, upload, itemOf } = await studio();
    const picture = await itemOf(await upload("cover.png", "image/png"));
    await expect(
      maya.as.mutation(api.library.library.setBrief, { itemId: picture._id, brief: "Bold." }),
    ).rejects.toThrow(/video or a recording/);
  });

  test("a rating is a whole number of stars from one to five", async () => {
    const { maya, upload, itemOf } = await studio();
    const item = await itemOf(await upload("episode.mp4"));
    await expect(
      maya.as.mutation(api.library.library.setRating, { itemId: item._id, rating: 6 }),
    ).rejects.toThrow(/one to five/);
    await expect(
      maya.as.mutation(api.library.library.setRating, { itemId: item._id, rating: 2.5 }),
    ).rejects.toThrow(/one to five/);
  });

  test("another team cannot see or change the files", async () => {
    const { olu, team, upload, itemOf } = await studio();
    const item = await itemOf(await upload("episode.mp4"));
    await expect(
      olu.as.query(api.library.library.list, { organizationId: team }),
    ).rejects.toThrow();
    await expect(olu.as.query(api.library.library.get, { itemId: item._id })).rejects.toThrow();
    await expect(
      olu.as.mutation(api.library.library.rename, { itemId: item._id, title: "Mine" }),
    ).rejects.toThrow();
    await expect(
      olu.as.query(api.library.library.search, { organizationId: team, text: "episode" }),
    ).rejects.toThrow();
  });
});

describe("searching", () => {
  async function searchable() {
    vi.useFakeTimers();
    const setup = await studio();
    const { t, upload, itemOf } = setup;
    const episode = await itemOf(await upload("episode.mp4"));
    // Brought in, so it is sent to be transcribed straight away. The toolkit queues it.
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "https://toolkit.example/v1/media/transcribe"
        ? new Response(JSON.stringify({ code: 202, job_id: "tk-transcribe" }), { status: 202 })
        : realFetch(input, init),
    );
    // A second at a time: the pools (lib/pools.ts) take a few to hand work on.
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
    vi.stubGlobal("fetch", realFetch);
    vi.useRealTimers();
    // The file's transcription job. A B-Roll look at the same file is a job of its own on
    // the same file, and which of the two is added first depends on the pools.
    const job = (await t.run(async (ctx) => {
      const item = await ctx.db.get(episode._id);
      return item?.transcript?.jobId ? await ctx.db.get(item.transcript.jobId) : null;
    }))!;
    return { ...setup, episode: (await itemOf(episode.uploadId!))!, job };
  }

  test("a file brought in is transcribed on the team's own toolkit", async () => {
    const { maya, team, job, episode } = await searchable();
    expect(job.stepId).toBe("media-transcribe");
    expect(job.input).toMatchObject({ include_segments: true, response_type: "cloud" });
    expect(String(job.input.media_url)).toContain(`teams/${team}/${episode.key}`);
    const list = await maya.as.query(api.library.library.list, { organizationId: team });
    expect(list.items[0].searchable).toBe("working");
    // The job is the library's, not a step someone ran by hand.
    expect(await maya.as.query(api.automations.jobs.outputs, { organizationId: team })).toEqual([]);
  });

  test("finds the moment something was said, and the file by its name, tag or ID", async () => {
    const { t, maya, team, job, episode } = await searchable();
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://toolkit.example/segments.json") {
        return new Response(
          JSON.stringify([
            { start: 0, end: 10, text: " Welcome back.", tokens: [1] },
            { start: 61, end: 70, text: " Let's talk about pricing your services.", tokens: [2] },
          ]),
        );
      }
      return realFetch(input, init);
    });
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { text: null, segments: null, segments_url: "https://toolkit.example/segments.json" },
    });
    await t.action(internal.library.library.readTranscript, { jobId: job._id });

    const view = await maya.as.query(api.library.library.get, { itemId: episode._id });
    expect(view?.searchable).toBe("ready");
    expect(view?.pieces).toEqual([
      { start: 0, end: 10, text: "Welcome back." },
      { start: 61, end: 70, text: "Let's talk about pricing your services." },
    ]);

    const said = await maya.as.query(api.library.library.search, {
      organizationId: team,
      text: "pricing",
    });
    expect(said.map((hit) => [hit.shortId, hit.moments])).toEqual([
      ["V1", [{ start: 61, text: "Let's talk about pricing your services." }]],
    ]);

    await maya.as.mutation(api.library.library.setTags, {
      itemId: episode._id,
      tags: ["interviews"],
    });
    const tagged = await maya.as.query(api.library.library.search, {
      organizationId: team,
      text: "interviews",
    });
    expect(tagged.map((hit) => hit.shortId)).toEqual(["V1"]);
    const byId = await maya.as.query(api.library.library.search, {
      organizationId: team,
      text: "v1",
    });
    expect(byId.map((hit) => hit.shortId)).toEqual(["V1"]);
    expect(
      await maya.as.query(api.library.library.byShortId, { organizationId: team, shortId: "#v1" }),
    ).toMatchObject({ shortId: "V1", title: "episode" });
  });

  test("Uploads knows where each file's transcript is", async () => {
    const { maya, team, episode } = await searchable();
    const uploads = await maya.as.query(api.library.storage.listUploads, { organizationId: team });
    expect(uploads[0]).toMatchObject({ libraryItemId: episode._id, transcript: "working" });
  });

  test("a failed transcription says so, and can be tried again", async () => {
    const { t, maya, team, job, episode } = await searchable();
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: false,
      error: "No sound.",
    });
    await t.action(internal.library.library.readTranscript, { jobId: job._id });
    const view = await maya.as.query(api.library.library.get, { itemId: episode._id });
    expect(view?.searchable).toBe("failed");
    expect(view?.transcriptError).toBe("No sound.");
    expect(
      await maya.as.action(api.library.library.makeSearchable, {
        organizationId: team,
        itemIds: [episode._id],
      }),
    ).toBe(1);
  });

  test("pictures are not transcribed", async () => {
    const { maya, team, upload, itemOf } = await studio();
    const still = await itemOf(await upload("still.png", "image/png"));
    expect(
      await maya.as.action(api.library.library.makeSearchable, {
        organizationId: team,
        itemIds: [still._id],
      }),
    ).toBe(0);
  });

  test("every video or sound brought in is transcribed as it arrives, with word timings", async () => {
    vi.useFakeTimers();
    const { t, upload } = await studio();
    // The team never turned the setting on: what comes in is transcribed anyway.
    await upload("episode.mp4");
    await upload("intro.mp3", "audio/mpeg");
    await upload("still.png", "image/png");
    await upload("logo.png", "image/png", "brand");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const jobs = (await t.run((ctx) => ctx.db.query("jobs").collect())).filter(
      (job) => job.stepId === "media-transcribe",
    );
    expect(jobs).toHaveLength(2);
    for (const job of jobs) {
      expect(job.input).toMatchObject({ word_timestamps: true, include_segments: true });
    }
  });

  test("a file an automation made is transcribed by itself, like an upload", async () => {
    vi.useFakeTimers();
    const { t, upload, finishedRun, toolkit } = await studio();
    const episode = await upload("episode.mp4");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const transcribed = async () =>
      (await t.run((ctx) => ctx.db.query("jobs").collect())).filter(
        (job) => job.stepId === "media-transcribe",
      ).length;
    expect(await transcribed()).toBe(1);
    const { runId } = await finishedRun(episode, [`${LINK}/${JOB}_output_0.mp4`]);
    toolkit.put(`${JOB}_output_0.mp4`);
    await t.action(internal.library.files.keepFinished, { runId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await transcribed()).toBe(2);
  });

  test("the words are kept with their timing, for subtitles and for the steps", async () => {
    const { t, maya, team, job, episode } = await searchable();
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://toolkit.example/segments.json") {
        return new Response(
          JSON.stringify([
            {
              start: 0,
              end: 1.6,
              text: " Welcome back everyone.",
              words: [
                { word: " Welcome", start: 0, end: 0.5 },
                { word: " back", start: 0.6, end: 0.9 },
                { word: " everyone.", start: 1, end: 1.6 },
              ],
            },
          ]),
        );
      }
      return realFetch(input, init);
    });
    await t.mutation(internal.automations.jobs.finish, {
      jobId: job._id,
      ok: true,
      result: { segments_url: "https://toolkit.example/segments.json" },
    });
    await t.action(internal.library.library.readTranscript, { jobId: job._id });

    const view = await maya.as.query(api.library.library.get, { itemId: episode._id });
    expect(view?.pieces).toEqual([
      {
        start: 0,
        end: 1.6,
        text: "Welcome back everyone.",
        words: [
          { t: "Welcome", s: 0, e: 0.5 },
          { t: "back", s: 0.6, e: 0.9 },
          { t: "everyone.", s: 1, e: 1.6 },
        ],
      },
    ]);
    // Kept under the file's address too, where Best Moments, Chapters and Clean Up Pauses
    // And Retakes look before transcribing it again.
    const source = String(job.input.media_url).split("?")[0];
    const kept = await t.run((ctx) =>
      ctx.db
        .query("spokenWords")
        .withIndex("by_source", (q) => q.eq("organizationId", team).eq("source", source))
        .first(),
    );
    expect(kept?.words.map((word) => word.t)).toEqual(["Welcome", "back", "everyone."]);
  });

  test("only owners and admins change the setting", async () => {
    vi.useFakeTimers();
    const { t, maya, sam, team, upload } = await studio();
    await expect(
      sam.as.mutation(api.library.library.setSearchNewFiles, { organizationId: team, on: true }),
    ).rejects.toThrow(/owner or admin/);
    await maya.as.mutation(api.library.library.setSearchNewFiles, {
      organizationId: team,
      on: true,
    });
    await upload("episode.mp4");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const jobs = await t.run((ctx) => ctx.db.query("jobs").collect());
    expect(jobs.filter((job) => job.stepId === "media-transcribe")).toHaveLength(1);
  });
});
