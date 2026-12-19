import { describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { COVER_ART_STEP, knownWordsFor } from "../lib/knownWords";
import { startRun } from "../lib/runStart";
import { addPerson, addTeam, backend } from "../test.setup";

const SONG = "https://files.example/Uploads/I%20Just.mp3";
const WORDS = [
  { t: "Last", s: 27.0, e: 27.3 },
  { t: "time", s: 27.3, e: 27.5 },
  { t: "I", s: 27.5, e: 27.6 },
  { t: "checked,", s: 27.6, e: 28.0 },
  { t: "me", s: 28.2, e: 28.4 },
  { t: "and", s: 28.4, e: 28.5 },
  { t: "God", s: 28.5, e: 28.9 },
  { t: "made", s: 28.9, e: 29.2 },
  { t: "the", s: 29.2, e: 29.3 },
  { t: "same", s: 29.3, e: 29.6 },
  { t: "image", s: 29.6, e: 30.1 },
];

/** A song whose words are known, and a run waiting at an Approval with the given settings. */
async function waitingOn(input: Record<string, unknown>) {
  const t = backend();
  const team = await addTeam(t, "Night Shift Records");
  const olu = await addPerson(t, "Olu Bello", [team], "owner");
  const outsider = await addPerson(t, "Sam Ortiz", [await addTeam(t, "Other Team")]);
  const runId = await t.run(async (ctx) => {
    await ctx.db.insert("spokenWords", {
      organizationId: team,
      source: SONG,
      duration: 45.7,
      words: WORDS,
      part: 0,
      parts: 1,
    });
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Lyric video",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [{ id: "approval", kind: "approval", input, position: { x: 0, y: 0 } }],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: olu.id,
      updatedAt: Date.now(),
    });
    const automation = await ctx.db.get(automationId);
    const started = await startRun(ctx, automation!, "webhook", { file_url: SONG }, null);
    if (!started.ok) throw new Error(started.message);
    return started.runId;
  });
  const step = async () => (await olu.as.query(api.automations.runs.get, { runId }))!.steps[0];
  const kept = () =>
    t.run(async (ctx) =>
      (
        await ctx.db
          .query("spokenWords")
          .withIndex("by_source", (q) => q.eq("organizationId", team).eq("source", SONG))
          .collect()
      ).flatMap((row) => row.words.map((word) => word.t)),
    );
  return { t, team, olu, outsider, step, kept };
}

describe("an Approval set to let the reviewer fix the words", () => {
  test("shows the words said in the file it was handed", async () => {
    const { step } = await waitingOn({ fixWords: true });
    const waiting = await step();
    expect(waiting.status).toBe("waiting_approval");
    expect(waiting.wordsToFix).toHaveLength(1);
    expect(waiting.wordsToFix![0].url).toBe(SONG);
    expect(waiting.wordsToFix![0].words.map((word) => word.text).join(" ")).toBe(
      "Last time I checked, me and God made the same image",
    );
  });

  test("keeps the fixed words, at the same times, when approved with fixes", async () => {
    const { olu, step, kept, t, team } = await waitingOn({ fixWords: true });
    const waiting = await step();
    await olu.as.mutation(api.automations.runs.decide, {
      runStepId: waiting._id,
      approved: true,
      wordFixes: [{ file: 0, word: 7, text: "are made in" }],
    });
    expect((await kept()).join(" ")).toBe(
      "Last time I checked, me and God are made in the same image",
    );
    const fixed = await t.run(async (ctx) =>
      ctx.db
        .query("spokenWords")
        .withIndex("by_source", (q) => q.eq("organizationId", team).eq("source", SONG))
        .unique(),
    );
    expect(fixed!.words.slice(7, 10)).toEqual([
      { t: "are", s: 28.9, e: 29 },
      { t: "made", s: 29, e: 29.133 },
      { t: "in", s: 29.133, e: 29.2 },
    ]);
    expect(fixed!.duration).toBe(45.7);
    expect((await step()).status).toBe("done");
  });

  test("a word fixed to nothing is taken out", async () => {
    const { olu, step, kept } = await waitingOn({ fixWords: true });
    await olu.as.mutation(api.automations.runs.decide, {
      runStepId: (await step())._id,
      approved: true,
      wordFixes: [{ file: 0, word: 2, text: "  " }],
    });
    expect((await kept()).slice(0, 3)).toEqual(["Last", "time", "checked,"]);
  });

  test("refuses a fix for a word that is not there, and keeps the words as they were", async () => {
    const { olu, step, kept } = await waitingOn({ fixWords: true });
    await expect(
      olu.as.mutation(api.automations.runs.decide, {
        runStepId: (await step())._id,
        approved: true,
        wordFixes: [{ file: 0, word: 99, text: "image" }],
      }),
    ).rejects.toThrow(/no longer in the file/);
    expect(await kept()).toEqual(WORDS.map((word) => word.t));
    expect((await step()).status).toBe("waiting_approval");
  });

  test("someone from another team cannot change the words", async () => {
    const { outsider, step, kept } = await waitingOn({ fixWords: true });
    await expect(
      outsider.as.mutation(api.automations.runs.decide, {
        runStepId: (await step())._id,
        approved: true,
        wordFixes: [{ file: 0, word: 7, text: "are made in" }],
      }),
    ).rejects.toThrow();
    expect(await kept()).toEqual(WORDS.map((word) => word.t));
  });

  test("a rejection leaves the words as they were", async () => {
    const { olu, step, kept } = await waitingOn({ fixWords: true });
    await olu.as.mutation(api.automations.runs.decide, {
      runStepId: (await step())._id,
      approved: false,
      wordFixes: [{ file: 0, word: 7, text: "are made in" }],
    });
    expect(await kept()).toEqual(WORDS.map((word) => word.t));
  });
});

test("an Approval not set to fix the words shows none", async () => {
  const { step } = await waitingOn({});
  expect((await step()).wordsToFix).toBeNull();
});

test("a cover art video takes the words of the song it was made from", async () => {
  const t = backend();
  const team = await addTeam(t, "Night Shift Records");
  const owner = await addPerson(t, "Olu Bello", [team], "owner");
  const found = await t.run(async (ctx) => {
    await ctx.db.insert("spokenWords", {
      organizationId: team,
      source: SONG,
      duration: 45.7,
      words: WORDS,
      part: 0,
      parts: 1,
    });
    const connectionId = await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher: "x",
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: owner.id,
    });
    const job = await ctx.db.insert("jobs", {
      organizationId: team,
      connectionId,
      stepId: COVER_ART_STEP,
      input: { audio_url: SONG, image_url: "https://files.example/cover.jpg" },
      status: "done",
      webhookToken: "w",
      toolkitJobId: null,
      result: "https://files.example/out/cover.mp4",
      outputs: ["https://files.example/out/cover.mp4"],
      error: null,
      createdBy: owner.id,
      startedAt: 0,
      finishedAt: 0,
    });
    const steps = [{ status: "done", jobIds: [job] }] as unknown as Parameters<
      typeof knownWordsFor
    >[2];
    const run = { organizationId: team } as Parameters<typeof knownWordsFor>[1];
    return Object.fromEntries(
      await knownWordsFor(ctx, run, steps, ["https://files.example/out/cover.mp4?sig=1"]),
    );
  });
  expect(found["https://files.example/out/cover.mp4?sig=1"]?.map((word) => word.text)).toEqual(
    WORDS.map((word) => word.t),
  );
});

test("words fixed on a song's cover art video are kept for the song, so its next run starts from them", async () => {
  const t = backend();
  const team = await addTeam(t, "Night Shift Records");
  const olu = await addPerson(t, "Olu Bello", [team], "owner");
  const COVER = "https://files.example/out/cover.mp4";
  const runId = await t.run(async (ctx) => {
    await ctx.db.insert("spokenWords", {
      organizationId: team,
      source: SONG,
      duration: 45.7,
      words: WORDS,
      part: 0,
      parts: 1,
    });
    const connectionId = await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: "https://toolkit.example",
      apiKeyCipher: "x",
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: olu.id,
    });
    const job = await ctx.db.insert("jobs", {
      organizationId: team,
      connectionId,
      stepId: COVER_ART_STEP,
      input: { audio_url: SONG },
      status: "done",
      webhookToken: "w",
      toolkitJobId: null,
      result: COVER,
      outputs: [COVER],
      error: null,
      createdBy: olu.id,
      startedAt: 0,
      finishedAt: 0,
    });
    const automationId = await ctx.db.insert("automations", {
      organizationId: team,
      name: "Lyric video",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [
        { id: "approval", kind: "approval", input: { fixWords: true }, position: { x: 0, y: 0 } },
      ],
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: olu.id,
      updatedAt: Date.now(),
    });
    const automation = await ctx.db.get(automationId);
    const started = await startRun(ctx, automation!, "webhook", { file_url: COVER }, null);
    if (!started.ok) throw new Error(started.message);
    // The step that made the cover art video, as a run of the ready-made has it.
    await ctx.db.insert("runSteps", {
      runId: started.runId,
      organizationId: team,
      nodeId: "cover_1",
      status: "done",
      jobIds: [job],
      outputs: [COVER],
      error: null,
      startedAt: 0,
      finishedAt: 0,
    });
    return started.runId;
  });
  const step = (await olu.as.query(api.automations.runs.get, { runId }))!.steps.find(
    (each) => each.nodeId === "approval",
  )!;
  expect(step.wordsToFix![0].url).toBe(COVER);
  await olu.as.mutation(api.automations.runs.decide, {
    runStepId: step._id,
    approved: true,
    wordFixes: [{ file: 0, word: 7, text: "are made in" }],
  });
  const kept = (source: string) =>
    t.run(async (ctx) =>
      (
        await ctx.db
          .query("spokenWords")
          .withIndex("by_source", (q) => q.eq("organizationId", team).eq("source", source))
          .collect()
      ).flatMap((row) => row.words.map((word) => word.t)),
    );
  expect((await kept(SONG)).slice(7, 10)).toEqual(["are", "made", "in"]);
  expect((await kept(COVER)).slice(7, 10)).toEqual(["are", "made", "in"]);
});
