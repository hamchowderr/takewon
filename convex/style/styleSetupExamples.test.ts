import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";

const TOOLKIT = "https://toolkit.example";
const AGENT_URL = "https://agent.example";
const SHEET = "https://files.example/out/sheet.png";
const CLIP = "https://files.example/out/small-copy.mp4";

const LOOK_ANSWER = JSON.stringify({
  fill: "crop",
  brightness: 0,
  contrast: 1.2,
  saturation: 1,
  warmth: 0,
  captions: {
    effect: "highlight",
    position: "middle",
    size: "large",
    bold: true,
    all_caps: true,
    words_per_line: 3,
    text_color: "#FFFFFF",
    word_color: "#22DD88",
    outline_color: "#000000",
  },
  notes: "Punchy, with green words picked out.",
});

/** A stand-in toolkit that answers each job at once, and a stand-in agent server. */
function fakeServers(agent: unknown = { answer: LOOK_ANSWER }) {
  const asked: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const done = (response: unknown) =>
        new Response(JSON.stringify({ code: 200, response }), { status: 200 });
      if (url.endsWith("/v1/storage/sign")) return done({ url: "https://files.example/signed" });
      if (url.endsWith("/v1/ffmpeg/compose")) {
        const output = (body.outputs as { options: { argument?: unknown }[] }[])[0].options;
        const isSheet = output.some((one) => one.argument === "image2");
        return done([{ file_url: isSheet ? SHEET : CLIP }]);
      }
      // Ten shots in 20 seconds: a new one every 2 seconds.
      if (url.endsWith("/v1/media/look"))
        return done({ media: { duration: 20, cuts: [2, 4, 6, 8, 10, 12, 14, 16, 18] } });
      if (url === `${AGENT_URL}/takewon/look`) {
        asked.push(body);
        return new Response(JSON.stringify(agent), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return asked;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

async function settled(t: ReturnType<typeof backend>, seconds = 30) {
  for (let second = 0; second < seconds; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

async function setUp(count = 3) {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  process.env.AGENT_URL = AGENT_URL;
  process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Okafor Ads");
  const other = await addTeam(t, "Someone Else");
  const rae = await addPerson(t, "Rae Okafor", [team], "owner");
  const sam = await addPerson(t, "Sam Lee", [team]);
  const upload = (organizationId: string, fileName: string) =>
    t.run(
      async (ctx) =>
        await ctx.db.insert("uploads", {
          organizationId,
          key: `uploads/${fileName}`,
          fileName,
          contentType: "video/mp4",
          size: 1000,
          status: "ready",
          createdBy: rae.id,
          details: { duration: 20, width: 1080, height: 1920, hasVideo: true },
        }),
    );
  await t.run(async (ctx) => {
    await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: TOOLKIT,
      apiKeyCipher,
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: rae.id,
      storage: { bucket: "media", endpoint: null, publicUrl: null },
    });
  });
  const uploadIds: Id<"uploads">[] = [];
  for (let n = 1; n <= count; n++) uploadIds.push(await upload(team, `Example ${n}.mp4`));
  const theirs = await upload(other, "Not ours.mp4");
  return { t, team, rae, sam, uploadIds, theirs };
}

describe("learning the style from example videos", () => {
  test("studies each video side by side and makes a board from what was seen", async () => {
    const asked = fakeServers();
    const { t, team, rae, uploadIds } = await setUp(3);
    const batch = await rae.as.mutation(api.style.styleSetup.studyExamples, {
      organizationId: team,
      uploadIds,
    });
    let shown = await rae.as.query(api.style.styleSetup.examples, { organizationId: team, batch });
    expect(shown.finished).toBe(false);
    expect(shown.videos.map((one) => one.name)).toEqual([
      "Example 1.mp4",
      "Example 2.mp4",
      "Example 3.mp4",
    ]);
    expect(shown.proposal).toBeNull();
    await settled(t);

    expect(asked).toHaveLength(3);
    shown = await rae.as.query(api.style.styleSetup.examples, { organizationId: team, batch });
    expect(shown.finished).toBe(true);
    expect(shown.videos.every((one) => one.status === "ready")).toBe(true);
    expect(shown.proposal?.colors.primary).toBe("#22dd88");
    expect(shown.proposal?.caption).toMatchObject({
      word_color: "#22DD88",
      position: "middle_center",
    });
    expect(shown.proposal?.motion).toMatchObject({ preset: "bold-hook", busy: "busy" });
    expect(shown.proposal?.sources).toMatchObject({
      colors: "videos",
      caption: "videos",
      motion: "videos",
    });
    // Copy a Look does not show the example videos as its own study.
    const looks = await rae.as.query(api.style.looks.list, { organizationId: team });
    expect(looks.study).toBeNull();
  });

  test("a Copy a Look study under way does not stop the example videos", async () => {
    fakeServers();
    const { team, rae, uploadIds } = await setUp(2);
    await rae.as.mutation(api.style.looks.study, { organizationId: team, uploadId: uploadIds[0]! });
    await expect(
      rae.as.mutation(api.style.styleSetup.studyExamples, { organizationId: team, uploadIds }),
    ).resolves.toEqual(expect.any(String));
  });

  test("says so when no video could be read, and gives no board", async () => {
    fakeServers({ answer: "not a look" });
    const { t, team, rae, uploadIds } = await setUp(1);
    const batch = await rae.as.mutation(api.style.styleSetup.studyExamples, {
      organizationId: team,
      uploadIds,
    });
    await settled(t);
    const shown = await rae.as.query(api.style.styleSetup.examples, {
      organizationId: team,
      batch,
    });
    expect(shown.finished).toBe(true);
    expect(shown.videos[0]).toMatchObject({ status: "failed", error: expect.any(String) });
    expect(shown.proposal).toBeNull();
  });

  test("takes one to three of the team's own videos, from an owner or admin", async () => {
    fakeServers();
    const { t, team, rae, sam, uploadIds, theirs } = await setUp(3);
    const fourth = await t.run(
      async (ctx) =>
        await ctx.db.insert("uploads", {
          organizationId: team,
          key: "uploads/four.mp4",
          fileName: "Example 4.mp4",
          contentType: "video/mp4",
          size: 1000,
          status: "ready",
          createdBy: rae.id,
          details: { duration: 20, width: 1080, height: 1920, hasVideo: true },
        }),
    );
    await expect(
      rae.as.mutation(api.style.styleSetup.studyExamples, { organizationId: team, uploadIds: [] }),
    ).rejects.toThrow(/at least one/);
    await expect(
      rae.as.mutation(api.style.styleSetup.studyExamples, {
        organizationId: team,
        uploadIds: [...uploadIds, fourth],
      }),
    ).rejects.toThrow(/up to 3/);
    await expect(
      rae.as.mutation(api.style.styleSetup.studyExamples, {
        organizationId: team,
        uploadIds: [theirs],
      }),
    ).rejects.toThrow(/no longer in your uploads/);
    await expect(
      sam.as.mutation(api.style.styleSetup.studyExamples, { organizationId: team, uploadIds }),
    ).rejects.toThrow();
  });
});
