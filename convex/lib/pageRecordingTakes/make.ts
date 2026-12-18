import { freeName, keyOfUrl } from "@takewon/automation-core";
import { callStep, getStep } from "@takewon/step-catalog";
import { v, type ObjectType } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type ActionCtx } from "../../_generated/server";
import { type Bucket, bucketOf, copyObject, deleteObject, listObjects, presign } from "../bucket";
import {
  cleanPageUrl,
  RECORDING_LIMITS,
  RECORDINGS_FOLDER,
  recordingFileName,
  STATUS_WORDS,
  type WalkStep,
} from "../pageRecording";
import { signAgentToken } from "../../agent/reviewAgent";
import { TAKE_TIMEOUT_MS, CONVERT_TIMEOUT_MS, LINK_SECONDS, NOT_SET_UP } from "./common";

type FoundAnswer = {
  steps?: WalkStep[];
  url?: string;
  title?: string;
  preview?: string | null;
  error?: string;
  code?: string;
};

export type AgentAnswer = {
  steps?: WalkStep[];
  durationMs?: number;
  error?: string;
  code?: string;
};

/** A problem a person can act on: kept on the recording, and the pool told it ended. */
class Stop extends Error {}

async function stop(
  ctx: ActionCtx,
  recordingId: Id<"takeRecordings">,
  problem: string,
): Promise<never> {
  await ctx.runMutation(internal.library.pageRecordings.failed, { recordingId, problem });
  throw new Stop(problem);
}

/** The toolkit's link for a converted file, from its answer. */
function linkOf(answer: unknown): string | null {
  const response = (answer as { response?: unknown } | null)?.response;
  if (typeof response === "string") return response;
  const url = (response as { file_url?: unknown; url?: unknown } | null) ?? null;
  if (typeof url?.file_url === "string") return url.file_url;
  if (typeof url?.url === "string") return url.url;
  return null;
}

type Agent = { url: string; secret: string };

/** The agent server, or null when the dashboard has not been given it. */
function agentFromEnv(): Agent | null {
  const url = process.env.AGENT_URL;
  const secret = process.env.MASTRA_JWT_SECRET;
  return url && secret ? { url, secret } : null;
}

/** Posts to the agent as the person who asked: its status and JSON answer. */
async function askAgent<T>(
  agent: Agent,
  path: string,
  asker: string,
  body: object,
): Promise<{ status: number; answer: T | null }> {
  const response = await fetch(new URL(path, agent.url), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${await signAgentToken(agent.secret, asker)}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TAKE_TIMEOUT_MS),
  });
  return { status: response.status, answer: (await response.json().catch(() => null)) as T | null };
}

/** What the agent needs to know about a take. */
type TakeToRecord = {
  recording: Doc<"takeRecordings">;
  line: string;
  script: string;
  aspect: Doc<"storyboards">["aspect"];
  profile: string | null;
};

/** A take with no address: the agent finds the page itself, and nothing is recorded yet. */
async function findThePage(ctx: ActionCtx, found: TakeToRecord, agent: Agent) {
  const { recording } = found;
  const recordingId = recording._id;
  await ctx.runMutation(internal.library.pageRecordings.setStatus, {
    recordingId,
    status: "finding",
  });
  let reply: { status: number; answer: FoundAnswer | null };
  try {
    reply = await askAgent<FoundAnswer>(agent, "/takewon/find-page", recording.requestedBy, {
      organizationId: recording.organizationId,
      line: found.line,
      notes: recording.notes,
      aspect: found.aspect,
      profile: found.profile,
      avoid: recording.avoid ?? [],
      script: found.script,
      site: recording.site ? { ...recording.site, about: "" } : null,
    });
  } catch {
    return await stop(ctx, recordingId, "The agent could not be reached. Try again in a moment.");
  }
  const { status, answer } = reply;
  if (status === 422 && answer?.code === "need_site") {
    await ctx.runMutation(internal.library.pageRecordings.asking, {
      recordingId,
      question: answer.error ?? STATUS_WORDS.asking,
    });
    return;
  }
  const url = answer?.url ? cleanPageUrl(answer.url) : null;
  if (status !== 200 || !answer?.steps?.length || !url) {
    return await stop(ctx, recordingId, answer?.error ?? "The agent did not find a page.");
  }
  let previewId: Id<"_storage"> | null = null;
  if (answer.preview) {
    const bytes = Uint8Array.from(atob(answer.preview.slice(0, 4_000_000)), (c) => c.charCodeAt(0));
    previewId = await ctx.storage.store(new Blob([bytes], { type: "image/jpeg" }));
  }
  await ctx.runMutation(internal.library.pageRecordings.found, {
    recordingId,
    url,
    title: (answer.title ?? "").slice(0, 300),
    steps: answer.steps.slice(0, RECORDING_LIMITS.steps),
    previewId,
  });
}

/** Asks the agent to record the take and upload the .avi: the clicks it made, and how long it ran. */
async function recordAtAgent(
  ctx: ActionCtx,
  take: TakeToRecord,
  agent: Agent,
  uploadUrl: string,
): Promise<{ steps: WalkStep[]; durationMs: number }> {
  const { recording } = take;
  let reply: { status: number; answer: AgentAnswer | null };
  try {
    reply = await askAgent<AgentAnswer>(agent, "/takewon/record", recording.requestedBy, {
      organizationId: recording.organizationId,
      line: take.line,
      url: recording.url,
      notes: recording.notes,
      aspect: take.aspect,
      profile: take.profile,
      steps: recording.again && recording.steps?.length ? recording.steps : null,
      uploadUrl,
    });
  } catch {
    return await stop(
      ctx,
      recording._id,
      "The agent could not be reached. Record it again in a moment.",
    );
  }
  const { status, answer } = reply;
  if (status !== 200 || !answer?.steps?.length) {
    const why =
      status === 409
        ? "Another page recording was being made on the agent server. Record it again in a moment."
        : (answer?.error ?? "The agent did not finish the recording.");
    return await stop(ctx, recording._id, why);
  }
  return { steps: answer.steps, durationMs: answer.durationMs ?? 0 };
}

/** The team's bucket, the whole bucket, and where the raw recording waits in it. */
type Files = { bucket: Bucket; whole: Bucket; rawKey: string };

/** The toolkit turns the Motion-JPEG .avi into an MP4 that plays everywhere: its link. */
async function convertToMp4(
  ctx: ActionCtx,
  recordingId: Id<"takeRecordings">,
  files: Files,
): Promise<string> {
  const step = getStep("media-convert");
  if (!step) return await stop(ctx, recordingId, "This toolkit cannot convert videos.");
  let converted: string | null = null;
  try {
    converted = linkOf(
      await callStep(
        files.bucket,
        step,
        {
          media_url: await presign(files.whole, "GET", files.rawKey, LINK_SECONDS),
          format: "mp4",
          video_codec: "libx264",
          video_crf: 23,
        },
        { signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS) },
      ),
    );
  } catch {
    converted = null;
  }
  if (!converted) {
    return await stop(ctx, recordingId, "The toolkit could not turn the recording into a video.");
  }
  return converted;
}

/** A free name in the recordings folder for the take's video, and its key. */
async function freeFileName(bucket: Bucket, number: number, line: string) {
  const folder = RECORDINGS_FOLDER;
  const taken = new Set(
    (await listObjects(bucket, folder, 1)).map((object) => object.key.slice(folder.length)),
  );
  const fileName = freeName(recordingFileName(number, line), (candidate) => taken.has(candidate));
  return { fileName, key: `${folder}${fileName}` };
}

type Storage = NonNullable<Doc<"toolkitConnections">["storage"]>;

/** The key of the toolkit's link in the team's bucket, or null when the link names none. */
export function keyInBucket(storage: Storage, link: string): string | null {
  if (!storage.endpoint) return null;
  return keyOfUrl(
    {
      endpoint: storage.endpoint,
      bucket: storage.bucket,
      ...(storage.publicUrl ? { publicUrl: storage.publicUrl } : {}),
    },
    link,
  );
}

/** Copies the converted video's bytes into the team's folder: its size. */
async function copyBytes(
  ctx: ActionCtx,
  recordingId: Id<"takeRecordings">,
  bucket: Bucket,
  link: string,
  key: string,
): Promise<number> {
  const video = await fetch(link, { signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS) });
  if (!video.ok) {
    return await stop(ctx, recordingId, "The converted video could not be fetched.");
  }
  const bytes = await video.arrayBuffer();
  const put = await fetch(await presign(bucket, "PUT", key, LINK_SECONDS), {
    method: "PUT",
    headers: { "content-type": "video/mp4" },
    body: bytes,
  });
  if (!put.ok) return await stop(ctx, recordingId, "The video could not be kept in your storage.");
  return bytes.byteLength;
}

/** The size of a file in the bucket, 0 when it is not there. */
async function sizeOf(bucket: Bucket, key: string): Promise<number> {
  const listed = await listObjects(bucket, key, 1);
  return listed.find((object) => object.key === key)?.size ?? 0;
}

export const makeArgs = { recordingId: v.id("takeRecordings") };

export async function makeRecording(
  ctx: ActionCtx,
  args: ObjectType<typeof makeArgs>,
): Promise<void> {
  try {
    await recordOrFind(ctx, args.recordingId);
  } catch (caught) {
    if (caught instanceof Stop) return;
    await ctx.runMutation(internal.library.pageRecordings.failed, {
      recordingId: args.recordingId,
      problem: "The recording stopped part-way. Record it again.",
    });
  }
}

/** Records a queued take into the team's files, or has the agent find its page first. */
async function recordOrFind(ctx: ActionCtx, recordingId: Id<"takeRecordings">): Promise<void> {
  const found = await ctx.runQuery(internal.library.pageRecordings.forMaking, { recordingId });
  if (!found || found.recording.status !== "queued") return;
  const { recording, connection } = found;
  const agent = agentFromEnv();
  if (!agent) return await stop(ctx, recordingId, NOT_SET_UP);
  if (!connection?.storage) {
    return await stop(
      ctx,
      recordingId,
      "This team has no storage for files yet, so there is nowhere to keep the video.",
    );
  }
  if (recording.signInId && !found.profile) {
    return await stop(
      ctx,
      recordingId,
      "The sign-in picked for this take is not saved, or is no longer shared with you. Pick a sign-in and record it again.",
    );
  }
  if (!recording.again && !recording.url) return await findThePage(ctx, found, agent);
  await ctx.runMutation(internal.library.pageRecordings.setStatus, {
    recordingId,
    status: "recording",
  });

  const bucket = await bucketOf(connection);
  // The raw recording waits outside the team's folder until it is converted, so Files
  // never shows the .avi.
  const files: Files = {
    bucket,
    whole: { ...bucket, root: "" },
    rawKey: `page-recordings/${recording.organizationId}/${recordingId}-${Date.now()}.avi`,
  };
  const uploadUrl = await presign(files.whole, "PUT", files.rawKey, LINK_SECONDS);
  const made = await recordAtAgent(ctx, found, agent, uploadUrl);
  await ctx.runMutation(internal.library.pageRecordings.setStatus, {
    recordingId,
    status: "saving",
    steps: made.steps.slice(0, RECORDING_LIMITS.steps),
  });

  const converted = await convertToMp4(ctx, recordingId, files);
  const { fileName, key } = await freeFileName(bucket, found.number, found.line);
  const from = keyInBucket(connection.storage, converted);
  let size = 0;
  if (from === null) {
    // The toolkit's link does not name a key in the bucket: copy the bytes over.
    size = await copyBytes(ctx, recordingId, bucket, converted, key);
  } else {
    await copyObject(files.whole, from, `${bucket.root}${key}`);
    await deleteObject(files.whole, from).catch(() => undefined);
  }
  await deleteObject(files.whole, files.rawKey).catch(() => undefined);
  await ctx.runMutation(internal.library.pageRecordings.saved, {
    recordingId,
    key,
    fileName,
    size: size || (await sizeOf(bucket, key)),
    durationMs: made.durationMs,
  });
}
