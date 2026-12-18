import { vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

/**
 * Shared setup for the B-Roll tests. Not a function module: the dotted name keeps it
 * out of deploys.
 */

const TOOLKIT = "https://toolkit.example";
export const AGENT_URL = "https://agent.example";
export const FILE = "https://files.example/uploads/story.mp4?X-Amz-Signature=first";
const WORDS_FILE = "https://files.example/out/story-words.json";
export const TRUCK_CLIP = "https://files.example/library/truck.mp4";
export const BEACH_CLIP = "https://files.example/library/beach.mp4";
export const PIXABAY_CLIP = "https://cdn.pixabay.com/video/2024/01/01/1234-coffee_large.mp4";
export const PIXABAY_STILL = "https://cdn.pixabay.com/video/2024/01/01/1234-coffee_large.jpg";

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

export const SENTENCES = [
  "Hello and welcome back everyone.",
  "Last summer I rebuilt an old truck in my garage.",
  "It took months of evenings and plenty of patience to finish.",
  "Every morning started with strong coffee before work.",
  "That is my whole story so thanks for watching.",
];
const SEGMENTS = segmentsOf(SENTENCES);

/**
 * A stand-in for the picture model: each plain word gets its own direction, so a phrase and
 * a picture match as closely as the words they share.
 */
const PLAIN = new Set(["a", "photo", "of", "the", "and", "in", "my"]);
function vectorOf(words: string): number[] {
  const vector = new Array<number>(512).fill(0);
  for (const word of words.toLowerCase().split(/[^a-z]+/)) {
    if (!word || PLAIN.has(word)) continue;
    let hash = 7;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) % 512;
    vector[hash] += 1;
  }
  const size = Math.hypot(...vector) || 1;
  return vector.map((x) => x / size);
}

type Sent = { url: string; body: Record<string, unknown> };
type FakeOptions = { agent?: unknown[]; pixabay?: unknown; cuts?: number[] | "fail" };
type Body = Record<string, unknown>;

const done = (response: unknown) =>
  new Response(JSON.stringify({ code: 200, response }), { status: 200 });
const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });

/** The picture model: a video's camera cuts, a library video's frames, or words and stills. */
function lookAnswer(body: Body, options: FakeOptions): Response {
  if (body.cuts) {
    // The video being covered: only its camera cuts.
    if (options.cuts === "fail") return new Response("boom", { status: 500 });
    return done({
      model: "clip-vit-b-32",
      media: { duration: 30, width: 1920, height: 1080, cuts: options.cuts ?? [] },
    });
  }
  if (body.media_url) {
    // A library video: its frames, each showing green hills and no face.
    return done({
      model: "clip-vit-b-32",
      media: {
        duration: 12,
        width: 1920,
        height: 1080,
        frames: [1, 5, 9].map((time) => ({ time, face: 0, vector: vectorOf("green hills") })),
      },
    });
  }
  const texts = (body.texts as string[] | undefined) ?? [];
  const pictures = (body.image_urls as string[] | undefined) ?? [];
  return done({
    model: "clip-vit-b-32",
    texts: texts.map((text) => ({ text, vector: vectorOf(text) })),
    // A still is named for what it shows.
    pictures: pictures.map((picture) => ({
      url: picture,
      vector: vectorOf(picture.includes("coffee") ? "coffee" : "nothing"),
    })),
  });
}

/** The toolkit's answers that need nothing from the test, by the end of the address. */
const TOOLKIT_ANSWERS: [string, () => Response][] = [
  [
    "/v1/media/metadata",
    () => done({ duration: 30, width: 1920, height: 1080, fps: 30, has_audio: true }),
  ],
  [
    "/v1/media/transcribe",
    () => done({ text: null, srt: null, segments: null, segments_url: WORDS_FILE }),
  ],
];

export function fakeServers(options: FakeOptions = {}) {
  const sent: Sent[] = [];
  let made = 0;
  let asked = 0;
  const answer = (url: string, body: Body): Response => {
    if (url === WORDS_FILE) return json(SEGMENTS);
    if (url.startsWith("https://pixabay.com/api/videos/"))
      return json(options.pixabay ?? { hits: [] });
    const fixed = TOOLKIT_ANSWERS.find(([end]) => url.endsWith(end));
    if (fixed) return fixed[1]();
    if (url.endsWith("/v1/media/look")) return lookAnswer(body, options);
    if (url.endsWith("/v1/ffmpeg/compose")) {
      made++;
      return done([{ file_url: `https://files.example/out/with-broll-${made}.mp4` }]);
    }
    if (url === `${AGENT_URL}/takewon/moments`) {
      const agent = options.agent ?? [];
      return json({ answer: agent[Math.min(asked++, Math.max(agent.length, 1) - 1)] });
    }
    return new Response("not found", { status: 404 });
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Body) : {};
      sent.push({ url, body });
      return answer(url, body);
    }),
  );
  return sent;
}

export async function settled(t: ReturnType<typeof backend>) {
  for (let second = 0; second < 60; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

type Node = { id: string; kind: string; stepId?: string; input: Record<string, unknown> };

export async function setUp(nodes: Node[]) {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  process.env.AGENT_URL = AGENT_URL;
  process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team], "owner");
  const sam = await addPerson(t, "Sam Lee", [team], "member");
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
    await ctx.db.insert("teamSettings", { organizationId: team, maxParallelJobs: 4 } as never);
    return await ctx.db.insert("automations", {
      organizationId: team,
      name: "Talking Head With B-Roll",
      enabled: true,
      trigger: { kind: "webhook" },
      nodes: nodes.map((node, index) => ({ ...node, position: { x: index * 300, y: 0 } })) as never,
      edges: nodes.slice(1).map((node, index) => ({
        id: `${nodes[index].id}>${node.id}`,
        source: nodes[index].id,
        target: node.id,
      })),
      hookToken: "token",
      nextRunAt: null,
      createdBy: maya.id,
      updatedAt: Date.now(),
    });
  });

  /** A video in the team's library that the picture model has already looked at. */
  const libraryVideo = (
    title: string,
    url: string,
    shows: string,
    extra: { broll?: "yes" | "no"; faces?: number; organizationId?: string } = {},
  ) =>
    t.run(async (ctx) => {
      const organizationId = extra.organizationId ?? team;
      const itemId = await ctx.db.insert("libraryItems", {
        organizationId,
        shortId: `V${title.length}`,
        kind: "video",
        source: "upload",
        title,
        url,
        tags: [],
        searchText: title,
        createdBy: null,
        details: { duration: 12, width: 1920, height: 1080 } as never,
        look: { status: "ready", brollLike: (extra.faces ?? 0) < 0.06, at: 0 },
        ...(extra.broll ? { broll: extra.broll } : {}),
      });
      for (const time of [2, 6, 10]) {
        await ctx.db.insert("libraryFrames", {
          organizationId,
          itemId,
          time,
          face: extra.faces ?? 0,
          vector: vectorOf(shows),
        });
      }
      return itemId;
    });

  const start = () =>
    t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(ctx, automation, "webhook", { file_url: FILE }, maya.id);
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
  const runOf = (runId: Id<"runs">) => maya.as.query(api.automations.runs.get, { runId });
  return { t, team, maya, sam, start, runOf, libraryVideo };
}

export const brollNode = (input: Record<string, unknown> = {}): Node => ({
  id: "broll",
  kind: "broll",
  input: { sources: "library", ...input },
});
