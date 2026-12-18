import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";

const TOOLKIT = "https://toolkit.example";
const SIGNED = "https://files.example/signed/talk.mp4";
const CUT = "https://files.example/out/preview-cut.mp4";
const DRAWN = "https://files.example/out/preview-drawn.mp4";

type Sent = { url: string; body: Record<string, unknown> };

/** A stand-in toolkit that answers each job at once. */
function fakeToolkit({ drawFails = false } = {}) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sent.push({ url, body });
      const done = (response: unknown) =>
        new Response(JSON.stringify({ code: 200, response }), { status: 200 });
      if (url.endsWith("/v1/storage/sign")) return done({ url: SIGNED });
      if (url.endsWith("/v1/ffmpeg/compose")) return done([{ file_url: CUT }]);
      if (url.endsWith("/v1/video/motion")) {
        return drawFails
          ? new Response("A lower third piece needs its words.", { status: 400 })
          : done({ file_url: DRAWN });
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return sent;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function settled(t: ReturnType<typeof backend>, seconds = 30) {
  for (let second = 0; second < seconds; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

async function setUp({ upload = true } = {}) {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const ines = await addPerson(t, "Ines Duarte", [team], "owner");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const outsider = await addPerson(t, "Theo Park", [await addTeam(t, "Other Team")]);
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
      createdBy: ines.id,
      storage: { bucket: "media", endpoint: null, publicUrl: null },
    });
    if (!upload) return;
    await ctx.db.insert("uploads", {
      organizationId: team,
      key: "uploads/abc/talk.mp4",
      fileName: "Talk.mp4",
      contentType: "video/mp4",
      size: 1000,
      status: "ready",
      createdBy: ines.id,
      details: { duration: 60, width: 1080, height: 1920, hasVideo: true },
    });
  });
  return { t, team, ines, maya, outsider };
}

describe("previews of effects", () => {
  test("cut a few seconds of the team's newest video, then draw the effect on them", async () => {
    const sent = fakeToolkit();
    const { t, team, ines, maya } = await setUp();
    const id = "builtin:piece/lower_third";
    await maya.as.mutation(api.style.stylePreviews.make, { organizationId: team, id });
    expect(
      await ines.as.query(api.style.stylePreviews.latest, { organizationId: team, id }),
    ).toMatchObject({ status: "working", sourceName: "Talk.mp4" });
    await settled(t);

    const cut = sent.find((one) => one.url.endsWith("/v1/ffmpeg/compose"))!;
    const input = (cut.body.inputs as { file_url: string; options: unknown[] }[])[0];
    expect(input.file_url).toBe(SIGNED);
    expect(input.options).toEqual([{ option: "-ss", argument: 12 }]);
    const draw = sent.find((one) => one.url.endsWith("/v1/video/motion"))!;
    expect(draw.body).toMatchObject({
      video_url: CUT,
      pieces: [{ type: "lower_third", title: "Ana Silva", subtitle: "Host" }],
    });
    // Everyone on the team sees the finished preview.
    expect(
      await ines.as.query(api.style.stylePreviews.latest, { organizationId: team, id }),
    ).toMatchObject({ status: "ready", videoUrl: DRAWN, error: null });
  });

  test("a sound is mixed over the cut, and a camera move moves it", async () => {
    const sent = fakeToolkit();
    const { t, team, ines } = await setUp();
    await ines.as.mutation(api.style.stylePreviews.make, {
      organizationId: team,
      id: "builtin:sound/pop",
    });
    await ines.as.mutation(api.style.stylePreviews.make, {
      organizationId: team,
      id: "builtin:camera_move/punch",
    });
    await settled(t);
    const draws = sent.filter((one) => one.url.endsWith("/v1/video/motion")).map((one) => one.body);
    expect(draws).toContainEqual(expect.objectContaining({ sounds: [{ sound: "pop", at: 0.6 }] }));
    expect(draws).toContainEqual(
      expect.objectContaining({ zooms: [expect.objectContaining({ style: "punch", start: 0.6 })] }),
    );
  });

  test("say why when the toolkit could not draw it", async () => {
    fakeToolkit({ drawFails: true });
    const { t, team, ines } = await setUp();
    const id = "builtin:piece/keyword";
    await ines.as.mutation(api.style.stylePreviews.make, { organizationId: team, id });
    await settled(t);
    const shown = await ines.as.query(api.style.stylePreviews.latest, { organizationId: team, id });
    expect(shown?.status).toBe("failed");
    expect(shown?.error).toContain("could not draw the effect");
  });

  test("refuse effects that need pictures, a team with no video, and people outside the team", async () => {
    fakeToolkit();
    const { team, ines, outsider } = await setUp();
    await expect(
      ines.as.mutation(api.style.stylePreviews.make, {
        organizationId: team,
        id: "builtin:piece/wall",
      }),
    ).rejects.toThrow("needs pictures of yours");
    await expect(
      ines.as.mutation(api.style.stylePreviews.make, {
        organizationId: team,
        id: "builtin:caption_look/highlight",
      }),
    ).rejects.toThrow("not ready yet");
    await expect(
      outsider.as.mutation(api.style.stylePreviews.make, {
        organizationId: team,
        id: "builtin:sound/pop",
      }),
    ).rejects.toThrow();

    const empty = await setUp({ upload: false });
    await expect(
      empty.ines.as.mutation(api.style.stylePreviews.make, {
        organizationId: empty.team,
        id: "builtin:sound/pop",
      }),
    ).rejects.toThrow("Upload a video first");
  });
});
