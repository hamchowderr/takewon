import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { restoreToolkit, LINK, JOB, studio } from "./library.testkit";

/**
 * The content library: every file a team brings in or an automation makes, with a short ID,
 * where it came from, tags, stars, and what was said in it, searchable.
 */

afterEach(() => {
  restoreToolkit();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("files join the library", () => {
  test("each upload gets a short ID, a title and its source", async () => {
    const { upload, items } = await studio();
    await upload("episode-4_final.mp4");
    await upload("intro.mp3", "audio/mpeg");
    await upload("talk.mov", "video/quicktime");
    const list = await items();
    expect(list.map((item) => [item.shortId, item.title, item.kind, item.source])).toEqual([
      ["V2", "talk", "video", "upload"],
      ["A1", "intro", "audio", "upload"],
      ["V1", "episode-4 final", "video", "upload"],
    ]);
  });

  test("brand files are not content and stay out", async () => {
    const { upload, items } = await studio();
    await upload("logo.png", "image/png", "brand");
    expect(await items()).toEqual([]);
  });

  test("removing an upload takes it out; its number is never given out again", async () => {
    const { maya, upload, items } = await studio();
    const first = await upload("one.mp4");
    await maya.as.mutation(api.library.storage.removeUpload, { uploadId: first });
    await upload("two.mp4");
    expect((await items()).map((item) => item.shortId)).toEqual(["V2"]);
  });

  test("a file's page knows the upload it came in as, and who shared it", async () => {
    const { t, maya, upload, itemOf, finishedRun, toolkit } = await studio();
    const episode = await upload("episode.mp4");
    await t.run((ctx) => ctx.db.patch(episode, { sharedBy: "Pat Rivera" }));
    const view = await maya.as.query(api.library.library.get, {
      itemId: (await itemOf(episode))._id,
    });
    expect(view?.upload).toEqual({
      _id: episode,
      fileName: "episode.mp4",
      size: 5000,
      sharedBy: "Pat Rivera",
    });

    // What an automation made was never uploaded.
    const { runId } = await finishedRun(episode, [`${LINK}/${JOB}_output_0.mp4`]);
    toolkit.put(`${JOB}_output_0.mp4`);
    await t.action(internal.library.files.keepFinished, { runId });
    const after = await maya.as.query(api.library.library.get, {
      itemId: (await itemOf(episode))._id,
    });
    const clip = after!.children[0];
    expect((await maya.as.query(api.library.library.get, { itemId: clip._id }))?.upload).toBeNull();
  });

  test("a run's finished files join as made from the file it started with", async () => {
    const { t, team, maya, upload, itemOf, finishedRun, toolkit } = await studio();
    const episode = await upload("episode.mp4");
    const { runId } = await finishedRun(episode, [`${LINK}/${JOB}_output_0.mp4`]);
    toolkit.put(`${JOB}_output_0.mp4`);
    await t.action(internal.library.files.keepFinished, { runId });

    const parent = await itemOf(episode);
    const view = await maya.as.query(api.library.library.get, { itemId: parent._id });
    expect(view?.made).toBe(1);
    expect(
      view?.children.map((child) => [child.shortId, child.source, child.automationName]),
    ).toEqual([["C1", "automation", "Podcast clips"]]);
    const clip = (await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_organization_and_shortId", (q) =>
          q.eq("organizationId", team).eq("shortId", "C1"),
        )
        .first(),
    ))!;
    // Kept in the team's Finished folder, so its link can always be signed again.
    expect(clip.key).toMatch(/^Finished\/Podcast clips\//);
    const clipView = await maya.as.query(api.library.library.get, { itemId: clip._id });
    expect(clipView?.parent).toMatchObject({ shortId: "V1", title: "episode" });

    // The same run is never added twice.
    await t.action(internal.library.files.keepFinished, { runId });
    expect(
      (await maya.as.query(api.library.library.list, { organizationId: team })).items.length,
    ).toBe(2);
  });

  test("a run that failed on one branch keeps what its other branch finished", async () => {
    const { t, team, maya, upload, finishedRun, toolkit } = await studio();
    const episode = await upload("episode.mp4");
    const { runId } = await finishedRun(episode, [`${LINK}/${JOB}_output_0.mp4`]);
    // A second branch that failed, so the run failed with one branch finished.
    await t.run(async (ctx) => {
      const run = (await ctx.db.get(runId))!;
      await ctx.db.patch(runId, {
        status: "failed",
        partly: true,
        nodes: [
          ...run.nodes,
          {
            id: "tiktok",
            kind: "step",
            stepId: "video-split",
            input: {},
            position: { x: 0, y: 0 },
          },
        ],
      });
      await ctx.db.insert("runSteps", {
        runId,
        organizationId: team,
        nodeId: "tiktok",
        status: "failed",
        jobIds: [],
        outputs: [],
        error: "No moment could be used.",
        startedAt: 0,
        finishedAt: 0,
      });
    });
    toolkit.put(`${JOB}_output_0.mp4`);
    await t.action(internal.library.files.keepFinished, { runId });
    const list = async () =>
      (await maya.as.query(api.library.library.list, { organizationId: team })).items;
    expect((await list()).map((item) => item.source)).toEqual(["automation", "upload"]);

    // Picked up and finished: the file kept before is not copied or added again.
    await t.run((ctx) => ctx.db.patch(runId, { status: "done", partly: undefined, pickedUp: 1 }));
    expect(await t.action(internal.library.files.keepFinished, { runId })).toEqual([]);
    expect(await list()).toHaveLength(2);
  });

  test("thumbnails are marked with their platform and version, apart from other files", async () => {
    const { t, maya, upload, itemOf, finishedRun, toolkit } = await studio();
    const episode = await upload("episode.mp4");
    const files = [
      `${JOB}_v1_thumbnail_youtube.jpg`,
      `${JOB}_v1_thumbnail_tiktok.jpg`,
      `${JOB}_v2_thumbnail_youtube.jpg`,
    ];
    const links = files.map((file) => `${LINK}/${file}`);
    const { runId } = await finishedRun(episode, links);
    await t.run(async (ctx) => {
      await ctx.db.patch(runId, {
        nodes: [
          {
            id: "cut",
            kind: "step",
            stepId: "image-thumbnail",
            input: { made_for: "youtube" },
            position: { x: 0, y: 0 },
          },
        ],
      });
      const step = (await ctx.db
        .query("runSteps")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .first())!;
      await ctx.db.patch(step._id, {
        labels: [
          { url: links[0]!, label: "yt_v1" },
          { url: links[1]!, label: "tiktok_v1" },
          { url: links[2]!, label: "yt_v2" },
        ],
      });
    });
    for (const file of files) toolkit.put(file);
    await t.action(internal.library.files.keepFinished, { runId });
    const view = await maya.as.query(api.library.library.get, {
      itemId: (await itemOf(episode))._id,
    });
    expect(view?.children.map((child) => [child.kind, child.thumbnail])).toEqual([
      ["image", { platform: "YouTube", version: 1 }],
      ["image", { platform: "TikTok", version: 1 }],
      ["image", { platform: "YouTube", version: 2 }],
    ]);
  });

  test("a failed run with nothing finished keeps nothing", async () => {
    const { t, team, maya, upload, finishedRun, toolkit } = await studio();
    const episode = await upload("episode.mp4");
    const { runId } = await finishedRun(episode, [`${LINK}/${JOB}_output_0.mp4`]);
    await t.run((ctx) => ctx.db.patch(runId, { status: "failed" }));
    toolkit.put(`${JOB}_output_0.mp4`);
    expect(await t.action(internal.library.files.keepFinished, { runId })).toEqual([]);
    expect(
      (await maya.as.query(api.library.library.list, { organizationId: team })).items,
    ).toHaveLength(1);
  });

  test("a run that hands back the file it started with adds nothing new", async () => {
    const { t, maya, team, upload, finishedRun } = await studio();
    const episode = await upload("episode.mp4");
    const { runId } = await finishedRun(episode, [
      `${LINK}/teams/${team}/uploads/x/episode.mp4?sig=1`,
    ]);
    await t.action(internal.library.files.keepFinished, { runId });
    expect(
      (await maya.as.query(api.library.library.list, { organizationId: team })).items,
    ).toHaveLength(1);
  });

  test("files the team had before the library are added once, oldest first", async () => {
    const { t, team, maya, finishedRun } = await studio();
    await t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: team,
        key: "uploads/a/old.mp4",
        fileName: "old.mp4",
        contentType: "video/mp4",
        size: 10,
        status: "ready",
        createdBy: maya.id,
      }),
    );
    await finishedRun(null, [`${LINK}/${JOB}_clip.mp4`]);
    await maya.as.mutation(api.library.library.fill, { organizationId: team });
    await maya.as.mutation(api.library.library.fill, { organizationId: team });
    const list = await maya.as.query(api.library.library.list, { organizationId: team });
    expect(list.filled).toBe(true);
    expect(list.items.map((item) => item.shortId)).toEqual(["C1", "V1"]);
  });
});

describe("where files came from, and what is in review", () => {
  test("says which service an upload came from, by its record or its folder", async () => {
    const { t, team, maya, upload, items, itemOf } = await studio();
    const mine = await upload("episode.mp4");
    // A recording a meeting app brought in, recorded as such.
    const call = await t.run(async (ctx) => {
      const uploadId = await ctx.db.insert("uploads", {
        organizationId: team,
        fileName: "Coaching call.mp4",
        contentType: "video/mp4",
        size: 9000,
        key: "uploads/Zoom/abc/Coaching call.mp4",
        status: "ready",
        source: "zoom",
        createdBy: maya.id,
      } as never);
      const { addUploadToLibrary } = await import("../lib/library");
      await addUploadToLibrary(ctx, (await ctx.db.get(uploadId))!);
      return uploadId;
    });
    // One added before the source was kept: its folder says where it came from.
    await t.run((ctx) =>
      ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V9",
        kind: "video",
        source: "upload",
        title: "Old Teams call",
        key: "uploads/Microsoft/x/Old Teams call.mp4",
        tags: [],
        searchText: "",
        createdBy: maya.id,
      }),
    );
    const listed = await items();
    const fromOf = (title: string) => listed.find((item) => item.title === title)?.from;
    expect(fromOf("episode")).toBe("computer");
    expect(fromOf("Coaching call")).toBe("zoom");
    expect(fromOf("Old Teams call")).toBe("microsoft");
    expect((await itemOf(call)).importedFrom).toBe("zoom");
    expect((await itemOf(mine)).importedFrom).toBeUndefined();
  });

  test("names the site a video from a link came from, also for files added before it was kept", async () => {
    const { t, team, maya, items, itemOf } = await studio();
    const linked = async (fileName: string, sourceUrl: string) =>
      await t.run(async (ctx) => {
        const uploadId = await ctx.db.insert("uploads", {
          organizationId: team,
          fileName,
          contentType: "video/mp4",
          size: 9000,
          key: `Uploads/Links/${fileName}`,
          status: "ready",
          source: "link",
          sourceUrl,
          createdBy: maya.id,
        } as never);
        const { addUploadToLibrary } = await import("../lib/library");
        await addUploadToLibrary(ctx, (await ctx.db.get(uploadId))!);
        return uploadId;
      });
    const short = await linked("short.mp4", "https://youtu.be/jNQXAC9IVRw");
    const old = await linked("old.mp4", "https://www.tiktok.com/@salthouse/video/123");
    // One added before the library kept the page: only its upload has it.
    await t.run(async (ctx) => {
      const item = await ctx.db
        .query("libraryItems")
        .withIndex("by_upload", (q) => q.eq("uploadId", old))
        .first();
      await ctx.db.patch(item!._id, { sourceUrl: undefined, importedFrom: undefined });
    });
    const siteOf = async (title: string) => (await items()).find((one) => one.title === title);
    expect(await siteOf("short")).toMatchObject({ from: "link", fromSite: "youtube.com" });
    expect((await siteOf("old"))?.fromSite).toBeNull();
    // The file's own page finds the site on its upload.
    const page = await maya.as.query(api.library.library.get, { itemId: (await itemOf(old))._id });
    expect(page).toMatchObject({
      fromSite: "tiktok.com",
      sourceUrl: "https://www.tiktok.com/@salthouse/video/123",
    });
  });

  test("marks the files of an open review, and not once it is decided", async () => {
    const { team, maya, upload, items, itemOf } = await studio();
    const episode = await upload("episode.mp4");
    await upload("other.mp4");
    const key = (await itemOf(episode)).key!;
    const reviewId = await maya.as.mutation(api.review.reviews.create, {
      organizationId: team,
      urls: [`https://files.example/teams/${team}/${encodeURI(key)}?X-Amz-Signature=1`],
    });
    const inReview = async () =>
      (await items()).filter((item) => item.inReview).map((item) => item.title);
    expect(await inReview()).toEqual(["episode"]);
    const item = await itemOf(episode);
    expect((await maya.as.query(api.library.library.get, { itemId: item._id }))?.inReview).toBe(
      true,
    );
    await maya.as.mutation(api.review.reviews.decide, { reviewId: reviewId!, approved: true });
    expect(await inReview()).toEqual([]);
  });
});

describe("files for a client", () => {
  test("what a client's run makes is for that client; the episode can be moved, clips follow", async () => {
    const { t, team, maya, olu, other, upload, itemOf, finishedRun, toolkit } = await studio();
    const acme = await maya.as.mutation(api.team.clients.create, {
      organizationId: team,
      name: "Acme Coffee",
    });
    const episode = await upload("episode.mp4");
    const { runId } = await finishedRun(episode, [`${LINK}/${JOB}_output_0.mp4`]);
    await t.run((ctx) => ctx.db.patch(runId, { clientId: acme }));
    toolkit.put(`${JOB}_output_0.mp4`);
    await t.action(internal.library.files.keepFinished, { runId });

    let list = await maya.as.query(api.library.library.list, { organizationId: team });
    expect(list.clients).toEqual([{ _id: acme, name: "Acme Coffee" }]);
    expect(list.items.map((item) => [item.shortId, item.client?.name ?? null])).toEqual([
      ["C1", "Acme Coffee"],
      ["V1", null],
    ]);

    // The episode is for Acme too; its clip already is, and stays.
    const parent = await itemOf(episode);
    await maya.as.mutation(api.library.library.setClient, { itemId: parent._id, clientId: acme });
    // Back to the team: the clip that went with Acme follows.
    await maya.as.mutation(api.library.library.setClient, { itemId: parent._id, clientId: null });
    list = await maya.as.query(api.library.library.list, { organizationId: team });
    expect(list.items.map((item) => item.client)).toEqual([null, null]);
    await maya.as.mutation(api.library.library.setClient, { itemId: parent._id, clientId: acme });
    list = await maya.as.query(api.library.library.list, { organizationId: team });
    expect(list.items.map((item) => item.client?.name)).toEqual(["Acme Coffee", "Acme Coffee"]);

    // Another team's client, or someone from another team, is turned away.
    const theirs = await olu.as.mutation(api.team.clients.create, {
      organizationId: other,
      name: "Birch",
    });
    await expect(
      maya.as.mutation(api.library.library.setClient, { itemId: parent._id, clientId: theirs }),
    ).rejects.toThrow(/client is gone/);
    await expect(
      olu.as.mutation(api.library.library.setClient, { itemId: parent._id, clientId: theirs }),
    ).rejects.toThrow();

    // Search results say who a file is for.
    const hits = await maya.as.query(api.library.library.search, {
      organizationId: team,
      text: "C1",
    });
    expect(hits[0]?.client?.name).toBe("Acme Coffee");
  });

  test("deleting a client keeps its files, as the team's own", async () => {
    const { team, maya, upload, itemOf, items } = await studio();
    const acme = await maya.as.mutation(api.team.clients.create, {
      organizationId: team,
      name: "Acme Coffee",
    });
    const episode = await upload("episode.mp4");
    await maya.as.mutation(api.library.library.setClient, {
      itemId: (await itemOf(episode))._id,
      clientId: acme,
    });
    await maya.as.mutation(api.team.clients.remove, { clientId: acme });
    const left = await items();
    expect(left.map((item) => [item.shortId, item.client])).toEqual([["V1", null]]);
    expect((await itemOf(episode)).clientId).toBeUndefined();
  });
});
