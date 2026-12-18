import { describe, expect, test } from "vitest";
import type { Word } from "@takewon/automation-core";
import type { FunctionArgs } from "convex/server";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { getStep, KEEP_DISCLOSURE } from "@takewon/step-catalog";
import { joinEachWords, wordsForJob } from "../lib/disclosure";
import {
  joinWords,
  keepWords,
  MAX_WORDS,
  splitWords,
  WORDS_PER_ROW,
  wordsFor,
} from "../lib/moments";
import { backend } from "../test.setup";

const TEAM = "team-1";
const VIDEO = "https://files.example/session.mp4";

function talk(count: number): Word[] {
  return Array.from({ length: count }, (_, i) => ({
    text: `w${i}`,
    start: i * 0.4,
    end: i * 0.4 + 0.3,
  }));
}

type SaveWordsArgs = FunctionArgs<typeof internal.library.moments.saveWords>;

// keepWords only calls moments.saveWords, so the test backend stands in for an action.
function actionCtx(t: ReturnType<typeof backend>) {
  return {
    runMutation: (_ref: unknown, args: SaveWordsArgs) =>
      t.mutation(internal.library.moments.saveWords, args),
  } as unknown as ActionCtx;
}

describe("a video's spoken words", () => {
  test("a session longer than one Convex list is kept in parts and read back whole", async () => {
    const t = backend();
    const words = talk(9_340);
    await keepWords(actionCtx(t), {
      organizationId: TEAM,
      source: `${VIDEO}?sig=1`,
      duration: 3943,
      words,
    });

    const rows = await t.run((ctx) => ctx.db.query("spokenWords").collect());
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.words.length <= WORDS_PER_ROW)).toBe(true);

    const heard = await t.run((ctx) => wordsFor(ctx, TEAM, `${VIDEO}?sig=2`));
    expect(heard?.duration).toBe(3943);
    expect(heard?.words).toEqual(words);
  });

  test("hearing a video again replaces every old part", async () => {
    const t = backend();
    await keepWords(actionCtx(t), {
      organizationId: TEAM,
      source: VIDEO,
      duration: 4000,
      words: talk(12_000),
    });
    await keepWords(actionCtx(t), {
      organizationId: TEAM,
      source: VIDEO,
      duration: 2,
      words: talk(3),
    });

    const rows = await t.run((ctx) => ctx.db.query("spokenWords").collect());
    expect(rows).toHaveLength(1);
    const heard = await t.run((ctx) => wordsFor(ctx, TEAM, VIDEO));
    expect(heard?.words.map((word) => word.text)).toEqual(["w0", "w1", "w2"]);
  });

  test("a video with a part missing counts as not heard", async () => {
    const t = backend();
    await t.mutation(internal.library.moments.saveWords, {
      organizationId: TEAM,
      source: VIDEO,
      duration: 10,
      part: 0,
      parts: 2,
      words: [{ t: "Hello", s: 0, e: 0.5 }],
    });
    expect(await t.run((ctx) => wordsFor(ctx, TEAM, VIDEO))).toBeNull();
  });

  test("a row saved whole, without parts, is still read", async () => {
    const t = backend();
    await t.run((ctx) =>
      ctx.db.insert("spokenWords", {
        organizationId: TEAM,
        source: VIDEO,
        duration: 1,
        words: [{ t: "Hi", s: 0, e: 0.4 }],
      }),
    );
    const heard = await t.run((ctx) => wordsFor(ctx, TEAM, VIDEO));
    expect(heard?.words).toEqual([{ text: "Hi", start: 0, end: 0.4 }]);
  });

  test("at most MAX_WORDS are kept", async () => {
    const t = backend();
    await keepWords(actionCtx(t), {
      organizationId: TEAM,
      source: VIDEO,
      duration: 1,
      words: talk(MAX_WORDS + 10),
    });
    const heard = await t.run((ctx) => wordsFor(ctx, TEAM, VIDEO));
    expect(heard?.words).toHaveLength(MAX_WORDS);
  });
});

describe("long transcripts handed from a query to an action", () => {
  test("are split into lists Convex can return, and put back in order", () => {
    const words = talk(MAX_WORDS);
    const parts = splitWords(words);
    expect(parts).toHaveLength(Math.ceil(MAX_WORDS / WORDS_PER_ROW));
    expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(8_192);
    expect(joinWords(parts)).toEqual(words);
    expect(splitWords([])).toEqual([]);
  });

  test("a job's words come split from its query and whole to the toolkit", async () => {
    const t = backend();
    await keepWords(actionCtx(t), {
      organizationId: TEAM,
      source: VIDEO,
      duration: 5_000,
      words: talk(12_000),
    });
    const lengthCuts = getStep("recipe-length-cuts")!;
    const input = { video_url: VIDEO, lengths: "15", disclosure: KEEP_DISCLOSURE };
    const split = await t.run((ctx) => wordsForJob(ctx, TEAM, lengthCuts, input));
    expect(Math.max(...split.video_url.map((part) => part.length))).toBeLessThanOrEqual(8_192);
    expect(joinEachWords(split).video_url).toEqual(talk(12_000));
  });
});
