import { measureSize } from "@takewon/automation-core";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import {
  AGENT_URL,
  SHEET,
  SAMPLE,
  CLIP,
  SPOT_PIXELS,
  LOOK_ANSWER,
  spotPixels,
  fakeServers,
  settled,
  setUp,
} from "./looks.testkit";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

describe("copying a look from a sample", () => {
  test("takes a sheet of frames and the cuts, asks the model once, and waits to be saved", async () => {
    const sent = fakeServers();
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    let shown = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(shown.study).toMatchObject({ status: "working", sourceName: "Cafe sample.mp4" });
    await settled(t);

    // The sheet and the 24fps proxy are both compose calls, and they can finish in either order.
    const sheet = sent.find(
      (one) =>
        one.url.endsWith("/v1/ffmpeg/compose") &&
        JSON.stringify(one.body.filters).includes("tile="),
    )!;
    expect((sheet.body.inputs as { file_url: string }[])[0].file_url).toBe(SAMPLE);
    expect(JSON.stringify(sheet.body.filters)).toContain("scale=360:-2,tile=3x2");
    const asked = sent.filter((one) => one.url === `${AGENT_URL}/takewon/look`);
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({
      sheet: SHEET,
      name: "Cafe sample.mp4",
      width: 1080,
      height: 1920,
      duration: 30,
      shotSeconds: 3,
      organizationId: team,
    });

    shown = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(shown.study).toMatchObject({
      status: "ready",
      sheetUrl: SHEET,
      summary:
        "Vertical, a blurred copy behind, punchier, more vivid, warmer, a new shot every 3 seconds",
    });
    expect(shown.study?.proposal?.captions).toMatchObject({
      position: "middle_center",
      word_color: "#22DD88",
    });
  });

  test("sends the small copy, and measures the caption's colours where the model saw it", async () => {
    const answer = JSON.parse(LOOK_ANSWER) as { captions: Record<string, unknown> };
    answer.captions = {
      ...answer.captions,
      font: "serif",
      box: true,
      box_color: "#004400",
      dimmed: true,
      at: 4.5,
      box_2d: [677, 278, 734, 722],
    };
    const spot = { at: 4.5, box: [677, 278, 734, 722] as [number, number, number, number] };
    const size = measureSize(spot, 1080, 1920);
    const sent = fakeServers(
      { answer: JSON.stringify(answer) },
      false,
      spotPixels(size.width, size.height),
    );
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);

    const asked = sent.filter((one) => one.url === `${AGENT_URL}/takewon/look`);
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({ sheet: SHEET, video: CLIP });
    const crop = sent.find((one) => JSON.stringify(one.body).includes("rawvideo"))!;
    expect(JSON.stringify(crop.body)).toContain('"argument":4.5');
    expect((crop.body.inputs as { file_url: string }[])[0].file_url).toBe(SAMPLE);
    expect(sent.some((one) => one.url === SPOT_PIXELS)).toBe(true);

    const shown = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(shown.study?.status).toBe("ready");
    expect(shown.study?.proposal?.captions).toMatchObject({
      font_family: "Libre Baskerville",
      box: true,
      box_color: "#20372B",
      style: "highlight",
      line_color: "#6E8073",
      word_color: "#D9E3DD",
    });
  });

  test("a caption spot that cannot be cropped still shows the look, in the model's colours", async () => {
    const answer = JSON.parse(LOOK_ANSWER) as { captions: Record<string, unknown> };
    answer.captions = { ...answer.captions, frame: 2, box_2d: [600, 100, 700, 900] };
    fakeServers({ answer: JSON.stringify(answer) });
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    const shown = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(shown.study?.status).toBe("ready");
    expect(shown.study?.proposal?.captions).toMatchObject({ word_color: "#22DD88" });
  });

  test("saving names the look and keeps its captions as a caption style for its shape", async () => {
    fakeServers();
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    const { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
    await ines.as.mutation(api.style.looks.save, {
      organizationId: team,
      studyId: study!._id,
      name: " Cafe Reels ",
      captionsForShape: true,
    });

    const shown = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(shown.study).toBeNull();
    expect(shown.looks).toHaveLength(1);
    expect(shown.looks[0]).toMatchObject({
      name: "Cafe Reels",
      captionStyle: "Cafe Reels",
      shotSeconds: 3,
      sourceName: "Cafe sample.mp4",
      frame: { shape: "vertical", fill: "blur", contrast: 1.2, saturation: 1.3, warmth: 0.4 },
    });
    const captions = await t.run(
      async (ctx) => (await ctx.db.query("teamSettings").first())?.captions,
    );
    expect(captions?.styles.map((style) => style.name)).toEqual(["Cafe Reels"]);
    expect(captions?.byShape).toEqual({ vertical: "Cafe Reels" });

    await expect(
      ines.as.mutation(api.style.looks.save, {
        organizationId: team,
        studyId: study!._id,
        name: "Again",
      }),
    ).rejects.toThrow("This study is no longer waiting to be saved.");
  });

  test("copies the whole edit as a draft edit style when asked, using the look's captions", async () => {
    const answer = JSON.parse(LOOK_ANSWER) as Record<string, unknown>;
    answer.plays = {
      graphics: "many",
      graphics_style: "big-word",
      behind: false,
      punch_ins: true,
      broll: "some",
      music: true,
      sounds: "light",
    };
    const sent = fakeServers({ answer: JSON.stringify(answer) });
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    const asked = sent.find((one) => one.url === `${AGENT_URL}/takewon/look`)!;
    expect(asked.body.styles).toContainEqual({
      id: "big-word",
      name: "Big Word",
      bestFor: "Challenges, entertainment and hooks",
    });
    const { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
    const saved = await ines.as.mutation(api.style.looks.save, {
      organizationId: team,
      studyId: study!._id,
      name: "Cafe Reels",
      editStyle: true,
    });
    expect(saved.editStyleId).toMatch(/^saved:/);
    const entry = await ines.as.query(api.style.styleLibrary.get, {
      organizationId: team,
      id: saved.editStyleId!,
    });
    expect(entry).toMatchObject({
      kind: "edit_style",
      name: "Cafe Reels",
      status: "draft",
      summary:
        "Copied from Cafe sample.mp4: tight cuts, Cafe Reels captions, Big Word graphics on most lines, some B-Roll, a music bed.",
    });
    const items = (entry!.body as { items: { role: string; settings?: unknown; ref?: string }[] })
      .items;
    expect(items.find((item) => item.role === "captions")?.settings).toEqual({
      captionStyle: "Cafe Reels",
    });
    expect(items.find((item) => item.role === "grade")?.settings).toMatchObject({
      contrast: 1.2,
      warmth: 0.4,
    });

    // Without asking, only the look is saved.
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    const again = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(
      (
        await ines.as.mutation(api.style.looks.save, {
          organizationId: team,
          studyId: again.study!._id,
          name: "Cafe Two",
        })
      ).editStyleId,
    ).toBeNull();
  });

  test("a second look with a taken name is refused, and removing a look keeps its captions", async () => {
    fakeServers();
    const { t, team, ines, uploadId } = await setUp();
    for (const name of ["Cafe Reels", "cafe reels"]) {
      await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
      await settled(t);
      const { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
      const saving = ines.as.mutation(api.style.looks.save, {
        organizationId: team,
        studyId: study!._id,
        name,
      });
      if (name === "Cafe Reels") await saving;
      else await expect(saving).rejects.toThrow("There is already a look called");
    }
    const { looks } = await ines.as.query(api.style.looks.list, { organizationId: team });
    await ines.as.mutation(api.style.looks.remove, { organizationId: team, lookId: looks[0]._id });
    expect((await ines.as.query(api.style.looks.list, { organizationId: team })).looks).toEqual([]);
    const styles = await t.run(
      async (ctx) => (await ctx.db.query("teamSettings").first())?.captions?.styles,
    );
    expect(styles?.map((style) => style.name)).toEqual(["Cafe Reels"]);
  });

  test("says plainly when the frames cannot be taken, and never asks the model", async () => {
    const sent = fakeServers(undefined, true);
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    const { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(study?.status).toBe("failed");
    expect(study?.error).toMatch(
      /^The toolkit could not take frames from the video: The toolkit refused the job/,
    );
    expect(sent.some((one) => one.url.startsWith(AGENT_URL))).toBe(false);
  });

  test("waits for a busy toolkit and sends the frames and cuts again, keeping the pace", async () => {
    const sent = fakeServers();
    const toolkit = globalThis.fetch;
    // The toolkit is busy (503) for the first frames and the first cuts it is asked for.
    const busyFor = new Set(["/v1/ffmpeg/compose", "/v1/media/look"]);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = [...busyFor].find((one) => String(input).endsWith(one));
      if (path) {
        busyFor.delete(path);
        return new Response("busy", { status: 503 });
      }
      return toolkit(input, init);
    });
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    let { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(study?.status).toBe("working");
    // The first part is sent again after a minute, the second after four.
    await settled(t, 6 * 60);
    ({ study } = await ines.as.query(api.style.looks.list, { organizationId: team }));
    expect(study).toMatchObject({ status: "ready", sheetUrl: SHEET });
    const asked = sent.filter((one) => one.url === `${AGENT_URL}/takewon/look`);
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({ shotSeconds: 3 });
  });

  test("ends with the toolkit's words once the frames fail every time it is busy", async () => {
    fakeServers();
    vi.stubGlobal("fetch", async () => new Response("busy", { status: 503 }));
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    // 1 + 4 + 16 minutes of waiting, and a little more.
    await settled(t, 22 * 60);
    const { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(study?.status).toBe("failed");
    expect(study?.error).toMatch(/^The toolkit could not take frames from the video/);
  });

  test("says plainly when the agent's answer cannot be read", async () => {
    fakeServers({ answer: "I could not tell." });
    const { t, team, ines, uploadId } = await setUp();
    await ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId });
    await settled(t);
    const { study } = await ines.as.query(api.style.looks.list, { organizationId: team });
    expect(study).toMatchObject({
      status: "failed",
      error: "The agent's answer could not be read. Study the video again.",
    });
  });

  test("only owners and admins can study, save or remove, and only videos are studied", async () => {
    fakeServers();
    const { t, team, maya, ines, uploadId } = await setUp();
    await expect(
      maya.as.mutation(api.style.looks.study, { organizationId: team, uploadId }),
    ).rejects.toThrow("Only a team owner or admin can do this.");
    const audio = await t.run(async (ctx) =>
      ctx.db.insert("uploads", {
        organizationId: team,
        key: "uploads/x/voice.mp3",
        fileName: "voice.mp3",
        contentType: "audio/mpeg",
        size: 10,
        status: "ready",
        createdBy: ines.id,
        details: { duration: 10, hasVideo: false },
      }),
    );
    await expect(
      ines.as.mutation(api.style.looks.study, { organizationId: team, uploadId: audio }),
    ).rejects.toThrow("Pick a video. A look is copied from moving pictures.");
  });
});
