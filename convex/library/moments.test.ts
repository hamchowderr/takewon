import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { startRun } from "../lib/runStart";
import {
  AGENT_URL,
  FILE,
  SENTENCES,
  SEGMENTS,
  clipUrl,
  fakeServers,
  settled,
  setUp,
  momentsNode,
  answerWith,
} from "./moments.testkit";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

describe("Best Moments", () => {
  test("transcribes with word timings, asks the model, and cuts each moment on whole sentences", async () => {
    const sent = fakeServers([
      answerWith(
        "Never quote a price on the first call",
        "this was never said in the show",
        "Most creators charge far too little",
      ),
    ]);
    const { t, start, runOf } = await setUp([momentsNode({ padding: 0.2 })]);
    const runId = await start();
    await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "moments")!;
    expect(step.moments?.map((moment) => moment.title)).toEqual(["Moment 1", "Moment 3"]);
    // The quote was part of a sentence: the clip has the whole sentence.
    expect(step.moments?.[0].text).toBe(SENTENCES[4]);
    expect(step.pickNote).toBe(
      "1 pick was left out: 1 did not match the transcript word for word.",
    );
    // One clip per moment, in the order of the moments.
    expect(step.outputs).toEqual(step.moments!.map((one) => clipUrl(one.start)));

    // The transcript was asked for with each word's timing, as a file.
    const transcribe = sent.find((one) => one.url.endsWith("/v1/media/transcribe"))!;
    expect(transcribe.body).toMatchObject({
      word_timestamps: true,
      include_segments: true,
      response_type: "cloud",
    });
    // The model got the transcript with times, the settings and the house rules.
    const question = sent.find((one) => one.url === `${AGENT_URL}/takewon/moments`)!;
    expect(question.body).toMatchObject({
      kind: "moments",
      settings: { count: 2, minSeconds: 3, maxSeconds: 30, platform: "TikTok" },
      houseRules: "Never all capitals.",
      avoid: [],
    });
    expect(String(question.body.transcript)).toContain("[0:01] Welcome back to the show.");
    // The team goes with it, so its own Anthropic key is used when it has one.
    expect(typeof question.body.organizationId).toBe("string");
    // No model picked in Settings > Agent, so none is sent and the server's own is used.
    expect(question.body).not.toHaveProperty("model");

    // Each cut starts in the gap before the sentence's first word and ends in the gap after
    // its last, never inside a word.
    const cuts = sent.filter((one) => one.url.endsWith("/v1/ffmpeg/compose"));
    expect(cuts).toHaveLength(2);
    const words = SEGMENTS.flatMap((segment) => segment.words);
    const first = words.findIndex((word) => word.word === " Never");
    const moment = step.moments![0];
    expect(moment.start).toBeCloseTo(words[first].start - 0.2, 3);
    expect(moment.start).toBeGreaterThanOrEqual(words[first - 1].end);
    expect(run.hasCuts).toBe(true);
  });

  test("keeps each moment's virality score, highest first, and cuts each clip for its moment", async () => {
    fakeServers([
      JSON.stringify({
        moments: [
          {
            quote: "Most creators charge far too little",
            title: "Charge more",
            why: "Lands.",
            score: { hook: 6, flow: 6, value: 6, fit: 6 },
          },
          {
            quote: "Never quote a price on the first call",
            title: "The one rule",
            why: "Lands.",
            score: { hook: 9, flow: 8, value: 9, fit: 8 },
          },
        ],
      }),
    ]);
    const { t, start, runOf } = await setUp([momentsNode()]);
    const runId = await start();
    await settled(t);

    const step = (await runOf(runId))!.steps.find((one) => one.nodeId === "moments")!;
    expect(step.moments?.map((moment) => [moment.title, moment.score])).toEqual([
      ["The one rule", 85],
      ["Charge more", 59],
    ]);
    expect(step.moments?.[0].scoreParts).toEqual({ hook: 9, flow: 8, value: 9, fit: 8 });
    // The clips follow the moments' order, so each card shows its own clip.
    expect(step.outputs).toEqual(step.moments!.map((one) => clipUrl(one.start)));
  });

  test("the model gets the brief of the video the run started from, or of the file it was made from", async () => {
    const sent = fakeServers([answerWith("Never quote a price on the first call")]);
    const { t, team, maya } = await setUp([momentsNode()]);
    const { clipId, automationId } = await t.run(async (ctx) => {
      const common = { organizationId: team, kind: "video" as const, tags: [], createdBy: maya.id };
      const episodeId = await ctx.db.insert("libraryItems", {
        ...common,
        shortId: "V1",
        source: "upload",
        title: "Episode 4",
        searchText: "V1 Episode 4",
        brief: "  Fast pacing. Keep the pricing story whole.  ",
      });
      const clipId = await ctx.db.insert("libraryItems", {
        ...common,
        shortId: "C1",
        source: "automation",
        title: "Episode 4 clip",
        searchText: "C1 Episode 4 clip",
        parentId: episodeId,
      });
      const automation = (await ctx.db.query("automations").first())!;
      return { clipId, automationId: automation._id };
    });
    await t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(
        ctx,
        automation,
        "webhook",
        { file_url: FILE, library_item: clipId },
        maya.id,
      );
      if (!started.ok) throw new Error(started.message);
    });
    await settled(t);
    const question = sent.find((one) => one.url === `${AGENT_URL}/takewon/moments`)!;
    expect(question.body.brief).toBe("Fast pacing. Keep the pricing story whole.");
  });

  test("a run on a video without a brief sends none", async () => {
    const sent = fakeServers([answerWith("Never quote a price on the first call")]);
    const { t, start } = await setUp([momentsNode()]);
    await start();
    await settled(t);
    const question = sent.find((one) => one.url === `${AGENT_URL}/takewon/moments`)!;
    expect(question.body).not.toHaveProperty("brief");
  });

  test("finding more on the same video skips what was picked and does not transcribe it again", async () => {
    const sent = fakeServers([
      answerWith("Never quote a price on the first call", "Most creators charge far too little"),
      answerWith(
        "Never quote a price on the first call",
        "Instead you ask what success looks like",
        "Here is the one rule I follow",
      ),
    ]);
    const { t, start, runOf, maya } = await setUp([momentsNode()]);
    const first = await start();
    await settled(t);
    // Find more moments runs it again, with a fresh link to the same file.
    const again = await maya.as.mutation(api.automations.runs.runAgain, { runId: first });
    await settled(t);

    const run = (await runOf(again))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "moments")!;
    expect(step.moments?.map((moment) => moment.text)).toEqual([SENTENCES[5], SENTENCES[3]]);
    expect(step.pickNote).toBe("1 pick was left out: 1 overlapped another moment.");
    expect(
      sent.filter(
        (one) =>
          one.url.endsWith("/v1/media/transcribe") &&
          String(one.body.media_url).includes("/uploads/"),
      ),
    ).toHaveLength(1);
    const questions = sent.filter((one) => one.url === `${AGENT_URL}/takewon/moments`);
    expect((questions[1].body.avoid as unknown[]).length).toBe(2);
  });

  test("a fresh signed link to the same file still counts as the same video", async () => {
    const sent = fakeServers([answerWith("Never quote a price on the first call")]);
    const { t, start } = await setUp([momentsNode()]);
    await start();
    await settled(t);
    await start("https://files.example/uploads/podcast.mp4?X-Amz-Signature=second");
    await settled(t);
    expect(
      sent.filter(
        (one) =>
          one.url.endsWith("/v1/media/transcribe") &&
          String(one.body.media_url).includes("/uploads/"),
      ),
    ).toHaveLength(1);
  });

  test("fails in plain words when no pick could be used", async () => {
    fakeServers([answerWith("words that were never said at all")]);
    const { t, start, runOf } = await setUp([momentsNode()]);
    const runId = await start();
    await settled(t);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("failed");
    expect(run.steps[0].error).toBe(
      "No moment could be used. 1 pick was left out: 1 did not match the transcript word for word. Moments already picked from this video are skipped.",
    );
  });

  test("tries again later when the agent does not answer, then picks", async () => {
    // The first ask gets no answer at all; the next one picks.
    fakeServers([{}, answerWith("Never quote a price on the first call")]);
    const { t, start, runOf } = await setUp([momentsNode()]);
    const runId = await start();
    await settled(t, 20);
    const waiting = (await runOf(runId))!;
    expect(waiting.status).toBe("running");
    expect(waiting.steps[0]).toMatchObject({
      retries: 1,
      retryError: "The agent did not answer when asked to pick.",
    });
    expect(waiting.steps[0].retryAt).toBeGreaterThan(0);
    // The first wait is 30 seconds.
    await settled(t, 40);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    expect(run.steps[0].moments).toHaveLength(1);
    expect(run.steps[0].retries).toBe(1);
  });

  test("fails once its tries are used up when the agent never answers", async () => {
    fakeServers([{}]);
    const { t, start, runOf } = await setUp([momentsNode()]);
    const runId = await start();
    // Two tries by default: 30 seconds, then 2 minutes.
    await settled(t, 200);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("failed");
    expect(run.steps[0]).toMatchObject({
      retries: 2,
      error: "The agent did not answer when asked to pick.",
    });
  });

  test("a pick that can never work is not tried again", async () => {
    fakeServers([answerWith("words that were never said at all")]);
    const { t, start, runOf } = await setUp([momentsNode()]);
    const runId = await start();
    await settled(t);
    expect((await runOf(runId))!.steps[0].retries).toBe(0);
  });

  test("says what to set when the agent is not set up", async () => {
    fakeServers([]);
    const { t, start, runOf } = await setUp([momentsNode()], false);
    const runId = await start();
    await settled(t);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("failed");
    expect(run.steps[0].error).toMatch(/AGENT_URL and MASTRA_JWT_SECRET/);
  });

  test("needs a platform before it starts", async () => {
    fakeServers([]);
    const { t, start, runOf } = await setUp([{ id: "moments", kind: "moments", input: {} }]);
    const runId = await start();
    await settled(t);
    expect((await runOf(runId))!.steps[0].error).toBe("Pick a platform for the clips.");
  });

  test("hands its moments to Follow the speaker in the video's own shape", async () => {
    const sent = fakeServers([answerWith("Never quote a price on the first call")]);
    const { t, start } = await setUp([
      momentsNode(),
      { id: "follow_1", kind: "step", stepId: "video-reframe", input: {} },
    ]);
    await start();
    await settled(t);
    const cut = sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!;
    expect(JSON.stringify(cut.body)).not.toContain("1080:1920");
  });
});

describe("Chapters and show notes", () => {
  test("places each chapter at the start of a sentence and hands the video on", async () => {
    fakeServers([
      JSON.stringify({
        chapters: [
          { title: "Welcome", opening: "Welcome back to the show", bullets: ["Hello"] },
          {
            title: "The rule",
            opening: "the one rule I follow",
            bullets: ["No price on call one"],
          },
          { title: "Invented", opening: "nobody said this", bullets: [] },
        ],
      }),
    ]);
    const { t, start, runOf } = await setUp([
      { id: "chapters", kind: "chapters", input: { bullets: 2 } },
    ]);
    const runId = await start();
    await settled(t);
    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps[0];
    const words = SEGMENTS.flatMap((segment) => segment.words);
    const here = words.find((word) => word.word === " Here")!;
    expect(step.chapters?.map((chapter) => [chapter.title, chapter.start])).toEqual([
      ["Welcome", 0],
      ["The rule", here.start],
    ]);
    expect(step.pickNote).toMatch(/^1 chapter was left out/);
    expect(step.outputs).toEqual([FILE]);
  });
});
