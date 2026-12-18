import { vi } from "vitest";
import { encryptSecret } from "./lib/crypto";
import type { backend } from "./test.setup";

/**
 * A stand-in for the toolkit fork's storage requests (/v1/storage/*), answering the way
 * the real ones do, over an in-memory bucket. Other requests go to the real fetch.
 */
// fetch as it was before any test replaced it.
const nativeFetch = globalThis.fetch;

export function fakeToolkitStorage({
  baseUrl = "https://toolkit.example",
  bucket = "test-bucket",
  publicUrl = null as string | null,
  // false: answer like Stephen's original toolkit, which has no storage requests.
  fork = true,
  // A message to fail every storage request with, as when the toolkit's bucket is wrong.
  broken = null as string | null,
} = {}) {
  const files = new Map<string, { size: number; etag: string; lastModified: number }>();
  // What was written through an upload link, by key: the CSV lists and other small files.
  const texts = new Map<string, string>();
  const calls: { request: string; body: Record<string, unknown> }[] = [];
  // Uploads in parts still open: upload id -> key.
  const openUploads = new Map<string, string>();
  const realFetch = globalThis.fetch;
  const answer = (response: unknown, status = 200) =>
    new Response(
      JSON.stringify({
        code: status,
        response: status === 200 ? response : null,
        message: status === 200 ? "success" : response,
      }),
      { status, headers: { "content-type": "application/json" } },
    );

  type Body = Record<string, unknown>;
  const notStarted = () => answer("That upload was finished, cancelled or never started.", 404);
  // One handler per storage request, answering like the toolkit fork.
  const handlers: Record<string, (body: Body) => Response> = {
    info: () => {
      return answer({
        provider: "s3",
        bucket,
        endpoint: "https://r2.example",
        public_url: publicUrl,
      });
    },
    sign: (body) => {
      const key = String(body.key);
      const query = new URLSearchParams({
        method: String(body.method ?? "GET"),
        expires: String(body.expires_in ?? 3600),
        ...(body.download_name ? { download: String(body.download_name) } : {}),
        signature: "fake",
      });
      return answer({ url: `https://r2.example/${bucket}/${key}?${query}` });
    },
    "sign/many": (body) => {
      const expires = String(body.expires_in ?? 3600);
      const links = (body.keys as string[]).map((key) => ({
        key,
        url: `https://r2.example/${bucket}/${key}?${new URLSearchParams({ method: String(body.method ?? "GET"), expires, signature: "fake" })}`,
      }));
      return answer({ links, method: String(body.method ?? "GET"), expires_in: Number(expires) });
    },
    list: (body) => {
      const prefix = String(body.prefix ?? "");
      const keys = [...files.keys()].filter((key) => key.startsWith(prefix)).sort();
      const folders = new Set<string>();
      const inside = [];
      for (const key of keys) {
        const rest = key.slice(prefix.length);
        // Like S3 with a delimiter: anything with a slash after the prefix, an empty
        // folder's own marker ("TikTok/") included, is a folder one level down.
        if (body.folders && rest.includes("/")) {
          folders.add(prefix + rest.slice(0, rest.indexOf("/") + 1));
        } else inside.push(key);
      }
      return answer({
        files: inside.map((key) => {
          const file = files.get(key)!;
          return { key, etag: file.etag, size: file.size, last_modified: file.lastModified };
        }),
        folders: [...folders].sort(),
        next_token: null,
      });
    },
    exists: (body) => {
      const key = String(body.key);
      const exists = key.endsWith("/")
        ? [...files.keys()].some((one) => one.startsWith(key))
        : files.has(key);
      return answer({ exists });
    },
    copy: (body) => {
      const from = files.get(String(body.source));
      if (!from) return answer("No file at that key.", 404);
      files.set(String(body.destination), { ...from });
      return answer({ key: body.destination, etag: from.etag });
    },
    delete: (body) => {
      const keys = body.keys as string[];
      for (const key of keys) files.delete(key);
      return answer({ deleted: keys, failed: [] });
    },
    folder: (body) => {
      files.set(String(body.prefix), { size: 0, etag: "folder", lastModified: Date.now() });
      return answer({ prefix: body.prefix });
    },
    "upload/start": (body) => {
      const uploadId = `parts-${openUploads.size + 1}`;
      openUploads.set(uploadId, String(body.key));
      return answer({ key: body.key, upload_id: uploadId });
    },
    "upload/sign": (body) => {
      if (openUploads.get(String(body.upload_id)) !== body.key) {
        return notStarted();
      }
      return answer({
        parts: (body.part_numbers as number[]).map((number) => ({
          part_number: number,
          url: `https://r2.example/${bucket}/${String(body.key)}?uploadId=${String(body.upload_id)}&partNumber=${number}&signature=fake`,
        })),
        expires_in: body.expires_in ?? 3600,
      });
    },
    "upload/complete": (body) => {
      if (openUploads.get(String(body.upload_id)) !== body.key) {
        return notStarted();
      }
      openUploads.delete(String(body.upload_id));
      const parts = body.parts as { part_number: number }[];
      files.set(String(body.key), {
        size: 0,
        etag: `etag-${String(body.key)}-${parts.length}`,
        lastModified: Date.now(),
      });
      return answer({ key: body.key, etag: `etag-${parts.length}` });
    },
    "upload/abort": (body) => {
      openUploads.delete(String(body.upload_id));
      return answer({ key: body.key, cancelled: true });
    },
  };
  const handle = (request: string, body: Body): Response =>
    (handlers[request] ?? (() => answer("not found", 404)))(body);

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input : input.url,
    );
    if (url.origin === new URL(baseUrl).origin && url.pathname === "/v1/toolkit/authenticate") {
      // Both versions of the toolkit answer the plain connection test.
      return new Response(JSON.stringify({ response: "Authorized", build_number: "210" }), {
        status: 200,
      });
    }
    // A file written through a signed upload link.
    if (
      url.origin === "https://r2.example" &&
      init?.method === "PUT" &&
      url.searchParams.get("method") === "PUT" &&
      url.pathname.startsWith(`/${bucket}/`)
    ) {
      const key = decodeURIComponent(url.pathname.slice(bucket.length + 2));
      const text = String(init.body ?? "");
      texts.set(key, text);
      files.set(key, { size: text.length, etag: `etag-${key}`, lastModified: Date.now() });
      return new Response(null, { status: 200 });
    }
    if (url.origin === new URL(baseUrl).origin && !url.pathname.startsWith("/v1/storage/")) {
      // Another toolkit request, such as reading a new upload's details. Unless the test put
      // its own stand-in in front, answer at once: a real request to the made-up address
      // could hang until its timeout and stall the test.
      if (realFetch === nativeFetch) return answer("not found", 404);
      return realFetch(input, init);
    }
    if (url.origin !== new URL(baseUrl).origin) return realFetch(input, init);
    const request = url.pathname.slice("/v1/storage/".length);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ request, body });
    if (!fork) return new Response("<h1>Not Found</h1>", { status: 404 });
    if (broken) return answer(broken, 502);
    return handle(request, body);
  });

  return {
    baseUrl,
    bucket,
    files,
    texts,
    calls,
    openUploads,
    /** Puts a file in the bucket, as if it had been uploaded. */
    put(key: string, size = 1000) {
      files.set(key, { size, etag: `etag-${key}`, lastModified: Date.now() });
    },
    restore() {
      vi.unstubAllGlobals();
    },
  };
}

/**
 * A read from the stand-in bucket at r2.example, whole or by range, of a file sized by
 * `sizes` (its bytes are zeros). Null for other addresses.
 */
export function bucketRead(
  url: string,
  init: RequestInit | undefined,
  sizes: Record<string, number>,
): Response | null {
  if (!url.startsWith("https://r2.example/")) return null;
  const key = decodeURIComponent(new URL(url).pathname.split("/").slice(2).join("/"));
  const size = sizes[key];
  if (size === undefined) return new Response("no", { status: 404 });
  const range = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get("range") ?? "");
  const start = range ? Number(range[1]) : 0;
  const end = range ? Math.min(Number(range[2]), size - 1) : size - 1;
  return new Response(new Uint8Array(end - start + 1), {
    status: range ? 206 : 200,
    headers: { "content-range": `bytes ${start}-${end}/${size}` },
  });
}

/** Saves a working toolkit connection for a team, with its bucket read. */
export async function connectToolkit(
  t: ReturnType<typeof backend>,
  organizationId: string,
  createdBy: string,
  {
    baseUrl = "https://toolkit.example",
    bucket = "test-bucket",
    endpoint = "https://r2.example",
    publicUrl = null as string | null,
  } = {},
) {
  process.env.CONNECTIONS_SECRET ??= "a-test-secret-that-is-long-enough-1234";
  const apiKeyCipher = await encryptSecret("toolkit-key");
  return await t.run((ctx) =>
    ctx.db.insert("toolkitConnections", {
      organizationId,
      baseUrl,
      apiKeyCipher,
      apiKeyHint: "-key",
      status: "ok",
      buildNumber: "fork",
      lastCheckedAt: Date.now(),
      lastError: null,
      storage: { bucket, endpoint, publicUrl },
      createdBy,
    }),
  );
}
