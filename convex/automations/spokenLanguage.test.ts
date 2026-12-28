import { describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { enqueueJob } from "../lib/queue";
import { addPerson, addTeam, backend } from "../test.setup";
import { connectToolkit } from "../test.toolkit";

/**
 * Found on 2026-12-17: a 33-minute English talk that opens on music was heard as Welsh
 * ("cy", probability 0.32), because no language was sent and the speech model guessed from
 * the first 30 seconds. Its three transcripts ran 35 minutes and never finished. Every step
 * that hears a video is now told the language spoken in the team's videos.
 */
const TALK = "https://r2.example/test-bucket/teams/t/uploads/talk.mp4";

async function setUp() {
  const t = backend();
  const salt = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [salt], "owner");
  await connectToolkit(t, salt, maya.id);
  const queue = (stepId: string, input: Record<string, unknown>) =>
    t.run(async (ctx) => {
      const queued = await enqueueJob(ctx, {
        organizationId: salt,
        stepId,
        input,
        createdBy: maya.id,
      });
      if (!queued.ok) throw new Error(queued.message);
      return (await ctx.db.get(queued.jobId))!.input as Record<string, unknown>;
    });
  const speak = (language: string) =>
    maya.as.mutation(api.team.teamSettings.setCaptions, {
      organizationId: salt,
      captions: { fixes: [], styles: [], byShape: {}, language },
    });
  return { queue, speak };
}

describe("the language spoken in a team's videos", () => {
  test("is English on every transcribe until the team picks another", async () => {
    const { queue } = await setUp();
    expect(await queue("media-transcribe", { media_url: TALK })).toMatchObject({
      language: "en",
    });
  });

  test("goes to every step that hears a video", async () => {
    const { queue, speak } = await setUp();
    await speak("es");
    expect(await queue("media-transcribe", { media_url: TALK })).toMatchObject({ language: "es" });
    expect(await queue("video-caption", { video_url: TALK })).toMatchObject({ language: "es" });
    expect(await queue("media-generate-ass", { media_url: TALK })).toMatchObject({
      language: "es",
    });
  });

  test("is left to the speech model when the team picked detect", async () => {
    const { queue, speak } = await setUp();
    await speak("auto");
    expect(await queue("media-transcribe", { media_url: TALK })).not.toHaveProperty("language");
  });

  test("gives way to a language the step sets itself", async () => {
    const { queue } = await setUp();
    expect(await queue("media-transcribe", { media_url: TALK, language: "fr" })).toMatchObject({
      language: "fr",
    });
  });

  test("is not added to a step that hears nothing", async () => {
    const { queue } = await setUp();
    expect(await queue("media-to-mp3", { media_url: TALK })).not.toHaveProperty("language");
  });

  test("must be one the speech model knows", async () => {
    const { speak } = await setUp();
    // A translation code: the speech model refuses it, and the job would fail.
    await expect(speak("pt-BR")).rejects.toThrow(/Pick the language spoken/);
  });
});
