// Reading a finished file from the team's bucket a piece at a time, for sending it on to
// a storage service (Dropbox, Google Drive) without holding it all at once.

export class SendError extends Error {}

/** One piece of a file in the team's bucket, read with a signed link. */
export async function readPiece(link: string, start: number, end: number): Promise<ArrayBuffer> {
  const response = await fetch(link, { headers: { range: `bytes=${start}-${end}` } });
  if (response.status !== 206 && !(response.ok && start === 0)) {
    throw new SendError(`The file could not be read from storage (HTTP ${response.status}).`);
  }
  return await response.arrayBuffer();
}

/** How big a file in the bucket is, from the first byte's Content-Range. */
export async function sizeOf(link: string): Promise<number> {
  const response = await fetch(link, { headers: { range: "bytes=0-0" } });
  if (response.status === 404) throw new SendError("The finished file is no longer in storage.");
  const total = /\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1];
  await response.body?.cancel();
  if (total) return Number(total);
  const length = Number(response.headers.get("content-length") ?? "");
  if (response.ok && Number.isFinite(length) && length > 0) return length;
  throw new SendError(`The finished file could not be read (HTTP ${response.status}).`);
}
