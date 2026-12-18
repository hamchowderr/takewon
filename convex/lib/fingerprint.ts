/**
 * A file's fingerprint, read from three small pieces of it instead of the whole file: its
 * size and SHA-256 of its first, middle and last 256 KiB. The same idea as the OpenSubtitles
 * movie hash (size plus the first and last 64 KiB), which video tools use to know a file
 * again without reading gigabytes. Two different videos of the very same size whose
 * beginning, middle and end match byte for byte do not happen in practice; a re-encode or
 * a trim changes the size.
 *
 * Reads the pieces with HTTP range requests on a signed link to the bucket, so it works the
 * same however the file came in (one upload, in parts, or copied from a link or a service),
 * which the bucket's own ETag does not.
 */

export const PIECE_BYTES = 256 * 1024;

/** Where each piece starts, for a file of `size` bytes: all of it when it is small. */
export function pieceStarts(size: number): number[] {
  if (size <= PIECE_BYTES * 3) return [0];
  return [0, Math.floor(size / 2 - PIECE_BYTES / 2), size - PIECE_BYTES];
}

async function piece(link: string, from: number, bytes: number, fetcher: typeof fetch) {
  const response = await fetcher(link, {
    headers: { Range: `bytes=${from}-${from + bytes - 1}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`The bucket answered ${response.status}.`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The fingerprint of the file at `link`, `size` bytes long. */
export async function fingerprintOf(
  link: string,
  size: number,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const bytes = size <= PIECE_BYTES * 3 ? size : PIECE_BYTES;
  const pieces = await Promise.all(
    pieceStarts(size).map((from) => piece(link, from, bytes, fetcher)),
  );
  const total = pieces.reduce((sum, one) => sum + one.length, 0);
  if (total !== Math.min(size, PIECE_BYTES * 3)) {
    throw new Error("The bucket sent a different number of bytes than asked for.");
  }
  const joined = new Uint8Array(total);
  let at = 0;
  for (const one of pieces) {
    joined.set(one, at);
    at += one.length;
  }
  return `${size}:${await sha256Hex(joined)}`;
}

/** The SHA-256 of `data`, as 64 hex digits. Text is read as UTF-8. */
export async function sha256Hex(data: Uint8Array<ArrayBuffer> | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * A file's size, asked of the bucket with a one-byte range request (its Content-Range says
 * the whole length). For a file whose size was not known when it came in, such as one
 * brought in from a link.
 */
export async function sizeOf(link: string, fetcher: typeof fetch = fetch): Promise<number> {
  const response = await fetcher(link, {
    headers: { Range: "bytes=0-0" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`The bucket answered ${response.status}.`);
  const total = Number(/\/(\d+)$/.exec(response.headers.get("Content-Range") ?? "")?.[1]);
  if (Number.isFinite(total) && total > 0) return total;
  const length = Number(response.headers.get("Content-Length"));
  if (response.status === 200 && Number.isFinite(length) && length > 0) return length;
  throw new Error("The bucket did not say how big the file is.");
}
