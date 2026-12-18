import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { fakeServers, settled, setUp, brollNode } from "./broll.testkit";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
  delete process.env.PIXABAY_API_KEY;
  delete process.env.PEXELS_API_KEY;
});

describe("The library and B-Roll", () => {
  test("keeps what the picture model saw in a library video and judges if it looks like B-Roll", async () => {
    fakeServers();
    const { t, team, maya } = await setUp([brollNode()]);
    const itemId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V1",
        kind: "video",
        source: "upload",
        title: "Drone over the hills",
        url: "https://files.example/library/drone.mp4",
        tags: [],
        searchText: "drone",
        createdBy: null,
      });
      return id;
    });
    expect(
      await t.mutation(internal.library.broll.startLook, {
        itemId,
        mediaUrl: "https://files.example/library/drone.mp4",
      }),
    ).toBe(true);
    await settled(t);
    const job = (await t.run((ctx) =>
      ctx.db
        .query("jobs")
        .filter((q) => q.eq(q.field("stepId"), "media-look"))
        .first(),
    ))!;
    expect(job.libraryItemId).toBe(itemId);
    await settled(t);

    const item = (await t.run((ctx) => ctx.db.get(itemId)))!;
    expect(item.look).toMatchObject({ status: "ready", brollLike: true });
    const frames = await t.run((ctx) =>
      ctx.db
        .query("libraryFrames")
        .withIndex("by_item", (q) => q.eq("itemId", itemId))
        .collect(),
    );
    expect(frames.map((frame) => frame.time)).toEqual([1, 5, 9]);

    const status = await maya.as.query(api.library.broll.status, { organizationId: team });
    expect(status).toMatchObject({ videos: 1, looked: 1, broll: 1, manager: true });
    expect(status.keys).toEqual({ pixabay: "none", pexels: "none" });

    // Marked as not B-Roll by hand, it is left out even though it looks like it.
    await maya.as.mutation(api.library.broll.setUse, { organizationId: team, itemId, use: "no" });
    expect((await maya.as.query(api.library.broll.status, { organizationId: team })).broll).toBe(0);
  });

  test("a look the toolkit was too busy to take tries again later, a few times", async () => {
    fakeServers();
    const { t, team } = await setUp([brollNode()]);
    const itemId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V1",
        kind: "video",
        source: "upload",
        title: "Drone over the hills",
        url: "https://files.example/library/drone.mp4",
        tags: [],
        searchText: "drone",
        createdBy: null,
      });
      return id;
    });
    /** The look's job failed with `error`; permanent when trying again cannot help. */
    const failWith = async (error: string, permanent = false) => {
      const jobId = await t.run(async (ctx) => {
        const item = (await ctx.db.get(itemId))!;
        const id = await ctx.db.insert("jobs", {
          organizationId: team,
          connectionId: (await ctx.db.query("toolkitConnections").first())!._id,
          stepId: "media-look",
          input: { media_url: "https://files.example/library/drone.mp4" },
          status: "failed",
          toolkitJobId: null,
          startedAt: null,
          finishedAt: null,
          webhookToken: "token",
          outputs: [],
          error,
          ...(permanent ? { permanent: true } : {}),
          libraryItemId: itemId,
          createdBy: "library",
        });
        await ctx.db.patch(itemId, {
          look: {
            status: "working",
            jobId: id,
            ...(item.look?.tries ? { tries: item.look.tries } : {}),
            at: Date.now(),
          },
        });
        return id;
      });
      await t.mutation(internal.library.broll.saveLook, { jobId });
      const item = (await t.run((ctx) => ctx.db.get(itemId)))!;
      const again = await t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (one) => one.name.includes("lookAt") && one.state.kind === "pending",
        ),
      );
      for (const one of again) await t.run((ctx) => ctx.scheduler.cancel(one._id));
      return { look: item.look, again: again.length };
    };

    const busy = "The job could not be sent to the toolkit.";
    expect(await failWith(busy)).toMatchObject({ look: { status: "failed", tries: 1 }, again: 1 });
    expect(await failWith(busy)).toMatchObject({ look: { status: "failed", tries: 2 }, again: 1 });
    // The third time it is left failed, with the reason, and not tried again.
    expect(await failWith(busy)).toMatchObject({
      look: { status: "failed", tries: 2, error: busy },
      again: 0,
    });
  });

  test("a look the toolkit turned down is not tried again", async () => {
    fakeServers();
    const { t, team } = await setUp([brollNode()]);
    const itemId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V1",
        kind: "video",
        source: "upload",
        title: "Drone over the hills",
        url: "https://files.example/library/drone.mp4",
        tags: [],
        searchText: "drone",
        createdBy: null,
      });
      const jobId = await ctx.db.insert("jobs", {
        organizationId: team,
        connectionId: (await ctx.db.query("toolkitConnections").first())!._id,
        stepId: "media-look",
        input: { media_url: "https://files.example/library/drone.mp4" },
        status: "failed",
        toolkitJobId: null,
        startedAt: null,
        finishedAt: null,
        webhookToken: "token",
        outputs: [],
        error: "The toolkit refused the job (HTTP 400).",
        permanent: true,
        libraryItemId: id,
        createdBy: "library",
      });
      await ctx.db.patch(id, { look: { status: "working", jobId, at: Date.now() } });
      return id;
    });
    const job = (await t.run((ctx) => ctx.db.query("jobs").first()))!;
    await t.mutation(internal.library.broll.saveLook, { jobId: job._id });
    const pending = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter(
        (one) => one.name.includes("lookAt") && one.state.kind === "pending",
      ),
    );
    expect(pending).toHaveLength(0);
    expect((await t.run((ctx) => ctx.db.get(itemId)))!.look).toMatchObject({ status: "failed" });
  });

  test("files already looked at are judged again when the rules change", async () => {
    const { t, team } = await setUp([brollNode()]);
    const insert = (title: string, faces: number[], brollLike: boolean) =>
      t.run(async (ctx) => {
        const itemId = await ctx.db.insert("libraryItems", {
          organizationId: team,
          shortId: title === "Interview" ? "V1" : "V2",
          kind: "video",
          source: "upload",
          title,
          url: `https://files.example/library/${title}.mp4`,
          tags: [],
          searchText: title,
          createdBy: null,
          details: { duration: 75 },
          look: { status: "ready", brollLike, at: 0 },
        });
        for (const [index, face] of faces.entries()) {
          await ctx.db.insert("libraryFrames", {
            organizationId: team,
            itemId,
            time: index * 2 + 1,
            face,
            vector: Array(512).fill(0),
          });
        }
        return itemId;
      });
    // Judged under the old rule: someone in a medium shot (about 2.5% of the frame) passed.
    const interview = await insert("Interview", [0.025, 0.024, 0.03, 0, 0.026, 0.02], true);
    const launch = await insert("Launch", [0, 0, 0, 0], true);

    expect(await t.mutation(internal.library.broll.judgeAgain, {})).toEqual({
      judged: 2,
      done: true,
    });
    const [a, b] = await t.run((ctx) => Promise.all([ctx.db.get(interview), ctx.db.get(launch)]));
    expect(a!.look?.brollLike).toBe(false);
    expect(b!.look?.brollLike).toBe(true);
  });

  test("a team key is checked before it is saved, and only owners and admins can save one", async () => {
    const { team, maya, sam } = await setUp([brollNode()]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes("key=good")
          ? new Response(JSON.stringify({ hits: [] }), { status: 200 })
          : new Response("[ERROR 400] Invalid or missing API key", { status: 400 }),
      ),
    );
    expect(
      await maya.as.action(api.library.broll.saveKey, {
        organizationId: team,
        site: "pixabay",
        key: "bad",
      }),
    ).toEqual({
      ok: false,
      detail: "Pixabay did not accept this key. Copy it again from your account.",
    });
    expect(
      await maya.as.action(api.library.broll.saveKey, {
        organizationId: team,
        site: "pixabay",
        key: "good",
      }),
    ).toEqual({ ok: true });
    expect(
      (await maya.as.query(api.library.broll.status, { organizationId: team })).keys.pixabay,
    ).toBe("team");
    await expect(
      sam.as.action(api.library.broll.saveKey, {
        organizationId: team,
        site: "pixabay",
        key: "good",
      }),
    ).rejects.toThrow();
    // The built-in key, on our hosted dashboard, means nobody has to add one.
    process.env.PIXABAY_API_KEY = "built-in-key";
    expect(
      (await sam.as.query(api.library.broll.status, { organizationId: team })).keys.pixabay,
    ).toBe("built-in");
  });

  test("on the hosted app nobody adds a stock key, and a team's old one is not used", async () => {
    const { team, maya } = await setUp([brollNode()]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ hits: [] }), { status: 200 })),
    );
    await maya.as.action(api.library.broll.saveKey, {
      organizationId: team,
      site: "pexels",
      key: "good",
    });
    process.env.TAKEWON_EDITION = "hosted";
    try {
      expect(
        await maya.as.action(api.library.broll.saveKey, {
          organizationId: team,
          site: "pexels",
          key: "good",
        }),
      ).toEqual({ ok: false, detail: "Stock keys are only for self-hosted copies of takewon." });
      const status = await maya.as.query(api.library.broll.status, { organizationId: team });
      expect(status.hosted).toBe(true);
      expect(status.keys.pexels).toBe("none");
    } finally {
      delete process.env.TAKEWON_EDITION;
    }
  });
});
