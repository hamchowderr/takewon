import { keyOfUrl, transcriptPieces, wordsFromSegments } from "@takewon/automation-core";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { type ActionCtx } from "../_generated/server";
import { bucketOf, presign } from "./bucket";
import {} from "./library";
import { MAX_KEPT_WORDS } from "./libraryItems";

// Files brought in before every upload was transcribed (2026-11-21), and files automations
// made before they were too (2026-11-24), have no transcript.
// The first time anyone on the team opens the dashboard they are sent, a few at a time
// (the background pool, lib/pools.ts).
export const CATCH_UP_AT_ONCE = 100;

/**
 * Reads what a transcription job found and keeps it with the file, in pieces. Called when
 * the job finishes, whichever way.
 */
export async function readTranscriptOf(ctx: ActionCtx, args: { jobId: Id<"jobs"> }) {
  const found = await ctx.runQuery(internal.libraryTranscripts.transcriptJob, args);
  if (!found) return;
  const { job, connection } = found;
  // The picture model's look at a file, for B-Roll, is kept by its own code.
  if (job.stepId === "media-look") {
    await ctx.runMutation(internal.broll.saveLook, { jobId: job._id });
    return;
  }
  const itemId = job.libraryItemId!;
  if (job.status !== "done") {
    await ctx.runMutation(internal.libraryTranscripts.saveTranscript, {
      itemId,
      jobId: job._id,
      ok: false,
      error: job.error ?? "The toolkit could not transcribe this file.",
    });
    return;
  }
  const result = (job.result ?? {}) as Record<string, unknown>;
  let segments: unknown = result.segments;
  try {
    if (!Array.isArray(segments) && typeof result.segments_url === "string") {
      segments = await fetchJson(result.segments_url, connection);
    }
  } catch {
    segments = null;
  }
  if (!Array.isArray(segments)) {
    await ctx.runMutation(internal.libraryTranscripts.saveTranscript, {
      itemId,
      jobId: job._id,
      ok: false,
      error: "The toolkit's transcript could not be read.",
    });
    return;
  }
  await ctx.runMutation(internal.libraryTranscripts.saveTranscript, {
    itemId,
    jobId: job._id,
    ok: true,
    pieces: transcriptPieces(segments),
  });
  // The words are kept for the steps too (Best Moments, Chapters, Clean Up Pauses And
  // Retakes), so a run on this file does not transcribe it again.
  const words = wordsFromSegments(segments);
  const mediaUrl = (job.input as { media_url?: unknown } | null)?.media_url;
  if (words.length > 0 && words.length <= MAX_KEPT_WORDS && typeof mediaUrl === "string") {
    await ctx.runMutation(internal.moments.saveWords, {
      organizationId: job.organizationId,
      source: mediaUrl,
      duration: Math.max(found.duration ?? 0, words[words.length - 1]!.end),
      words: words.map((word) => ({ t: word.text, s: word.start, e: word.end })),
    });
  }
}

/**
 * Fetches a JSON file the toolkit wrote. A file in a private bucket is fetched through a
 * link the toolkit signs.
 */
async function fetchJson(url: string, connection: Doc<"toolkitConnections"> | null) {
  const plain = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (plain.ok) return await plain.json();
  if (!connection?.storage?.endpoint) throw new Error(`HTTP ${plain.status}`);
  const key = keyOfUrl(
    {
      endpoint: connection.storage.endpoint,
      bucket: connection.storage.bucket,
      ...(connection.storage.publicUrl ? { publicUrl: connection.storage.publicUrl } : {}),
    },
    url,
  );
  if (key === null) throw new Error(`HTTP ${plain.status}`);
  const whole = { ...(await bucketOf(connection)), root: "" };
  const signed = await fetch(await presign(whole, "GET", key, 600), {
    signal: AbortSignal.timeout(60_000),
  });
  if (!signed.ok) throw new Error(`HTTP ${signed.status}`);
  return await signed.json();
}

// Caption files: their lines are read from the file itself and kept like a transcript.

export const MAX_CAPTION_BYTES = 2 * 1024 * 1024;
