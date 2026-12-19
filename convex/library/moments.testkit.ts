import { vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";
import { startRun } from "../lib/runStart";

/**
 * Shared setup for the Best Moments tests. Not a function module: the dotted name keeps it
 * out of deploys.
 */

const TOOLKIT = "https://toolkit.example";
export const AGENT_URL = "https://agent.example";
export const FILE = "https://files.example/uploads/podcast.mp4?X-Amz-Signature=first";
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

export const SENTENCES = [
  "Welcome back to the show.",
  "Today we talk about pricing your creative work.",
  "Most creators charge far too little for what they do and it hurts them.",
  "Here is the one rule I follow every single time a client asks.",
  "Never quote a price on the first call because you do not know the job yet.",
  "Instead you ask what success looks like for them in six months.",
  "Thanks for listening and see you next week.",
];
export const SEGMENTS = segmentsOf(SENTENCES);

export type Sent = { url: string; body: Record<string, unknown> };

/** What the stand-in toolkit answers to /v1/video/screens: frames, or a refusal when null. */
export const screens: {
  answer: { every: number; frames: { time: number; kind: string }[] } | null;
} = { answer: null };

/** Where a /v1/ffmpeg/compose request starts its clip, from its -ss option. */
function clipStart(body: Record<string, unknown>): number {
  const inputs = body.inputs as { options?: { option: string; argument?: unknown }[] }[];
  const seek = inputs?.[0]?.options?.find((one) => one.option === "-ss");
  return Number(seek?.argument ?? 0);
}

export const clipUrl = (start: number) => `https://files.example/out/moment-at-${start}.mp4`;

/**
 * A stand-in toolkit that answers each job straight away, and a stand-in agent server
 * whose answers come from `answer` in turn, one per question.
 */
export function fakeServers(
  answers: unknown[],
  batches?: (path: string, body: Record<string, unknown>) => Response,
) {
  const sent: Sent[] = [];
  let asked = 0;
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
      if (url.endsWith("/v1/video/screens")) {
        return screens.answer
          ? done(screens.answer)
          : new Response(JSON.stringify({ code: 400, message: "No picture" }), { status: 400 });
      }
      if (url.endsWith("/v1/media/transcribe")) {
        return done({ text: null, srt: null, segments: null, segments_url: WORDS_FILE });
      }
      if (url.endsWith("/v1/ffmpeg/compose")) {
        // Named by where the clip starts, so the name does not depend on which job is sent first.
        return done([{ file_url: clipUrl(clipStart(body)) }]);
      }
      if (url.startsWith(`${AGENT_URL}/takewon/moments/batch`)) {
        return batches
          ? batches(url.slice(AGENT_URL.length), body)
          : new Response(JSON.stringify({ error: "cannot batch" }), { status: 409 });
      }
      if (url === `${AGENT_URL}/takewon/moments`) {
        const answer = answers[Math.min(asked++, answers.length - 1)];
        return new Response(JSON.stringify(typeof answer === "string" ? { answer } : answer), {
          status: 200,
        });
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return sent;
}

/**
 * Lets the scheduled work play out a second at a time, so each job is sent long before the
 * time it would be given up on, as on a real deployment.
 */
export async function settled(t: ReturnType<typeof backend>, seconds = 60) {
  for (let second = 0; second < seconds; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

export type Node = { id: string; kind: string; stepId?: string; input: Record<string, unknown> };

export async function setUp(nodes: Node[], agent = true) {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  if (agent) {
    process.env.AGENT_URL = AGENT_URL;
    process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  }
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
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
      agent: { model: null, houseRules: "Never all capitals.", platforms: [] },
    } as never);
    return await ctx.db.insert("automations", {
      organizationId: team,
      name: "Podcast clips",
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
  // A run a person started, or with `byTrigger`, one nobody is watching.
  const start = (file = FILE, byTrigger = false) =>
    t.run(async (ctx) => {
      const automation = (await ctx.db.get(automationId))!;
      const started = await startRun(
        ctx,
        automation,
        "webhook",
        { file_url: file },
        byTrigger ? null : maya.id,
      );
      if (!started.ok) throw new Error(started.message);
      return started.runId;
    });
  const runOf = (runId: Id<"runs">) => maya.as.query(api.automations.runs.get, { runId });
  return { t, team, maya, start, runOf };
}

export const momentsNode = (input: Record<string, unknown> = {}): Node => ({
  id: "moments",
  kind: "moments",
  input: { platform: "TikTok", count: 2, minSeconds: 3, maxSeconds: 30, ...input },
});

export const answerWith = (...quotes: string[]) =>
  JSON.stringify({
    moments: quotes.map((quote, index) => ({ quote, title: `Moment ${index + 1}`, why: "Lands." })),
  });
