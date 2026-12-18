import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";

import { carouselSettings } from "./carousels";
import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

/**
 * Carousels: the Carousel From A Video step (the AI writes slides from what was said, each
 * checked against the transcript, then the toolkit draws them in the brand), the carousel
 * shown together in the library, Edit Slides drawing it again, and carousels drawn from
 * slides written as text for the agent and MCP clients.
 */

const TOOLKIT = "https://toolkit.example";
const AGENT_URL = "https://agent.example";
const FILE = "https://files.example/uploads/podcast.mp4?X-Amz-Signature=first";
const WORDS_FILE = "https://files.example/out/podcast-words.json";

/** Sentences said one after another: each word 0.4 s with a 0.1 s gap, 0.5 s between sentences. */
function segmentsOf(sentences: string[]) {
  let at = 1;
  return sentences.map((sentence, id) => {
    const words = sentence.split(" ").map((word) => {
      const spoken = { word: ` ${word}`, start: at, end: at + 0.4, probability: 0.9 };
      at += 0.5;
      return spoken;
    });
    at += 0.5;
    return { id, start: words[0].start, end: words[words.length - 1].end, text: sentence, words };
  });
}

const SENTENCES = [
  "Welcome back to the show.",
  "Most creators charge far too little for what they do.",
  "About 70 percent of the people I coach raise their prices within a year.",
  "Never quote a price on the first call.",
  "Ask what success looks like for them in six months.",
  "Thanks for listening.",
];
const SEGMENTS = segmentsOf(SENTENCES);
const startOf = (sentence: number) => SEGMENTS[sentence]!.start;

type Sent = { url: string; body: Record<string, unknown> };

/** A carousel's files as the toolkit names them: after the job, one per slide, then PDF and zip. */
function drawnFiles(body: Record<string, unknown>) {
  const id = String(body.id ?? "job");
  const slides = (body.slides as unknown[]).map(
    (_, at) => `https://files.example/out/${id}_slide-${String(at + 1).padStart(2, "0")}.png`,
  );
  return {
    slides,
    pdf_url: `https://files.example/out/${id}_carousel.pdf`,
    zip_url: `https://files.example/out/${id}_slides.zip`,
    count: slides.length,
  };
}

/** A stand-in toolkit that answers each job straight away, and a stand-in agent server. */
function fakeServers(answer: unknown, carousel: "ok" | "refuse" = "ok") {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sent.push({ url, body });
      const done = (response: unknown) =>
        new Response(JSON.stringify({ code: 200, response }), { status: 200 });
      if (url === WORDS_FILE) return new Response(JSON.stringify(SEGMENTS), { status: 200 });
      if (url.endsWith("/v1/media/metadata")) {
        return done({ duration: 40, width: 1920, height: 1080, fps: 30, has_audio: true });
      }
      if (url.endsWith("/v1/media/transcribe")) {
        return done({ text: null, srt: null, segments: null, segments_url: WORDS_FILE });
      }
      if (url.endsWith("/v1/video/thumbnail")) {
        return done({ thumbnail_url: `https://files.example/out/frame-at-${body.second}.jpg` });
      }
      if (url.endsWith("/v1/image/carousel")) {
        return carousel === "ok"
          ? done(drawnFiles(body))
          : new Response(
              JSON.stringify({ code: 400, message: "Slide 2 is a list with no points." }),
              {
                status: 400,
              },
            );
      }
      if (url.startsWith(`${AGENT_URL}/takewon/moments/batch`)) {
        return new Response(JSON.stringify({ error: "cannot batch" }), { status: 409 });
      }
      if (url === `${AGENT_URL}/takewon/moments`) {
        return new Response(JSON.stringify({ answer: JSON.stringify(answer) }), { status: 200 });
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
  delete process.env.AGENT_URL;
  delete process.env.MASTRA_JWT_SECRET;
});

async function settled(t: ReturnType<typeof backend>, seconds = 60) {
  for (let second = 0; second < seconds; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

async function setUp(input: Record<string, unknown> = {}) {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  process.env.AGENT_URL = AGENT_URL;
  process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const otherTeam = await addTeam(t, "Other Team");
  const other = await addPerson(t, "Someone Else", [otherTeam]);
  const automationId = await t.run(async (ctx) => {
    await ctx.db.insert("toolkitConnections", {
      organizationId: team,
      baseUrl: TOOLKIT,
      apiKeyCipher,
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      createdBy: maya.id,
    });
    await ctx.db.insert("teamSettings", {
      organizationId: team,
      maxParallelJobs: 4,
      agent: { model: null, houseRules: "", platforms: [] },
    } as never);
    await ctx.db.insert("brandKits", {
      organizationId: team,
      kit: {
        colors: { primary: "#1d4ed8" },
        fonts: { heading: "The Bold Font" },
        logos: { full: "https://files.example/logo.png" },
      },
      updatedAt: 0,
      updatedBy: "test",
    });
    return await ctx.db.insert("automations", {
      organizationId: team,
      name: "Podcast carousels",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: [
        {
          id: "carousel",
          kind: "carousel",
          input: { count: 5, handle: "@mayaortiz", name: "Maya Ortiz", ...input },
          position: { x: 0, y: 0 },
        },
      ] as never,
      edges: [],
      hookToken: "token",
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    });
  });
  const start = () =>
    t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(ctx, automation, "webhook", { file_url: FILE }, maya.id);
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
  const runOf = (runId: Id<"runs">) => maya.as.query(api.automations.runs.get, { runId });
  return { t, team, maya, other, otherTeam, start, runOf };
}

const ANSWER = {
  hook: {
    title: "Stop undercharging",
    body: "Swipe for the rule",
    said: "Most creators charge far too little",
  },
  slides: [
    {
      kind: "number",
      number: "70%",
      title: "raise their prices within a year",
      said: "About 70 percent of the people I coach raise their prices",
    },
    // Never said: left out.
    { kind: "point", title: "Double it", said: "always double your first number" },
    {
      kind: "quote",
      title: "Never quote a price on the first call.",
      said: "Never quote a price on the first call.",
    },
    {
      kind: "point",
      title: "Ask about success first",
      said: "Ask what success looks like for them in six months.",
    },
  ],
};

const carouselSent = (sent: Sent[]) => sent.filter((one) => one.url.endsWith("/v1/image/carousel"));

describe("Carousel From A Video", () => {
  test("writes slides from what was said, checks each one and draws it in the brand", async () => {
    const sent = fakeServers(ANSWER);
    const { t, team, maya, start, runOf } = await setUp();
    const runId = await start();
    await settled(t);

    const run = (await runOf(runId))!;
    expect(run.status).toBe("done");
    const step = run.steps.find((one) => one.nodeId === "carousel")!;
    expect(step.pickNote).toBe(
      "1 slide was left out: its words were not in the transcript word for word.",
    );

    // The model was asked for the slides between the hook and the last slide.
    const question = sent.find((one) => one.url === `${AGENT_URL}/takewon/moments`)!;
    expect(question.body).toMatchObject({ kind: "carousel", settings: { slides: 4 } });

    // One carousel: the hook, the slides that held up, then the last slide, in the brand.
    const [drawn] = carouselSent(sent);
    expect(drawn!.body).toMatchObject({
      layout: "headline",
      size: "4:5",
      formats: ["png", "pdf", "zip"],
      brand: {
        primary: "#1D4ED8",
        heading_font: "The Bold Font",
        logo: "https://files.example/logo.png",
        handle: "@mayaortiz",
        name: "Maya Ortiz",
      },
      slides: [
        { kind: "hook", title: "Stop undercharging", body: "Swipe for the rule" },
        { kind: "number", number: "70%", title: "raise their prices within a year" },
        { kind: "quote", title: "Never quote a price on the first call.", who: "Maya Ortiz" },
        { kind: "point", title: "Ask about success first" },
        { kind: "cta", title: "Follow for more", body: "@mayaortiz" },
      ],
    });
    expect(step.outputs).toHaveLength(7);

    // Kept in the library, its slides, PDF and zip are one carousel.
    await t.mutation(internal.library.libraryJobs.addFinished, { runId, kept: [] });
    const items = await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .collect(),
    );
    expect(items).toHaveLength(7);
    const firstSlide = items.find((item) => item.carousel?.page === 1)!;
    const shown = (await maya.as.query(api.style.carousels.forItem, { itemId: firstSlide._id }))!;
    expect(shown.slides).toHaveLength(5);
    expect(shown.pdf?.kind).toBe("other");
    expect(shown.zip).not.toBeNull();
    expect(shown.page).toBe(1);
    expect(shown.layout).toBe("headline");
    // The slides as text, for Edit Slides.
    expect(shown.text).toContain("Number: 70%");
    expect(shown.text).toContain("CTA: Follow for more");
    expect(
      (await maya.as.query(api.library.library.get, { itemId: firstSlide._id }))?.inCarousel,
    ).toBe(true);
  });

  test("for a layout with a picture, takes a frame from the video where each slide was said", async () => {
    const sent = fakeServers(ANSWER);
    const { t, start, runOf } = await setUp({ layout: "full-bleed" });
    const runId = await start();
    await settled(t);
    expect((await runOf(runId))!.status).toBe("done");

    // Each frame is its own job, so they can be asked for in any order.
    const frames = sent.filter((one) => one.url.endsWith("/v1/video/thumbnail"));
    const seconds = frames.map((one) => one.body.second as number).sort((a, b) => a - b);
    expect(seconds).toEqual([
      startOf(1) + 0.4,
      startOf(2) + 0.4,
      startOf(3) + 0.4,
      startOf(4) + 0.4,
    ]);
    const [drawn] = carouselSent(sent);
    const slides = drawn!.body.slides as { kind: string; image?: string }[];
    expect(slides[0]!.image).toBe(`https://files.example/out/frame-at-${startOf(1) + 0.4}.jpg`);
    // The last slide was never said, so it has no frame.
    expect(slides.at(-1)).not.toHaveProperty("image");
  });

  test("opens with the first point that holds up when the hook cannot be found", async () => {
    const sent = fakeServers({ ...ANSWER, hook: { title: "Hi", said: "words nobody said" } });
    const { t, start, runOf } = await setUp();
    const runId = await start();
    await settled(t);
    expect((await runOf(runId))!.status).toBe("done");
    const [drawn] = carouselSent(sent);
    expect(drawn!.body.slides).toMatchObject([
      { kind: "hook", title: "Ask about success first" },
      { kind: "number", number: "70%" },
      { kind: "quote" },
      { kind: "cta" },
    ]);
  });

  test("an answer that makes no carousel is not kept, so running again asks anew", async () => {
    const unsaid = { kind: "point", title: "Nothing", said: "words nobody said at all" };
    const sent = fakeServers({
      hook: { title: "Hi", said: "words nobody said" },
      slides: [unsaid],
    });
    const { t, team, start, runOf } = await setUp();
    const first = await start();
    await settled(t);
    const run = (await runOf(first))!;
    expect(run.status).toBe("failed");
    expect(run.steps[0]!.error).toMatch(/No opening slide could be matched/);
    expect(carouselSent(sent)).toHaveLength(0);
    const kept = await t.run((ctx) =>
      ctx.db
        .query("pickAnswers")
        .filter((q) => q.eq(q.field("organizationId"), team))
        .collect(),
    );
    expect(kept).toHaveLength(0);

    const asked = () => sent.filter((one) => one.url === `${AGENT_URL}/takewon/moments`).length;
    expect(asked()).toBe(1);
    await start();
    await settled(t);
    expect(asked()).toBe(2);
  });

  test("an answer that made a carousel is kept, so running again costs nothing", async () => {
    const sent = fakeServers(ANSWER);
    const { t, start } = await setUp();
    await start();
    await settled(t);
    await start();
    await settled(t);
    expect(sent.filter((one) => one.url === `${AGENT_URL}/takewon/moments`)).toHaveLength(1);
  });
});

describe("carousels outside a run", () => {
  test("Edit Slides draws it again beside the old one, with the same brand", async () => {
    const sent = fakeServers(ANSWER);
    const { t, maya, start } = await setUp();
    const runId = await start();
    await settled(t);
    await t.mutation(internal.library.libraryJobs.addFinished, { runId, kept: [] });
    const slide = (
      await t.run((ctx) =>
        ctx.db
          .query("libraryItems")
          .withIndex("by_run", (q) => q.eq("runId", runId))
          .collect(),
      )
    ).find((item) => item.carousel?.page === 2)!;

    await expect(
      maya.as.mutation(api.style.carousels.redraw, {
        itemId: slide._id,
        slides: "List: Nothing in it",
        layout: "magazine",
        size: "1:1",
      }),
    ).rejects.toThrow(/list with no points/);

    const jobId = await maya.as.mutation(api.style.carousels.redraw, {
      itemId: slide._id,
      slides: "Hook: Charge more\n\nNever quote on the first call\n\nCTA: Follow",
      layout: "magazine",
      size: "1:1",
    });
    expect(await maya.as.query(api.style.carousels.progress, { jobId })).toEqual({
      status: "drawing",
    });
    await settled(t, 20);
    const drawn = carouselSent(sent).at(-1)!;
    expect(drawn.body).toMatchObject({
      layout: "magazine",
      size: "1:1",
      brand: { primary: "#1D4ED8", handle: "@mayaortiz" },
      slides: [{ kind: "hook" }, { kind: "point" }, { kind: "cta" }],
    });

    const progress = await maya.as.query(api.style.carousels.progress, { jobId });
    expect(progress).toMatchObject({ status: "done" });
    const made = await t.run((ctx) =>
      ctx.db
        .query("libraryItems")
        .withIndex("by_carousel", (q) => q.eq("carousel.jobId", jobId))
        .collect(),
    );
    expect(made.map((item) => item.carousel!.page).sort()).toEqual([-1, 0, 1, 2, 3]);
    expect(made.find((item) => item.carousel!.page === 1)?.title).toMatch(/carousel slide 1$/);
    // The old carousel stays.
    expect(await t.run((ctx) => ctx.db.get(slide._id))).not.toBeNull();
    // Drawn again, it starts from the new words.
    const again = await maya.as.query(api.style.carousels.forItem, { itemId: made[0]!._id });
    expect(again?.text).toContain("Hook: Charge more");
    expect(again?.layout).toBe("magazine");
    expect(again?.size).toBe("1:1");
  });

  test("draws one from text for the agent, from a file, and says why when the toolkit refuses", async () => {
    const sent = fakeServers(ANSWER, "refuse");
    const { t, team, maya, other, otherTeam } = await setUp();
    const episodeId = await t.run((ctx) =>
      ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V1",
        kind: "video",
        source: "upload",
        title: "Episode 4",
        searchText: "V1 Episode 4",
        tags: [],
        createdBy: maya.id,
      }),
    );
    await expect(
      maya.as.mutation(api.style.carousels.makeFromText, {
        organizationId: team,
        slides: "Hook: Hi\n\nCTA: Bye",
        fromItemId: "not-an-id",
      }),
    ).rejects.toThrow(/not in the team's library/);
    await expect(
      other.as.mutation(api.style.carousels.makeFromText, {
        organizationId: otherTeam,
        slides: "Hook: Hi",
        fromItemId: episodeId,
      }),
    ).rejects.toThrow(/not in the team's library/);

    const { jobId } = await maya.as.mutation(api.style.carousels.makeFromText, {
      organizationId: team,
      slides: "Hook: Hi\n\nList: Two\n- a\n- b\n\nCTA: Bye",
      handle: " @maya ",
      fromItemId: episodeId,
    });
    await settled(t, 20);
    expect(carouselSent(sent).at(-1)!.body).toMatchObject({
      brand: { primary: "#1D4ED8", handle: "@maya" },
    });
    const progress = await maya.as.query(api.style.carousels.progress, { jobId });
    expect(progress).toMatchObject({ status: "failed" });
    // Someone on another team cannot see it.
    await expect(other.as.query(api.style.carousels.progress, { jobId })).rejects.toThrow();
    await expect(
      t.mutation(internal.style.carousels.progressAs, {
        organizationId: otherTeam,
        userId: other.id,
        jobId,
      }),
    ).rejects.toThrow(/no such carousel/);
  });

  test("an ordinary file is not a carousel", async () => {
    fakeServers(ANSWER);
    const { t, team, maya, other } = await setUp();
    const itemId = await t.run((ctx) =>
      ctx.db.insert("libraryItems", {
        organizationId: team,
        shortId: "V2",
        kind: "video",
        source: "upload",
        title: "Episode 5",
        searchText: "V2 Episode 5",
        tags: [],
        createdBy: maya.id,
      }),
    );
    expect(await maya.as.query(api.style.carousels.forItem, { itemId })).toBeNull();
    expect((await maya.as.query(api.library.library.get, { itemId }))?.inCarousel).toBe(false);
    await expect(
      other.as.mutation(api.style.carousels.redraw, {
        itemId,
        slides: "Hook: Hi",
        layout: "headline",
        size: "4:5",
      }),
    ).rejects.toThrow(/no longer in the library/);
  });
});

describe("carouselSettings", () => {
  test("fills the look in and takes the brand's colour, font and logo", () => {
    expect(
      carouselSettings({ slides: "A" }, { color: "#f00", font: "Inter", logo: "l.png", x: 1 }),
    ).toEqual({
      slides: "A",
      layout: "headline",
      size: "4:5",
      primary: "#f00",
      heading_font: "Inter",
      logo: "l.png",
    });
  });

  test("trims the handle and name, and leaves out blank ones", () => {
    const long = "x".repeat(70);
    expect(
      carouselSettings({ slides: "A", size: "1:1", handle: " @me ", name: `  ${long}` }, {}),
    ).toEqual({
      slides: "A",
      layout: "headline",
      size: "1:1",
      handle: "@me",
      name: "x".repeat(60),
    });
    expect(carouselSettings({ slides: "A", handle: "  ", name: "" }, {})).toEqual({
      slides: "A",
      layout: "headline",
      size: "4:5",
    });
  });
});
