import { vi } from "vitest";
import { encryptSecret } from "../lib/crypto";
import { addPerson, addTeam, backend } from "../test.setup";

/**
 * Shared setup for the saved look tests. Not a function module: the dotted name keeps it
 * out of deploys.
 */

const TOOLKIT = "https://toolkit.example";
export const AGENT_URL = "https://agent.example";
export const SHEET = "https://files.example/out/sheet.png";
export const SAMPLE = "https://files.example/signed/cafe-sample.mp4";
export const CLIP = "https://files.example/out/small-copy.mp4";
export const SPOT_PIXELS = "https://files.example/out/spot.raw";

export const LOOK_ANSWER = JSON.stringify({
  fill: "blur",
  brightness: 0,
  contrast: 1.2,
  saturation: 1.3,
  warmth: 0.4,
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
  notes: "Warm and punchy, over a blurred copy of itself.",
});

type Sent = { url: string; body: Record<string, unknown> };

/** A caption crop as raw pixels: a dark green box, a light word and dimmer words. */
export function spotPixels(width: number, height: number) {
  const bytes = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const stroke = y > 3 && y < height - 4 && x % 5 < 2;
      const colour = !stroke
        ? [0x20, 0x37, 0x2b]
        : x < width * 0.3
          ? [0xd9, 0xe3, 0xdd]
          : [0x6e, 0x80, 0x73];
      bytes.set(colour, (y * width + x) * 3);
    }
  }
  return bytes;
}

/** A stand-in toolkit that answers each job at once, and a stand-in agent server. */
export function fakeServers(
  answer: unknown = { answer: LOOK_ANSWER },
  sheetFails = false,
  pixels: Uint8Array | null = null,
) {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sent.push({ url, body });
      const done = (response: unknown) =>
        new Response(JSON.stringify({ code: 200, response }), { status: 200 });
      if (url.endsWith("/v1/storage/sign")) return done({ url: SAMPLE });
      if (url.endsWith("/v1/ffmpeg/compose")) {
        if (sheetFails) return new Response("no frames", { status: 400 });
        const output = (body.outputs as { options: { argument?: unknown }[] }[])[0].options;
        const isSheet = output.some((one) => one.argument === "image2");
        if (output.some((one) => one.argument === "rawvideo")) {
          return pixels ? done([{ file_url: SPOT_PIXELS }]) : new Response("no", { status: 400 });
        }
        const isClip = output.some((one) => one.argument === "+faststart");
        return done([
          { file_url: isSheet ? SHEET : isClip ? CLIP : "https://files.example/out/looked.mp4" },
        ]);
      }
      if (url === SPOT_PIXELS && pixels)
        return new Response(pixels.slice().buffer, { status: 200 });
      if (url.endsWith("/v1/media/look"))
        return done({ media: { duration: 30, cuts: [3, 6, 9, 12, 15, 18, 21, 24, 27] } });
      if (url === `${AGENT_URL}/takewon/look`) {
        return new Response(JSON.stringify(answer), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return sent;
}

export async function settled(t: ReturnType<typeof backend>, seconds = 30) {
  for (let second = 0; second < seconds; second++) {
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
  }
}

export async function setUp() {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  process.env.CONVEX_SITE_URL = "https://dash.example";
  process.env.AGENT_URL = AGENT_URL;
  process.env.MASTRA_JWT_SECRET = "a-shared-secret-for-the-agent-server";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  const team = await addTeam(t, "Salt House");
  const ines = await addPerson(t, "Ines Duarte", [team], "owner");
  const maya = await addPerson(t, "Maya Ortiz", [team]);
  const uploadId = await t.run(async (ctx) => {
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
    return await ctx.db.insert("uploads", {
      organizationId: team,
      key: "uploads/abc/cafe-sample.mp4",
      fileName: "Cafe sample.mp4",
      contentType: "video/mp4",
      size: 1000,
      status: "ready",
      createdBy: ines.id,
      details: { duration: 30, width: 1080, height: 1920, hasVideo: true },
    });
  });
  return { t, team, ines, maya, uploadId };
}
