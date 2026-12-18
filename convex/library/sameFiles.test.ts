import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { encryptSecret } from "../lib/crypto";
import { reuseKnownWork } from "./sameFiles";
import { backend } from "../test.setup";

const TEAM = "team-1";
const SIZE = 3 * 1024 * 1024;

type Backend = ReturnType<typeof backend>;

function bytes(seed: number) {
  return Uint8Array.from({ length: SIZE }, (_, i) => (i * 31 + seed) % 251);
}

/**
 * The team's toolkit signs links, and its bucket answers range requests from the files
 * below. Counts the byte ranges read, so a test can see the whole file was never fetched.
 */
function storage(files: Record<string, Uint8Array>) {
  const reads: string[] = [];
  let signed = 0;
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/v1/storage/sign")) {
      const { key } = JSON.parse(String(init?.body)) as { key: string };
      signed++;
      return Response.json({
        code: 200,
        response: { url: `https://bucket.example/${key}?sig=${signed}` },
      });
    }
    const path = new URL(url).pathname;
    const name = Object.keys(files).find((key) => path.endsWith(key));
    if (!name) return new Response("missing", { status: 404 });
    const range = new Headers(init?.headers).get("Range") ?? "";
    reads.push(range);
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range) ?? [];
    const total = files[name].length;
    return new Response(files[name].slice(Number(from), Number(to) + 1), {
      status: 206,
      headers: { "Content-Range": `bytes ${from}-${Math.min(Number(to), total - 1)}/${total}` },
    });
  }) as typeof fetch;
  return { fake, reads };
}

function actionCtx(t: Backend) {
  return {
    runQuery: (ref: Parameters<Backend["query"]>[0], args: unknown) => t.query(ref, args as never),
    runMutation: (ref: Parameters<Backend["mutation"]>[0], args: unknown) =>
      t.mutation(ref, args as never),
  } as unknown as ActionCtx;
}

async function setUp() {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  const t = backend();
  await t.run((ctx) =>
    ctx.db.insert("toolkitConnections", {
      organizationId: TEAM,
      baseUrl: "https://toolkit.example",
      apiKeyCipher,
      apiKeyHint: "abcd",
      status: "ok",
      buildNumber: null,
      lastCheckedAt: 0,
      lastError: null,
      storage: { bucket: "media", endpoint: null, publicUrl: null },
      createdBy: "maya",
    }),
  );
  return t;
}

/** An upload and its Library copy; `heard` gives it a transcript and the words heard. */
async function addUpload(t: Backend, key: string, heard?: string, size = SIZE) {
  return await t.run(async (ctx) => {
    const uploadId = await ctx.db.insert("uploads", {
      organizationId: TEAM,
      key,
      fileName: key,
      contentType: "video/mp4",
      size,
      status: "ready",
      createdBy: "maya",
    });
    const itemId = await ctx.db.insert("libraryItems", {
      organizationId: TEAM,
      shortId: key,
      kind: "video",
      source: "upload",
      title: key,
      key,
      uploadId,
      searchText: key,
      tags: [],
      createdBy: "maya",
      ...(heard
        ? {
            transcript: { status: "ready" as const, language: "en", at: 1 },
            look: { status: "ready" as const, brollLike: false, at: 1 },
          }
        : {}),
    });
    if (heard) {
      await ctx.db.insert("libraryFrames", {
        organizationId: TEAM,
        itemId,
        time: 12,
        face: 0.3,
        vector: Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0)),
      });
      const words = heard.split(" ").map((t, i) => ({ t, s: i * 0.4, e: i * 0.4 + 0.3 }));
      await ctx.db.insert("transcriptPieces", {
        organizationId: TEAM,
        itemId,
        start: 0,
        end: words.at(-1)!.e,
        text: heard,
        words,
      });
      await ctx.db.insert("spokenWords", {
        organizationId: TEAM,
        source: `https://bucket.example/teams/${TEAM}/${key}`,
        words,
        duration: 60,
      });
      await ctx.db.insert("screenMaps", {
        organizationId: TEAM,
        source: `https://bucket.example/teams/${TEAM}/${key}`,
        every: 2,
        kinds: "ccsbb",
      });
    }
    return { uploadId, itemId };
  });
}

async function transcriptOf(t: Backend, itemId: Id<"libraryItems">) {
  return await t.run(async (ctx) => ({
    item: await ctx.db.get(itemId),
    pieces: await ctx.db
      .query("transcriptPieces")
      .withIndex("by_item_and_start", (q) => q.eq("itemId", itemId))
      .collect(),
  }));
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe("a file the team already has", () => {
  test("uploaded again, it takes the earlier transcript and words instead of being transcribed", async () => {
    const t = await setUp();
    await addUpload(t, "talk.mp4", "the first time this talk was heard");
    const again = await addUpload(t, "talk-copy.mp4");
    const { fake, reads } = storage({ "talk.mp4": bytes(1), "talk-copy.mp4": bytes(1) });
    vi.stubGlobal("fetch", fake);

    expect(await reuseKnownWork(actionCtx(t), again.uploadId, fake)).toBe(true);

    const { item, pieces } = await transcriptOf(t, again.itemId);
    expect(item?.transcript).toMatchObject({ status: "ready", language: "en" });
    expect(pieces.map((piece) => piece.text)).toEqual(["the first time this talk was heard"]);
    const words = await t.run((ctx) => ctx.db.query("spokenWords").collect());
    const copied = words.find((row) => row.source.endsWith("/talk-copy.mp4"));
    expect(words).toHaveLength(2);
    expect(copied?.words.map((word) => word.t).join(" ")).toBe(
      "the first time this talk was heard",
    );
    // The picture model's look comes with it, so it is not looked at again.
    expect(item?.look).toMatchObject({ status: "ready", brollLike: false });
    const frames = await t.run((ctx) =>
      ctx.db
        .query("libraryFrames")
        .withIndex("by_item", (q) => q.eq("itemId", again.itemId))
        .collect(),
    );
    expect(frames.map((frame) => frame.time)).toEqual([12]);
    // So does where its slides are.
    const maps = await t.run((ctx) => ctx.db.query("screenMaps").collect());
    expect(maps.find((row) => row.source.endsWith("/talk-copy.mp4"))?.kinds).toBe("ccsbb");
    const upload = await t.run((ctx) => ctx.db.get(again.uploadId));
    expect(upload?.sameAs).toBeDefined();
    expect(upload?.fingerprint).toMatch(new RegExp(`^${SIZE}:`));
    // Three small pieces of each file were read, never a whole file.
    expect(reads).toHaveLength(6);
  });

  test("brought in again from a link, its size is read from the bucket and it is matched", async () => {
    const t = await setUp();
    await addUpload(t, "talk.mp4", "the first time this talk was heard");
    // A file from a link comes in before its size is known.
    const fromLink = await addUpload(t, "Links/talk.mp4", undefined, 0);
    const { fake } = storage({ "/talk.mp4": bytes(1), "Links/talk.mp4": bytes(1) });
    vi.stubGlobal("fetch", fake);

    expect(await reuseKnownWork(actionCtx(t), fromLink.uploadId, fake)).toBe(true);

    expect((await t.run((ctx) => ctx.db.get(fromLink.uploadId)))?.size).toBe(SIZE);
    const { pieces } = await transcriptOf(t, fromLink.itemId);
    expect(pieces.map((piece) => piece.text)).toEqual(["the first time this talk was heard"]);
  });

  test("a different video of the very same size is worked on as usual", async () => {
    const t = await setUp();
    await addUpload(t, "talk.mp4", "an older talk");
    const other = await addUpload(t, "other.mp4");
    const { fake } = storage({ "talk.mp4": bytes(1), "other.mp4": bytes(2) });
    vi.stubGlobal("fetch", fake);

    expect(await reuseKnownWork(actionCtx(t), other.uploadId, fake)).toBe(false);

    const { item, pieces } = await transcriptOf(t, other.itemId);
    expect(item?.transcript).toBeUndefined();
    expect(pieces).toHaveLength(0);
    expect((await t.run((ctx) => ctx.db.get(other.uploadId)))?.sameAs).toBeUndefined();
  });

  test("a fingerprint is read once and kept", async () => {
    const t = await setUp();
    await addUpload(t, "talk.mp4", "an older talk");
    const first = await addUpload(t, "copy-1.mp4");
    const second = await addUpload(t, "copy-2.mp4");
    const files = { "talk.mp4": bytes(1), "copy-1.mp4": bytes(1), "copy-2.mp4": bytes(1) };
    const { fake, reads } = storage(files);
    vi.stubGlobal("fetch", fake);

    await reuseKnownWork(actionCtx(t), first.uploadId, fake);
    expect(reads).toHaveLength(6);
    await reuseKnownWork(actionCtx(t), second.uploadId, fake);
    // Only the new upload is read: the two earlier ones keep their fingerprints.
    expect(reads).toHaveLength(9);
  });

  test("a bucket out of reach leaves the upload to be transcribed as usual", async () => {
    const t = await setUp();
    await addUpload(t, "talk.mp4", "an older talk");
    const again = await addUpload(t, "talk-copy.mp4");
    const down = (async () => new Response("down", { status: 503 })) as typeof fetch;
    vi.stubGlobal("fetch", down);

    expect(await reuseKnownWork(actionCtx(t), again.uploadId, down)).toBe(false);
    expect((await transcriptOf(t, again.itemId)).item?.transcript).toBeUndefined();
  });

  test("a file another team has is never matched", async () => {
    const t = await setUp();
    const mine = await addUpload(t, "talk.mp4");
    const theirs = await t.run((ctx) =>
      ctx.db.insert("uploads", {
        organizationId: "team-2",
        key: "talk.mp4",
        fileName: "talk.mp4",
        contentType: "video/mp4",
        size: SIZE,
        status: "ready",
        createdBy: "sam",
      }),
    );
    expect(theirs).toBeDefined();
    expect(
      await t.query(internal.library.sameFiles.load, { uploadId: mine.uploadId }),
    ).toMatchObject({
      candidates: [],
    });
  });
});
