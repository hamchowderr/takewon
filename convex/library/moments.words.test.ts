import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { sourceKey } from "@takewon/automation-core";
import { api, internal } from "../_generated/api";
import { WORDS_PER_ROW } from "../lib/moments";
import {
  AGENT_URL,
  FILE,
  SEGMENTS,
  SENTENCES,
  answerWith,
  fakeServers,
  momentsNode,
  screens,
  settled,
  setUp,
} from "./moments.testkit";

/** The most items in any one list inside a value: Convex refuses a returned list over 8,192. */
function longestList(value: unknown): number {
  if (Array.isArray(value)) return Math.max(value.length, ...value.map(longestList));
  if (value && typeof value === "object")
    return Math.max(0, ...Object.values(value).map(longestList));
  return 0;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  screens.answer = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

describe("Best Moments on long talks and slides", () => {
  /** A map of the show where the sentence at `busy` is on a crowded slide, every 2 s. */
  const slidesWithBusy = (busy: number) => ({
    every: 2,
    frames: Array.from({ length: 22 }, (_, i) => ({
      time: i * 2,
      kind:
        i * 2 >= SEGMENTS[busy].start - 1 && i * 2 <= SEGMENTS[busy].end + 1
          ? "busy_slide"
          : "slide",
    })),
  });

  test("skips moments on crowded slides, tells the model where they are, and looks once a video", async () => {
    screens.answer = slidesWithBusy(4);
    const sent = fakeServers([
      answerWith("Never quote a price on the first call", "Most creators charge far too little"),
    ]);
    const { t, start, runOf, maya } = await setUp([momentsNode({ skipCrowded: true })]);
    const first = await start();
    await settled(t);

    const run = (await runOf(first))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "moments")!;
    // "Never quote ..." is on the crowded slide: only the other moment is cut.
    expect(step.moments?.map((moment) => moment.text)).toEqual([SENTENCES[2]]);
    expect(step.pickNote).toBe("1 moment was left out: on slides too crowded to read on a phone.");
    const looked = sent.filter((one) => one.url.endsWith("/v1/video/screens"));
    expect(looked).toHaveLength(1);
    expect(looked[0].body).toMatchObject({ media_url: FILE, every: 2 });
    // The model is told to pick around the crowded slide.
    const question = sent.find((one) => one.url === `${AGENT_URL}/takewon/moments`)!;
    const avoid = question.body.avoid as { start: number; end: number }[];
    expect(avoid).toHaveLength(1);
    expect(avoid[0].start).toBeLessThanOrEqual(SEGMENTS[4].start);
    expect(avoid[0].end).toBeGreaterThanOrEqual(SEGMENTS[4].end);

    // Running it again on the same file does not look at its slides again.
    await maya.as.mutation(api.automations.runs.runAgain, { runId: first });
    await settled(t);
    expect(sent.filter((one) => one.url.endsWith("/v1/video/screens"))).toHaveLength(1);
  });

  test("picks as usual and says so when the slides could not be checked", async () => {
    screens.answer = null;
    const sent = fakeServers([answerWith("Never quote a price on the first call")]);
    const { t, start, runOf } = await setUp([momentsNode({ skipCrowded: true })]);
    const runId = await start();
    await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "moments")!;
    expect(step.moments?.map((moment) => moment.text)).toEqual([SENTENCES[4]]);
    expect(step.pickNote).toBe(
      "Slides could not be checked, so some clips may be on crowded slides.",
    );
    expect(sent.some((one) => one.url.endsWith("/v1/video/screens"))).toBe(true);
  });

  test("does not look at slides unless set to skip crowded ones", async () => {
    const sent = fakeServers([answerWith("Never quote a price on the first call")]);
    const { t, start } = await setUp([momentsNode()]);
    await start();
    await settled(t);
    expect(sent.some((one) => one.url.endsWith("/v1/video/screens"))).toBe(false);
  });

  test("a transcript longer than a Convex list can hold is picked from whole, to its last word", async () => {
    // 11,999 words: past the 8,192 items a function may return in one list.
    const words = Array.from({ length: 11_988 }, (_, index) => ({
      t: index % 12 === 11 ? "talk." : "more",
      s: index * 0.5,
      e: index * 0.5 + 0.4,
    }));
    const closing = "This closing line is only said at the very end.".split(" ");
    closing.forEach((word, index) => {
      const at = (11_988 + index) * 0.5;
      words.push({ t: word, s: at, e: at + 0.4 });
    });
    const sent = fakeServers([answerWith("This closing line is only said at the very end")]);
    const { t, team, start, runOf } = await setUp([momentsNode({ count: 1 })]);
    await t.run(async (ctx) => {
      for (let part = 0; part * WORDS_PER_ROW < words.length; part++) {
        await ctx.db.insert("spokenWords", {
          organizationId: team,
          source: sourceKey(FILE),
          duration: words.length * 0.5,
          part,
          parts: Math.ceil(words.length / WORDS_PER_ROW),
          words: words.slice(part * WORDS_PER_ROW, (part + 1) * WORDS_PER_ROW),
        });
      }
    });

    // The test backend does not refuse long lists as Convex does, so measure what the pick
    // was handed, at the moment it asks the model.
    let longest = 0;
    const answering = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === `${AGENT_URL}/takewon/moments`) {
        const step = await t.run((ctx) =>
          ctx.db
            .query("runSteps")
            .filter((q) => q.eq(q.field("nodeId"), "moments"))
            .first(),
        );
        const loaded = await t.query(internal.library.moments.loadPick, { runStepId: step!._id });
        longest = longestList(loaded);
      }
      return answering(input, init);
    });

    const runId = await start();
    await settled(t);

    const done = (await runOf(runId))!;
    expect(done.status).toBe("done");
    const step = done.steps.find((one) => one.nodeId === "moments")!;
    expect(step.moments?.map((moment) => moment.text)).toEqual([closing.join(" ")]);
    expect(sent.filter((one) => one.url === `${AGENT_URL}/takewon/moments`)).toHaveLength(1);
    expect(longest).toBeGreaterThan(0);
    expect(longest).toBeLessThanOrEqual(8_192);
  });
});
