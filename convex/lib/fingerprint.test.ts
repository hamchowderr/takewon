import { describe, expect, test } from "vitest";
import { fingerprintOf, PIECE_BYTES, pieceStarts, sizeOf } from "./fingerprint";

/** A bucket link answered from bytes in memory, honouring Range like S3 does. */
function bucket(bytes: Uint8Array) {
  const asked: string[] = [];
  const fetcher = (async (_link: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get("Range") ?? "";
    asked.push(range);
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range) ?? [];
    const piece = bytes.slice(Number(from), Number(to) + 1);
    return new Response(piece, { status: 206 });
  }) as typeof fetch;
  return { fetcher, asked };
}

function file(size: number, seed = 1) {
  return Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed) % 251);
}

describe("a file's fingerprint", () => {
  test("a small file is read whole, a large one in three pieces", () => {
    expect(pieceStarts(1000)).toEqual([0]);
    expect(pieceStarts(10 * PIECE_BYTES)).toEqual([0, 4.5 * PIECE_BYTES, 9 * PIECE_BYTES]);
  });

  test("reads only three small pieces of a large file", async () => {
    const size = 4 * 1024 * 1024;
    const { fetcher, asked } = bucket(file(size));
    const print = await fingerprintOf("https://bucket.example/a.mp4", size, fetcher);
    expect(print).toMatch(new RegExp(`^${size}:[0-9a-f]{64}$`));
    expect(asked).toEqual([
      `bytes=0-${PIECE_BYTES - 1}`,
      `bytes=${size / 2 - PIECE_BYTES / 2}-${size / 2 + PIECE_BYTES / 2 - 1}`,
      `bytes=${size - PIECE_BYTES}-${size - 1}`,
    ]);
  });

  test("the same bytes give the same fingerprint wherever the file sits", async () => {
    const size = 2 * 1024 * 1024;
    const a = await fingerprintOf("https://bucket.example/a.mp4", size, bucket(file(size)).fetcher);
    const b = await fingerprintOf("https://other.example/b.mp4", size, bucket(file(size)).fetcher);
    expect(a).toBe(b);
  });

  test("a file of the same size with a different middle is not the same file", async () => {
    const size = 2 * 1024 * 1024;
    const changed = file(size);
    changed[size / 2] ^= 0xff;
    const a = await fingerprintOf("https://bucket.example/a.mp4", size, bucket(file(size)).fetcher);
    const b = await fingerprintOf("https://bucket.example/b.mp4", size, bucket(changed).fetcher);
    expect(a).not.toBe(b);
  });

  test("a bucket that sends fewer bytes than asked for gives no fingerprint", async () => {
    const size = 2 * 1024 * 1024;
    const short = (async () => new Response(new Uint8Array(10), { status: 206 })) as typeof fetch;
    await expect(fingerprintOf("https://bucket.example/a.mp4", size, short)).rejects.toThrow();
  });

  test("a bucket that refuses gives no fingerprint", async () => {
    const refused = (async () => new Response("no", { status: 403 })) as typeof fetch;
    await expect(fingerprintOf("https://bucket.example/a.mp4", 100, refused)).rejects.toThrow(
      "403",
    );
  });

  test("a file's size is read from the range the bucket answers with", async () => {
    const ranged = (async () =>
      new Response(new Uint8Array(1), {
        status: 206,
        headers: { "Content-Range": "bytes 0-0/158988506" },
      })) as typeof fetch;
    expect(await sizeOf("https://bucket.example/a.mp4", ranged)).toBe(158988506);
    const whole = (async () =>
      new Response(new Uint8Array(5), {
        status: 200,
        headers: { "Content-Length": "5" },
      })) as typeof fetch;
    expect(await sizeOf("https://bucket.example/a.mp4", whole)).toBe(5);
  });
});
