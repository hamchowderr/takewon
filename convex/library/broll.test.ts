import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { addTeam } from "../test.setup";
import {
  AGENT_URL,
  FILE,
  TRUCK_CLIP,
  BEACH_CLIP,
  PIXABAY_CLIP,
  PIXABAY_STILL,
  SENTENCES,
  fakeServers,
  settled,
  setUp,
  brollNode,
} from "./broll.testkit";

/**
 * Add B-Roll and Plan B-Roll: what is said is matched to the team's own footage, and to
 * free stock when it is turned on, by a picture model, and the best matches are laid over
 * the talking head while the sound carries on.
 */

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

describe("Add B-Roll", () => {
  test("lays the team's own matching footage over what is said, keeping the sound", async () => {
    const sent = fakeServers();
    const { t, start, runOf, libraryVideo } = await setUp([brollNode()]);
    await libraryVideo("Truck build", TRUCK_CLIP, "old truck garage");
    await libraryVideo("Beach day", BEACH_CLIP, "sunny beach waves");
    const runId = await start();
    await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "broll")!;
    expect(step.outputs).toEqual(["https://files.example/out/with-broll-1.mp4"]);
    expect(step.cutaways).toHaveLength(1);
    expect(step.cutaways?.[0]).toMatchObject({
      source: FILE,
      said: SENTENCES[1],
      kind: "library",
      title: "Truck build",
    });
    expect(step.pickNote).toMatch(/1 cutaway/);

    // The picture model was asked about what each sentence shows, in plain words. (The
    // job that finds the video's camera cuts goes to the same address, in any order.)
    const look = sent.find((one) => one.url.endsWith("/v1/media/look") && one.body.texts)!;
    expect(look.body.texts).toContain("a photo of old truck garage");
    expect(look.body.image_urls).toBeUndefined();

    // One FFmpeg job laid the truck footage over the video, with the video's own sound.
    const compose = sent.filter((one) => one.url.endsWith("/v1/ffmpeg/compose"));
    expect(compose).toHaveLength(1);
    const request = JSON.stringify(compose[0].body);
    expect(request).toContain(TRUCK_CLIP);
    expect(request).not.toContain(BEACH_CLIP);
    expect(request).toContain("0:a?");
  });

  test("covers a short shot of the video whole, so it does not show again after the cutaway", async () => {
    // The truck is mentioned 1.5 s into a 6.5 s shot, so a 3 s cutaway would leave the
    // shot showing on both sides of it.
    const sent = fakeServers({ cuts: [2.5, 9] });
    const { t, start, runOf, libraryVideo } = await setUp([brollNode({ skipOpening: 0 })]);
    await libraryVideo("Truck build", TRUCK_CLIP, "old truck garage");
    const runId = await start();
    await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "broll")!;
    expect(step.cutaways).toHaveLength(1);
    expect(step.cutaways?.[0]).toMatchObject({ start: 2.5, end: 9, title: "Truck build" });
    // The toolkit was asked for the video's cuts only, not its frames.
    const cuts = sent.find((one) => one.url.endsWith("/v1/media/look") && one.body.cuts)!;
    expect(cuts.body).toMatchObject({ media_url: FILE, cuts: true, frames: false });
  });

  test("a video whose cuts cannot be found still gets its cutaways", async () => {
    fakeServers({ cuts: "fail" });
    const { t, start, runOf, libraryVideo } = await setUp([brollNode()]);
    await libraryVideo("Truck build", TRUCK_CLIP, "old truck garage");
    const runId = await start();
    for (let minute = 0; minute < 5; minute++) await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "broll")!;
    expect(step.cutaways).toHaveLength(1);
    expect(step.outputs).toEqual(["https://files.example/out/with-broll-1.mp4"]);
  });

  test("skips footage marked as not B-Roll, and talking heads that look like the video", async () => {
    fakeServers();
    const { t, start, runOf, libraryVideo } = await setUp([brollNode()]);
    await libraryVideo("Truck interview", TRUCK_CLIP, "old truck garage", { broll: "no" });
    await libraryVideo("Truck vlog", BEACH_CLIP, "old truck garage", { faces: 0.3 });
    const runId = await start();
    await settled(t);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps[0];
    // Nothing matched, so the video is handed on as it came, and the step says why.
    expect(step.cutaways).toEqual([]);
    expect(step.outputs).toEqual([FILE]);
    expect(step.pickNote).toMatch(/^No footage looked enough like what was said/);
  });

  test("never covers the video with itself, nor another team's footage", async () => {
    fakeServers();
    const { t, start, runOf, libraryVideo } = await setUp([brollNode()]);
    const other = await addTeam(t, "Pine Studio");
    await libraryVideo("Their truck", TRUCK_CLIP, "old truck garage", {
      broll: "yes",
      organizationId: other,
    });
    const runId = await start();
    await settled(t);
    expect((await runOf(runId))!.steps[0].cutaways).toEqual([]);
  });

  test("finds free stock with the built-in key, credits it, and keeps the search a day", async () => {
    process.env.PIXABAY_API_KEY = "built-in-key";
    const pixabay = {
      hits: [
        {
          id: 1234,
          pageURL: "https://pixabay.com/videos/id-1234/",
          tags: "coffee, cup, morning",
          duration: 14,
          user: "Brewer",
          videos: {
            large: { url: PIXABAY_CLIP, width: 1920, height: 1080, thumbnail: PIXABAY_STILL },
          },
        },
      ],
    };
    const sent = fakeServers({ pixabay });
    const { t, start, runOf } = await setUp([brollNode({ sources: "stock" })]);
    const first = await start();
    await settled(t);

    const run = (await runOf(first))!;
    expect(run.status).toBe("done");
    const cut = run.steps[0].cutaways?.find((one) => one.kind === "stock");
    expect(cut).toMatchObject({
      said: SENTENCES[3],
      ref: "pixabay:1234",
      credit: { site: "Pixabay", page: "https://pixabay.com/videos/id-1234/", by: "Brewer" },
    });
    expect(
      JSON.stringify(sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!.body),
    ).toContain(PIXABAY_CLIP);
    const searches = sent.filter((one) => one.url.startsWith("https://pixabay.com/")).length;
    expect(searches).toBeGreaterThan(0);
    expect(sent.some((one) => one.url.includes("key=built-in-key"))).toBe(true);

    // The same words a second time are not searched again.
    await start();
    await settled(t);
    expect(sent.filter((one) => one.url.startsWith("https://pixabay.com/")).length).toBe(searches);
  });

  test("says how to set up stock when only stock is asked for and there is no key", async () => {
    fakeServers();
    const { t, start, runOf } = await setUp([brollNode({ sources: "stock" })]);
    const runId = await start();
    await settled(t);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("failed");
    expect(run.steps[0].error).toMatch(/Add a free Pixabay key in Settings > B-Roll/);
  });

  test("Plan B-Roll's picks decide where the cutaways go", async () => {
    const sent = fakeServers({
      agent: [
        JSON.stringify({
          cutaways: [
            { quote: "plenty of patience to finish", show: "old truck garage" },
            { quote: "words that were never said", show: "a rocket" },
          ],
        }),
      ],
    });
    const { t, start, runOf, libraryVideo } = await setUp([
      { id: "plan", kind: "broll-plan", input: {} },
      brollNode(),
    ]);
    await libraryVideo("Truck build", TRUCK_CLIP, "old truck garage");
    const runId = await start();
    await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const plan = run.steps.find((one) => one.nodeId === "plan")!;
    expect(plan.status).toBe("done");
    expect(plan.pickNote).toMatch(/^1 cutaway was left out/);
    const step = run.steps.find((one) => one.nodeId === "broll")!;
    // Placed where the plan said, not where the truck was first mentioned.
    expect(step.cutaways?.map((one) => one.said)).toEqual(["plenty of patience to finish."]);
    const question = sent.find((one) => one.url === `${AGENT_URL}/takewon/moments`)!;
    expect(question.body.kind).toBe("broll");
    // The video was transcribed once for both steps; the finished video is too, as a new file.
    const transcribed = sent
      .filter((one) => one.url.endsWith("/v1/media/transcribe"))
      .map((one) => String(one.body.media_url));
    expect(transcribed.filter((url) => url.includes("/uploads/story.mp4"))).toHaveLength(1);
  });
});
